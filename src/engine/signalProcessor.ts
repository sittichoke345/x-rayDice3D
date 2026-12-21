import type {
  CameraFacing,
  LiveMetrics,
  MediaKind,
  ObjectTrackState,
  ScannerSettings,
  SignalFrameData,
  SourceMode,
} from '../types/scanner';

const GRID_W = 64;
const GRID_H = 36;
const GRID_COUNT = GRID_W * GRID_H;
const BIN_COUNT = 128;
const CANVAS_W = 320;
const CANVAS_H = 180;

export class SignalProcessor {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private mediaStream: MediaStream | null = null;
  private streamSource: MediaStreamAudioSourceNode | null = null;
  private fileSource: MediaElementAudioSourceNode | null = null;
  private demoOscs: OscillatorNode[] = [];
  private demoGains: GainNode[] = [];
  private demoActive = false;

  private videoEl: HTMLVideoElement;
  private liveVideoEl: HTMLVideoElement | null = null;
  private audioEl: HTMLAudioElement;
  private objectUrl: string | null = null;
  private activeMediaKind: MediaKind = 'none';
  private activeFileName: string | null = null;

  private videoCanvas: HTMLCanvasElement;
  private videoCtx: CanvasRenderingContext2D;
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D;

  private rawFreq: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(512));
  private rawTime: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(512));

  private fft = new Float32Array(BIN_COUNT);
  private fftSmooth = new Float32Array(BIN_COUNT);
  private waveform = new Float32Array(BIN_COUNT);
  private luminance = new Float32Array(GRID_COUNT);
  private prevLuminance = new Float32Array(GRID_COUNT);
  private bgLuminance = new Float32Array(GRID_COUNT);
  private bgRgb = new Float32Array(GRID_COUNT * 3);
  private rawMask = new Uint8Array(GRID_COUNT);
  private cleanMask = new Uint8Array(GRID_COUNT);
  private salienceMap = new Float32Array(GRID_COUNT);
  private activeXs: number[] = [];
  private activeYs: number[] = [];
  private bgInitialized = false;
  private edges = new Float32Array(GRID_COUNT);
  private rgb = new Uint8Array(GRID_COUNT * 3);

  private sourceMode: SourceMode = 'demo';
  private cameraFacing: CameraFacing = 'environment';
  private hasAudioSignal = true;
  private hasVideoSignal = true;
  private demoTime = 0;

  private objectTrack: ObjectTrackState = {
    detected: false,
    x: 0.25,
    y: 0.2,
    w: 0.5,
    h: 0.6,
    cx: 0.5,
    cy: 0.5,
    coveragePct: 0,
    confidencePct: 0,
    widthPct: 0,
    heightPct: 0,
    stability: 0,
  };
  private prevTrackCx = 0.5;
  private prevTrackCy = 0.5;

  private metrics: LiveMetrics = {
    dominantFreqHz: 0,
    rmsDb: -60,
    bass: 0,
    mid: 0,
    treble: 0,
    luminancePct: 0,
    motionPct: 0,
    edgePct: 0,
    currentTime: 0,
    duration: 0,
    isPlaying: true,
    mediaKind: 'none',
    fileName: null,
    hasVideoSignal: true,
    hasAudioSignal: true,
    dice: {
      values: [4, 5, 2],
      count: 3,
      total: 11,
      phase: 'idle',
      progress: 0,
      scanned: false,
      lockedCount: 0,
      scanId: 0,
    },
    objectTrack: { ...this.objectTrack },
  };

  private frameData: SignalFrameData;

  constructor() {
    this.videoCanvas = document.createElement('canvas');
    this.videoCanvas.width = CANVAS_W;
    this.videoCanvas.height = CANVAS_H;
    this.videoCtx = this.videoCanvas.getContext('2d', { willReadFrequently: false })!;

    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = GRID_W;
    this.sampleCanvas.height = GRID_H;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true })!;

    this.videoEl = document.createElement('video');
    this.videoEl.playsInline = true;
    this.videoEl.crossOrigin = 'anonymous';
    this.videoEl.loop = true;

    this.audioEl = document.createElement('audio');
    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.loop = true;

    this.frameData = {
      fft: this.fftSmooth,
      waveform: this.waveform,
      gridWidth: GRID_W,
      gridHeight: GRID_H,
      luminance: this.luminance,
      edges: this.edges,
      rgb: this.rgb,
      videoCanvas: this.videoCanvas,
      videoTextureNeedsUpdate: true,
      metrics: this.metrics,
    };

    // Draw initial frame so viewport starts populated
    this.drawDemoVideoFrame(0.4);
    this.sampleGridFromCanvas();
  }

  private ensureAudioContext(): AudioContext {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.72;
      this.rawFreq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.rawTime = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = 0.75;
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => undefined);
    }
    return this.audioCtx;
  }

  private stopDemoAudio() {
    for (const osc of this.demoOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // already stopped
      }
    }
    for (const g of this.demoGains) {
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    }
    this.demoOscs = [];
    this.demoGains = [];
    this.demoActive = false;
  }

  private startDemoAudio() {
    if (this.demoActive) return;
    const ctx = this.ensureAudioContext();
    if (!this.analyser || !this.gainNode) return;

    const freqs = [110, 164.81, 220, 329.63];
    const gains = [0.06, 0.04, 0.03, 0.018];
    const types: OscillatorType[] = ['sine', 'triangle', 'sine', 'sine'];

    this.gainNode.disconnect();
    this.analyser.disconnect();
    this.gainNode.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    this.gainNode.gain.setTargetAtTime(0.65, ctx.currentTime, 0.12);

    this.demoOscs = [];
    this.demoGains = [];

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = types[idx];
      osc.frequency.value = f;
      g.gain.value = gains[idx];
      osc.connect(g);
      g.connect(this.gainNode!);
      osc.start();
      this.demoOscs.push(osc);
      this.demoGains.push(g);
    });
    this.demoActive = true;
  }

  private stopStream() {
    if (this.streamSource) {
      try {
        this.streamSource.disconnect();
      } catch {
        // ignore
      }
      this.streamSource = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.videoEl.srcObject) {
      this.videoEl.srcObject = null;
    }
    if (this.liveVideoEl && this.liveVideoEl.srcObject) {
      this.liveVideoEl.srcObject = null;
    }
  }

  private pauseFilePlayback() {
    this.videoEl.pause();
    this.audioEl.pause();
  }

  public getSourceMode(): SourceMode {
    return this.sourceMode;
  }

  public getVideoCanvas(): HTMLCanvasElement {
    return this.videoCanvas;
  }

  public getWaveform(): Float32Array {
    return this.waveform;
  }

  public getObjectTrack(): ObjectTrackState {
    return this.objectTrack;
  }

  public getCameraFacing(): CameraFacing {
    return this.cameraFacing;
  }

  public calibrateBackground() {
    for (let i = 0; i < GRID_COUNT; i++) {
      this.bgLuminance[i] = this.luminance[i];
      this.bgRgb[i * 3] = this.rgb[i * 3];
      this.bgRgb[i * 3 + 1] = this.rgb[i * 3 + 1];
      this.bgRgb[i * 3 + 2] = this.rgb[i * 3 + 2];
    }
    this.bgInitialized = true;
    this.objectTrack.stability = 0;
  }

  public getObjectMask(): Uint8Array {
    return this.cleanMask;
  }

  public getMediaStream(): MediaStream | null {
    return this.mediaStream;
  }

  public setLiveVideoElement(el: HTMLVideoElement | null) {
    this.liveVideoEl = el;
    if (el && this.sourceMode === 'camera' && this.mediaStream) {
      if (el.srcObject !== this.mediaStream) {
        el.srcObject = this.mediaStream;
        void el.play().catch(() => undefined);
      }
    }
  }

  private getActiveCameraVideo(): HTMLVideoElement | null {
    if (this.liveVideoEl && this.liveVideoEl.readyState >= 2 && this.liveVideoEl.videoWidth > 0) {
      return this.liveVideoEl;
    }
    if (this.videoEl.readyState >= 2 && this.videoEl.videoWidth > 0) {
      return this.videoEl;
    }
    return null;
  }

  public captureCameraFrame(): { base64: string; mimeType: 'image/jpeg' } | null {
    if (this.sourceMode !== 'camera') {
      return null;
    }
    const sourceVideo = this.getActiveCameraVideo();
    if (!sourceVideo) {
      return null;
    }
    const vw = sourceVideo.videoWidth || CANVAS_W;
    const vh = sourceVideo.videoHeight || CANVAS_H;
    const maxW = 640;
    const scale = vw > maxW ? maxW / vw : 1;
    const outW = Math.max(160, Math.round(vw * scale));
    const outH = Math.max(120, Math.round(vh * scale));
    const snap = document.createElement('canvas');
    snap.width = outW;
    snap.height = outH;
    const sctx = snap.getContext('2d');
    if (!sctx) return null;
    sctx.drawImage(sourceVideo, 0, 0, outW, outH);
    const dataUrl = snap.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
    if (!base64) return null;
    return { base64, mimeType: 'image/jpeg' };
  }

  public async switchCamera(): Promise<{ ok: boolean; message?: string; facing: CameraFacing }> {
    const next: CameraFacing = this.cameraFacing === 'environment' ? 'user' : 'environment';
    this.cameraFacing = next;
    if (this.sourceMode === 'camera') {
      const res = await this.setSourceMode('camera');
      return { ...res, facing: next };
    }
    return { ok: true, facing: next };
  }

  public async setSourceMode(mode: SourceMode, facingOverride?: CameraFacing): Promise<{ ok: boolean; message?: string }> {
    if (facingOverride) {
      this.cameraFacing = facingOverride;
    }
    this.stopDemoAudio();
    this.stopStream();
    this.pauseFilePlayback();
    this.bgInitialized = false;
    this.objectTrack.stability = 0;

    if (mode === 'demo') {
      this.sourceMode = 'demo';
      this.hasAudioSignal = true;
      this.hasVideoSignal = true;
      this.activeMediaKind = 'none';
      this.activeFileName = null;
      return { ok: true };
    }

    if (mode === 'mic') {
      if (!navigator.mediaDevices?.getUserMedia) {
        return { ok: false, message: 'เบราว์เซอร์นี้ไม่รองรับการเข้าถึงไมโครโฟน' };
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        const ctx = this.ensureAudioContext();
        this.mediaStream = stream;
        this.streamSource = ctx.createMediaStreamSource(stream);
        this.analyser!.disconnect();
        this.streamSource.connect(this.analyser!);
        this.sourceMode = 'mic';
        this.hasAudioSignal = true;
        this.hasVideoSignal = false;
        this.activeMediaKind = 'audio';
        this.activeFileName = null;
        return { ok: true };
      } catch {
        return { ok: false, message: 'ไม่สามารถเปิดไมโครโฟนได้ กรุณาอนุญาตการใช้งานและลองอีกครั้ง' };
      }
    }

    if (mode === 'camera') {
      if (!navigator.mediaDevices?.getUserMedia) {
        return {
          ok: false,
          message: 'เบราว์เซอร์นี้ไม่รองรับการเปิดกล้องสด กรุณากดปุ่มถ่ายรูปจากกล้องแทน',
        };
      }
      let stream: MediaStream | null = null;
      let lastError: unknown = null;
      const videoConstraints: MediaTrackConstraints = {
        width: { ideal: 640 },
        height: { ideal: 360 },
        facingMode: { ideal: this.cameraFacing },
      };

      // Request camera video without blocking on microphone permission inside iframes/mobile browsers
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
      } catch (err) {
        lastError = err;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch (err2) {
          lastError = err2;
        }
      }

      if (!stream) {
        const errName = lastError instanceof Error ? lastError.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          return {
            ok: false,
            message: 'เบราว์เซอร์ยังไม่ได้รับอนุญาตให้เปิดกล้อง กรุณากด Allow หรือใช้ปุ่มถ่ายรูปจากกล้อง',
          };
        }
        if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          return {
            ok: false,
            message: 'ไม่พบกล้องบนอุปกรณ์นี้ สามารถใช้ปุ่มถ่ายรูปหรือเลือกรูปวัตถุแทนได้',
          };
        }
        if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          return {
            ok: false,
            message: 'กล้องกำลังถูกใช้งานโดยแอปอื่น กรุณาปิดแอปนั้นแล้วลองอีกครั้ง',
          };
        }
        if (errName === 'SecurityError') {
          return {
            ok: false,
            message: 'หน้าต่างนี้จำกัดสิทธิ์กล้องสด กรุณาเปิดลิงก์ในแท็บใหม่หรือกดปุ่มถ่ายรูปจากกล้อง',
          };
        }
        return {
          ok: false,
          message: 'ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตสิทธิ์กล้องหรือกดถ่ายรูปจากกล้องแทน',
        };
      }

      this.mediaStream = stream;
      if (this.liveVideoEl) {
        this.liveVideoEl.setAttribute('playsinline', '');
        this.liveVideoEl.setAttribute('muted', '');
        this.liveVideoEl.setAttribute('autoplay', '');
        this.liveVideoEl.playsInline = true;
        this.liveVideoEl.muted = true;
        this.liveVideoEl.srcObject = stream;
        await this.liveVideoEl.play().catch(() => undefined);
      } else {
        this.videoEl.setAttribute('playsinline', '');
        this.videoEl.setAttribute('muted', '');
        this.videoEl.setAttribute('autoplay', '');
        this.videoEl.playsInline = true;
        this.videoEl.muted = true;
        this.videoEl.srcObject = stream;
        await this.videoEl.play().catch(() => undefined);
      }

      this.sourceMode = 'camera';
      this.hasVideoSignal = true;
      this.hasAudioSignal = false;
      this.activeMediaKind = 'video';
      this.activeFileName = null;
      return { ok: true };
    }

    if (mode === 'file') {
      if (this.activeMediaKind !== 'none' && this.objectUrl) {
        this.sourceMode = 'file';
        this.hasVideoSignal = this.activeMediaKind === 'video';
        this.hasAudioSignal = true;
        const el = this.activeMediaKind === 'video' ? this.videoEl : this.audioEl;
        await el.play().catch(() => undefined);
        return { ok: true };
      }
      return { ok: false, message: 'กรุณาเลือกไฟล์เสียงหรือวิดีโอที่ต้องการสแกน' };
    }

    return { ok: false };
  }

  public async loadFile(file: File): Promise<{ ok: boolean; message?: string; kind?: MediaKind }> {
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(file.name);

    if (!isVideo && !isAudio) {
      return { ok: false, message: 'รองรับเฉพาะไฟล์เสียง (MP3, WAV, OGG, M4A) หรือวิดีโอ (MP4, WebM, MOV)' };
    }

    this.stopDemoAudio();
    this.stopStream();
    this.pauseFilePlayback();

    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }

    this.objectUrl = URL.createObjectURL(file);
    const ctx = this.ensureAudioContext();
    const kind: MediaKind = isVideo ? 'video' : 'audio';

    if (this.fileSource) {
      try {
        this.fileSource.disconnect();
      } catch {
        // ignore
      }
      this.fileSource = null;
    }

    // Re-create element cleanly to avoid MediaElementAudioSourceNode reuse error
    if (isVideo) {
      this.videoEl = document.createElement('video');
      this.videoEl.playsInline = true;
      this.videoEl.loop = true;
      this.videoEl.src = this.objectUrl;
      this.videoEl.volume = 0.85;
      this.fileSource = ctx.createMediaElementSource(this.videoEl);
    } else {
      this.audioEl = document.createElement('audio');
      this.audioEl.loop = true;
      this.audioEl.src = this.objectUrl;
      this.audioEl.volume = 0.85;
      this.fileSource = ctx.createMediaElementSource(this.audioEl);
    }

    this.gainNode!.disconnect();
    this.analyser!.disconnect();
    this.fileSource.connect(this.analyser!);
    this.analyser!.connect(this.gainNode!);
    this.gainNode!.connect(ctx.destination);

    this.sourceMode = 'file';
    this.activeMediaKind = kind;
    this.activeFileName = file.name;
    this.hasAudioSignal = true;
    this.hasVideoSignal = isVideo;

    const el = isVideo ? this.videoEl : this.audioEl;
    try {
      await el.play();
    } catch {
      // Autoplay might wait for interaction
    }

    return { ok: true, kind };
  }

  public toggleFilePlayback(): boolean {
    if (this.sourceMode !== 'file' || this.activeMediaKind === 'none') return false;
    const el = this.activeMediaKind === 'video' ? this.videoEl : this.audioEl;
    if (el.paused) {
      void this.ensureAudioContext();
      void el.play().catch(() => undefined);
      return true;
    }
    el.pause();
    return false;
  }

  public seekFile(ratio: number) {
    if (this.sourceMode !== 'file' || this.activeMediaKind === 'none') return;
    const el = this.activeMediaKind === 'video' ? this.videoEl : this.audioEl;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      el.currentTime = Math.max(0, Math.min(1, ratio)) * el.duration;
    }
  }

  public setMuted(muted: boolean) {
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(muted ? 0 : 0.78, this.audioCtx.currentTime, 0.05);
    }
    this.videoEl.muted = this.sourceMode === 'camera' ? true : muted;
    this.audioEl.muted = muted;
  }

  public setDemoAudio(enabled: boolean) {
    if (this.sourceMode !== 'demo') return;
    if (enabled) {
      this.startDemoAudio();
    } else {
      this.stopDemoAudio();
    }
  }

  public update(delta: number, settings: ScannerSettings): SignalFrameData {
    if (settings.paused) {
      this.frameData.videoTextureNeedsUpdate = false;
      return this.frameData;
    }

    const dt = Math.min(delta, 0.08);
    this.demoTime += dt * settings.scanSpeed;

    if (this.analyser) {
      this.analyser.smoothingTimeConstant = Math.max(0.1, Math.min(0.92, settings.smoothing));
    }

    // 1. Update Audio Signal
    if (this.sourceMode === 'demo' && !this.demoActive) {
      this.updateDemoAudioData(this.demoTime, settings.sensitivity, settings.smoothing);
    } else if (this.hasAudioSignal && this.analyser) {
      this.readAnalyserAudio(settings.sensitivity, settings.smoothing);
      if (this.demoActive && this.audioCtx && this.demoOscs.length === 4) {
        const t = this.demoTime;
        const ratios = [1, 1.5, 2, 3];
        const base = 110 + Math.sin(t * 0.45) * 14 + Math.cos(t * 0.23) * 8;
        this.demoOscs.forEach((osc, i) => {
          osc.frequency.setTargetAtTime(base * ratios[i], this.audioCtx!.currentTime, 0.08);
        });
      }
    } else {
      // Video-only camera fallback: gentle low baseline so bars stay quiet & clean
      for (let i = 0; i < BIN_COUNT; i++) {
        this.fftSmooth[i] *= 0.9;
        this.waveform[i] *= 0.9;
      }
    }

    // 2. Compute acoustic metrics
    let sumSq = 0;
    let maxBin = 0;
    let maxVal = 0;
    let bassSum = 0;
    let midSum = 0;
    let trebleSum = 0;

    for (let i = 0; i < BIN_COUNT; i++) {
      const v = this.fftSmooth[i];
      const w = this.waveform[i];
      sumSq += w * w;
      if (v > maxVal && i > 1) {
        maxVal = v;
        maxBin = i;
      }
      if (i < 16) bassSum += v;
      else if (i < 58) midSum += v;
      else trebleSum += v;
    }

    const rms = Math.sqrt(sumSq / BIN_COUNT);
    const rmsDb = rms > 0.0005 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms * 2.2))) : -60;
    const nyquist = this.audioCtx ? this.audioCtx.sampleRate / 2 : 22050;
    const binHz = (maxBin / BIN_COUNT) * (nyquist * 0.45);

    // 3. Update Video Canvas
    if (this.sourceMode === 'camera') {
      const camVideo = this.getActiveCameraVideo();
      if (camVideo) {
        this.videoCtx.drawImage(camVideo, 0, 0, CANVAS_W, CANVAS_H);
        this.frameData.videoTextureNeedsUpdate = true;
      }
    } else if (
      this.sourceMode === 'file' &&
      this.activeMediaKind === 'video' &&
      this.videoEl.readyState >= 2
    ) {
      this.videoCtx.drawImage(this.videoEl, 0, 0, CANVAS_W, CANVAS_H);
      this.frameData.videoTextureNeedsUpdate = true;
    } else if (this.sourceMode === 'mic' || (this.sourceMode === 'file' && this.activeMediaKind === 'audio')) {
      this.drawAcousticRadarFrame(this.demoTime, settings);
      this.frameData.videoTextureNeedsUpdate = true;
    } else {
      this.drawDemoVideoFrame(this.demoTime, settings);
      this.frameData.videoTextureNeedsUpdate = true;
    }

    // 4. Sample video grid + compute luminance, Sobel edges, motion
    const { lumAvg, motionAvg, edgeAvg } = this.sampleGridFromCanvas();

    // 5. Playback metadata
    const activeEl =
      this.sourceMode === 'file'
        ? this.activeMediaKind === 'video'
          ? this.videoEl
          : this.audioEl
        : null;

    this.metrics.dominantFreqHz = maxVal > 0.03 ? Math.round(binHz) : 0;
    this.metrics.rmsDb = Number(rmsDb.toFixed(1));
    this.metrics.bass = Math.min(1, bassSum / 16);
    this.metrics.mid = Math.min(1, midSum / 42);
    this.metrics.treble = Math.min(1, trebleSum / 70);
    this.metrics.luminancePct = Math.round(lumAvg * 100);
    this.metrics.motionPct = Math.min(100, Math.round(motionAvg * 550));
    this.metrics.edgePct = Math.min(100, Math.round(edgeAvg * 240));
    this.metrics.currentTime = activeEl ? activeEl.currentTime || 0 : 0;
    this.metrics.duration = activeEl && Number.isFinite(activeEl.duration) ? activeEl.duration : 0;
    this.metrics.isPlaying = activeEl ? !activeEl.paused : true;
    this.metrics.mediaKind = this.activeMediaKind;
    this.metrics.fileName = this.activeFileName;
    this.metrics.hasVideoSignal = this.hasVideoSignal;
    this.metrics.hasAudioSignal = this.hasAudioSignal;
    this.metrics.objectTrack = { ...this.objectTrack };

    return this.frameData;
  }

  private readAnalyserAudio(sensitivity: number, smoothing: number) {
    if (!this.analyser) return;
    this.analyser.getByteFrequencyData(this.rawFreq);
    this.analyser.getByteTimeDomainData(this.rawTime);

    const alpha = 1 - Math.min(0.88, smoothing * 0.85);
    const freqLen = this.rawFreq.length;
    const usableBins = Math.floor(freqLen * 0.65);

    for (let i = 0; i < BIN_COUNT; i++) {
      // Mild logarithmic frequency distribution so low/mid music details read clearly
      const t = i / (BIN_COUNT - 1);
      const mapped = Math.floor(Math.pow(t, 1.55) * (usableBins - 1));
      const next = Math.min(usableBins - 1, mapped + 1);
      const rawVal = Math.max(this.rawFreq[mapped], this.rawFreq[next]) / 255;
      const boosted = Math.min(1, rawVal * sensitivity);
      this.fft[i] = boosted;
      this.fftSmooth[i] += (boosted - this.fftSmooth[i]) * alpha;

      const timeIdx = Math.floor(t * (this.rawTime.length - 1));
      this.waveform[i] = ((this.rawTime[timeIdx] - 128) / 128) * Math.min(1.6, sensitivity);
    }
  }

  private updateDemoAudioData(t: number, sensitivity: number, smoothing: number) {
    const alpha = 1 - Math.min(0.85, smoothing * 0.72);
    const beat = Math.pow(0.5 + 0.5 * Math.sin(t * 2.2), 3);
    const pulse2 = 0.5 + 0.5 * Math.sin(t * 1.15 + 0.8);

    for (let i = 0; i < BIN_COUNT; i++) {
      const f = i / (BIN_COUNT - 1);
      const bass = Math.exp(-f * 8.5) * (0.55 + 0.45 * beat);
      const ridge1 = Math.exp(-Math.pow((f - (0.24 + 0.1 * Math.sin(t * 0.7))) / 0.085, 2)) * (0.45 + 0.32 * pulse2);
      const ridge2 = Math.exp(-Math.pow((f - (0.52 + 0.14 * Math.cos(t * 0.53))) / 0.11, 2)) * (0.28 + 0.25 * Math.sin(t * 1.8 + i * 0.08));
      const harmonic = 0.12 * Math.abs(Math.sin(f * 26 - t * 3.4)) * (1 - f * 0.55);
      const shimmer = Math.exp(-Math.pow((f - 0.82) / 0.09, 2)) * (0.14 + 0.12 * Math.abs(Math.sin(t * 4.1)));
      const target = Math.min(1, (bass + ridge1 + ridge2 + harmonic + shimmer) * sensitivity * 0.82);

      this.fft[i] = target;
      this.fftSmooth[i] += (target - this.fftSmooth[i]) * alpha;

      const phase = f * Math.PI * 10 - t * 5.2;
      this.waveform[i] =
        (Math.sin(phase) * (0.24 + 0.2 * beat) +
          Math.sin(phase * 2.5 + t * 1.7) * 0.16 +
          Math.cos(phase * 0.5 - t * 0.9) * 0.12) *
        Math.min(1.4, sensitivity);
    }
  }

  private drawDemoVideoFrame(_t: number, _settings?: ScannerSettings) {
    const ctx = this.videoCtx;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }

  private drawAcousticRadarFrame(t: number, settings: ScannerSettings) {
    const ctx = this.videoCtx;
    const isBlue = settings.palette === 'cobalt' || settings.palette === 'cyan';
    const accent = isBlue ? '#38bdf8' : settings.palette === 'platinum' ? '#e2e8f0' : '#f59e0b';

    ctx.fillStyle = 'rgba(4, 10, 22, 0.38)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Spectrum contour bars mapped into optical field so 3D depth reacts to audio file/mic
    const cx = CANVAS_W / 2;
    const cy = CANVAS_H / 2;
    for (let i = 0; i < 48; i++) {
      const bin = Math.floor((i / 47) * (BIN_COUNT - 1));
      const amp = this.fftSmooth[bin];
      const angle = (i / 48) * Math.PI * 2 + t * 0.25;
      const r1 = 22;
      const r2 = 24 + amp * 68;
      ctx.strokeStyle = i % 2 === 0 ? accent : '#e2e8f0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
      ctx.stroke();
    }

    // Center live waveform
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < BIN_COUNT; i++) {
      const px = (i / (BIN_COUNT - 1)) * CANVAS_W;
      const py = cy + this.waveform[i] * 58;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  private sampleGridFromCanvas(): { lumAvg: number; motionAvg: number; edgeAvg: number } {
    this.sampleCtx.drawImage(this.videoCanvas, 0, 0, GRID_W, GRID_H);
    const img = this.sampleCtx.getImageData(0, 0, GRID_W, GRID_H).data;

    let lumSum = 0;
    let motionSum = 0;

    for (let i = 0; i < GRID_COUNT; i++) {
      const p = i * 4;
      const r = img[p];
      const g = img[p + 1];
      const b = img[p + 2];

      this.rgb[i * 3] = r;
      this.rgb[i * 3 + 1] = g;
      this.rgb[i * 3 + 2] = b;

      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      motionSum += Math.abs(lum - this.prevLuminance[i]);
      this.prevLuminance[i] = lum;
      this.luminance[i] = lum;
      lumSum += lum;
    }

    // 1. Initialize running background on first frame
    if (!this.bgInitialized) {
      for (let i = 0; i < GRID_COUNT; i++) {
        this.bgLuminance[i] = this.luminance[i];
        this.bgRgb[i * 3] = this.rgb[i * 3];
        this.bgRgb[i * 3 + 1] = this.rgb[i * 3 + 1];
        this.bgRgb[i * 3 + 2] = this.rgb[i * 3 + 2];
      }
      this.bgInitialized = true;
    }

    // 2. Estimate ambient border (background table/wall) color for contrast separation
    let bR = 0;
    let bG = 0;
    let bB = 0;
    let bCount = 0;
    for (let x = 0; x < GRID_W; x++) {
      const top = x * 3;
      const bot = ((GRID_H - 1) * GRID_W + x) * 3;
      bR += this.rgb[top] + this.rgb[bot];
      bG += this.rgb[top + 1] + this.rgb[bot + 1];
      bB += this.rgb[top + 2] + this.rgb[bot + 2];
      bCount += 2;
    }
    bR /= bCount;
    bG /= bCount;
    bB /= bCount;

    // 3. Global mean frame shift compensation (rejects subtle auto-exposure flicker)
    let meanDiff = 0;
    for (let i = 0; i < GRID_COUNT; i++) {
      meanDiff += this.luminance[i] - this.bgLuminance[i];
    }
    meanDiff /= GRID_COUNT;

    // 4. Center ROI object segmentation (edges + bg-color contrast + compensated foreground)
    let edgeSum = 0;
    this.rawMask.fill(0);
    this.cleanMask.fill(0);
    this.salienceMap.fill(0);

    const roiLeft = Math.floor(GRID_W * 0.12);
    const roiRight = Math.floor(GRID_W * 0.88);
    const roiTop = Math.floor(GRID_H * 0.10);
    const roiBottom = Math.floor(GRID_H * 0.90);

    for (let y = 1; y < GRID_H - 1; y++) {
      const row = y * GRID_W;
      const inY = y >= roiTop && y <= roiBottom;
      for (let x = 1; x < GRID_W - 1; x++) {
        const idx = row + x;
        const lum = this.luminance[idx];
        const gx = this.luminance[idx + 1] - this.luminance[idx - 1];
        const gy = this.luminance[idx + GRID_W] - this.luminance[idx - GRID_W];
        const mag = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 2.6);
        this.edges[idx] = mag;
        edgeSum += mag;

        const r = this.rgb[idx * 3];
        const g = this.rgb[idx * 3 + 1];
        const b = this.rgb[idx * 3 + 2];

        // Slow background adaptation outside locked objects
        const fgLum = Math.abs((lum - this.bgLuminance[idx]) - meanDiff);
        const fgColor =
          (Math.abs(r - this.bgRgb[idx * 3]) +
            Math.abs(g - this.bgRgb[idx * 3 + 1]) +
            Math.abs(b - this.bgRgb[idx * 3 + 2])) /
          765;

        const borderDist =
          (Math.abs(r - bR) + Math.abs(g - bG) + Math.abs(b - bB)) / 765;

        // Only update background slowly where pixel looks quiet
        if (mag < 0.16 && fgLum < 0.1) {
          this.bgLuminance[idx] += (lum - this.bgLuminance[idx]) * 0.014;
          this.bgRgb[idx * 3] += (r - this.bgRgb[idx * 3]) * 0.014;
          this.bgRgb[idx * 3 + 1] += (g - this.bgRgb[idx * 3 + 1]) * 0.014;
          this.bgRgb[idx * 3 + 2] += (b - this.bgRgb[idx * 3 + 2]) * 0.014;
        }

        if (!inY || x < roiLeft || x > roiRight) continue;

        const nx = x / (GRID_W - 1);
        const ny = y / (GRID_H - 1);
        const centerDist = Math.hypot((nx - 0.5) * 1.15, ny - 0.5);
        const centerWeight = Math.max(0.55, 1.25 - centerDist * 1.15);

        // Dedicated object salience favors crisp object silhouettes + distinct table contrast + foreground delta
        const salience = (mag * 0.65 + borderDist * 0.85 + fgLum * 0.95 + fgColor * 0.85) * centerWeight;
        this.salienceMap[idx] = salience;
        if (salience > 0.36) {
          this.rawMask[idx] = 1;
        }
      }
    }

    // 5. 3x3 Morphological opening filter to erase isolated background specks/noise
    let activeWeightSum = 0;
    let weightedX = 0;
    let weightedY = 0;
    let activeCount = 0;
    this.activeXs.length = 0;
    this.activeYs.length = 0;

    for (let y = roiTop; y <= roiBottom; y++) {
      const row = y * GRID_W;
      for (let x = roiLeft; x <= roiRight; x++) {
        const idx = row + x;
        if (!this.rawMask[idx]) continue;

        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const nRow = (y + dy) * GRID_W;
          for (let dx = -1; dx <= 1; dx++) {
            neighbors += this.rawMask[nRow + x + dx];
          }
        }
        if (neighbors >= 4) {
          this.cleanMask[idx] = 1;
          const s = this.salienceMap[idx];
          activeCount++;
          activeWeightSum += s;
          weightedX += (x / (GRID_W - 1)) * s;
          weightedY += (y / (GRID_H - 1)) * s;
          this.activeXs.push(x);
          this.activeYs.push(y);
        }
      }
    }

    const totalInner = (GRID_W - 2) * (GRID_H - 2);
    const roiArea = Math.max(1, (roiRight - roiLeft) * (roiBottom - roiTop));
    const coverageRatio = activeCount / roiArea;
    // Reject tiny specks (<3.5% ROI) and empty/wall false full-frame hits (>88% ROI)
    const isDetected = activeCount >= 22 && coverageRatio >= 0.035 && coverageRatio <= 0.88 && activeWeightSum > 8;

    if (isDetected) {
      // Percentile-clipped bounding box ignores stray outlier edge pixels
      this.activeXs.sort((a, b) => a - b);
      this.activeYs.sort((a, b) => a - b);
      const n = this.activeXs.length;
      const lo = Math.floor(n * 0.06);
      const hi = Math.min(n - 1, Math.floor(n * 0.94));
      const pad = 0.035;

      const rawX = Math.max(0.06, this.activeXs[lo] / GRID_W - pad);
      const rawY = Math.max(0.06, this.activeYs[lo] / GRID_H - pad);
      const rawRight = Math.min(0.94, this.activeXs[hi] / GRID_W + pad);
      const rawBottom = Math.min(0.94, this.activeYs[hi] / GRID_H + pad);
      const rawW = Math.max(0.16, Math.min(0.82, rawRight - rawX));
      const rawH = Math.max(0.18, Math.min(0.82, rawBottom - rawY));
      const rawCx = weightedX / activeWeightSum;
      const rawCy = weightedY / activeWeightSum;

      // Smooth exponential damping so lock reticle glides solidly onto the object
      const damp = 0.2;
      this.objectTrack.x += (rawX - this.objectTrack.x) * damp;
      this.objectTrack.y += (rawY - this.objectTrack.y) * damp;
      this.objectTrack.w += (rawW - this.objectTrack.w) * damp;
      this.objectTrack.h += (rawH - this.objectTrack.h) * damp;
      this.objectTrack.cx += (rawCx - this.objectTrack.cx) * damp;
      this.objectTrack.cy += (rawCy - this.objectTrack.cy) * damp;
      this.objectTrack.detected = true;
      this.objectTrack.widthPct = Math.round(this.objectTrack.w * 100);
      this.objectTrack.heightPct = Math.round(this.objectTrack.h * 100);
      this.objectTrack.coveragePct = Math.min(100, Math.round(coverageRatio * 100));
      this.objectTrack.confidencePct = Math.min(
        99,
        Math.round(52 + Math.min(1, activeWeightSum / 110) * 47),
      );

      const shift = Math.hypot(
        this.objectTrack.cx - this.prevTrackCx,
        this.objectTrack.cy - this.prevTrackCy,
      );
      this.prevTrackCx = this.objectTrack.cx;
      this.prevTrackCy = this.objectTrack.cy;
      if (shift < 0.026) {
        this.objectTrack.stability = Math.min(1, this.objectTrack.stability + 0.038);
      } else {
        this.objectTrack.stability = Math.max(0, this.objectTrack.stability - 0.05);
      }
    } else {
      this.objectTrack.detected = false;
      this.objectTrack.coveragePct = 0;
      this.objectTrack.widthPct = 0;
      this.objectTrack.heightPct = 0;
      this.objectTrack.confidencePct = Math.max(0, this.objectTrack.confidencePct - 8);
      this.objectTrack.stability = Math.max(0, this.objectTrack.stability - 0.06);
    }

    return {
      lumAvg: lumSum / GRID_COUNT,
      motionAvg: motionSum / GRID_COUNT,
      edgeAvg: edgeSum / totalInner,
    };
  }

  public dispose() {
    this.stopDemoAudio();
    this.stopStream();
    this.pauseFilePlayback();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }
}
