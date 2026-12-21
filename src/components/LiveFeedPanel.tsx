import { useEffect, useRef } from 'react';
import { Camera, Focus, ScanSearch, SwitchCamera, Video, VideoOff } from 'lucide-react';
import { SignalProcessor } from '../engine/signalProcessor';
import type {
  CameraFacing,
  ObjectTrackState,
  SourceMode,
  TargetMatchState,
} from '../types/scanner';

const MASK_W = 64;
const MASK_H = 36;
const ROI_X = 0.12;
const ROI_Y = 0.10;
const ROI_W = 0.76;
const ROI_H = 0.80;
export const TARGET_REFERENCE_IMG = '/assets/aistudio/images_c22a01e2.jfif';

interface LiveFeedPanelProps {
  processor: SignalProcessor;
  source: SourceMode;
  cameraFacing: CameraFacing;
  objectTrack: ObjectTrackState;
  targetMatch: TargetMatchState;
  requireTargetMatch: boolean;
  autoScanOnLock: boolean;
  objectFocusOnly: boolean;
  captureFlash?: boolean;
  cameraError?: string | null;
  capturedThumb?: string | null;
  paused: boolean;
  onOpenCamera: () => void;
  onCapturePhoto: () => void;
  onSwitchCamera: () => void;
  onCloseCamera: () => void;
  onToggleFocusOnly: () => void;
  onCalibrateBg: () => void;
  onVerifyNow: () => void;
}

export function LiveFeedPanel({
  processor,
  source,
  cameraFacing,
  objectTrack,
  targetMatch,
  requireTargetMatch,
  autoScanOnLock,
  objectFocusOnly,
  captureFlash = false,
  cameraError = null,
  capturedThumb = null,
  paused,
  onOpenCamera,
  onCapturePhoto,
  onSwitchCamera,
  onCloseCamera,
  onToggleFocusOnly,
  onCalibrateBg,
  onVerifyNow,
}: LiveFeedPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  const sourceRef = useRef(source);
  const facingRef = useRef(cameraFacing);
  const focusOnlyRef = useRef(objectFocusOnly);
  const targetMatchRef = useRef(targetMatch);
  const requireMatchRef = useRef(requireTargetMatch);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    sourceRef.current = source;
  }, [source]);

  useEffect(() => {
    facingRef.current = cameraFacing;
  }, [cameraFacing]);

  useEffect(() => {
    focusOnlyRef.current = objectFocusOnly;
  }, [objectFocusOnly]);

  useEffect(() => {
    targetMatchRef.current = targetMatch;
  }, [targetMatch]);

  useEffect(() => {
    requireMatchRef.current = requireTargetMatch;
  }, [requireTargetMatch]);

  // Mount live camera stream directly onto the real DOM <video> for native 30-60fps video decoding
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (source === 'camera') {
      processor.setLiveVideoElement(el);
      const stream = processor.getMediaStream();
      if (stream && el.srcObject !== stream) {
        el.srcObject = stream;
        void el.play().catch(() => undefined);
      }
    } else {
      processor.setLiveVideoElement(null);
      if (el.srcObject) el.srcObject = null;
    }
    return () => {
      if (source !== 'camera') {
        processor.setLiveVideoElement(null);
      }
    };
  }, [cameraFacing, processor, source]);

  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (pausedRef.current && lastDraw !== 0) return;
      if (now - lastDraw < 40) return;
      lastDraw = now;

      const dest = canvasRef.current;
      if (!dest) return;
      const ctx = dest.getContext('2d');
      if (!ctx) return;

      const w = dest.width;
      const h = dest.height;
      const isCamera = sourceRef.current === 'camera';
      const mirror = isCamera && facingRef.current === 'user';

      if (isCamera) {
        // Keep overlay transparent so the native hardware-accelerated <video> plays smoothly beneath
        ctx.clearRect(0, 0, w, h);
      } else {
        const src = processor.getVideoCanvas();
        ctx.drawImage(src, 0, 0, w, h);
      }

      const focusOnly = focusOnlyRef.current;
      const tr = processor.getObjectTrack();
      const tm = targetMatchRef.current;
      const strict = requireMatchRef.current;

      const isMatched = tm.status === 'matched' && tm.matched;
      const isRejected = tm.status === 'rejected';
      const isChecking = tm.status === 'checking';

      const reticleColor = isMatched
        ? '#34d399'
        : isRejected
          ? '#f87171'
          : isChecking
            ? '#fbbf24'
            : !strict && tr.stability >= 0.96
              ? '#34d399'
              : '#38bdf8';

      const reticleFill = isMatched
        ? 'rgba(52, 211, 153, 0.48)'
        : isRejected
          ? 'rgba(248, 113, 113, 0.48)'
          : isChecking
            ? 'rgba(251, 191, 36, 0.48)'
            : 'rgba(56, 189, 248, 0.42)';

      const roiPx = ROI_X * w;
      const roiPy = ROI_Y * h;
      const roiPw = ROI_W * w;
      const roiPh = ROI_H * h;

      // Spotlight cutout dims background outside the locked object (or outside ROI while searching)
      if (isCamera && focusOnly) {
        if (tr.detected) {
          const rawBx = mirror ? 1 - tr.x - tr.w : tr.x;
          const bx = Math.max(0, rawBx * w);
          const by = Math.max(0, tr.y * h);
          const bw = Math.min(w - bx, tr.w * w);
          const bh = Math.min(h - by, tr.h * h);

          ctx.fillStyle = 'rgba(4, 10, 22, 0.52)';
          ctx.fillRect(0, 0, w, by);
          ctx.fillRect(0, by + bh, w, h - (by + bh));
          ctx.fillRect(0, by, bx, bh);
          ctx.fillRect(bx + bw, by, w - (bx + bw), bh);
        } else {
          ctx.fillStyle = 'rgba(4, 10, 22, 0.36)';
          ctx.fillRect(0, 0, w, roiPy);
          ctx.fillRect(0, roiPy + roiPh, w, h - (roiPy + roiPh));
          ctx.fillRect(0, roiPy, roiPx, roiPh);
          ctx.fillRect(roiPx + roiPw, roiPy, w - (roiPx + roiPw), roiPh);
        }
      }

      // Draw isolated object silhouette contour dots from the real 64x36 foreground mask
      if (isCamera && tr.detected && focusOnly) {
        const mask = processor.getObjectMask();
        ctx.fillStyle = reticleFill;
        const cellW = w / MASK_W;
        const cellH = h / MASK_H;
        const dotR = Math.max(1.3, cellW * 0.24);

        for (let y = 1; y < MASK_H - 1; y++) {
          const row = y * MASK_W;
          for (let x = 1; x < MASK_W - 1; x++) {
            const idx = row + x;
            if (!mask[idx]) continue;
            const isEdge =
              !mask[idx - 1] ||
              !mask[idx + 1] ||
              !mask[idx - MASK_W] ||
              !mask[idx + MASK_W];
            if (!isEdge) continue;
            const drawX = mirror ? MASK_W - 1 - x : x;
            ctx.fillRect((drawX + 0.5) * cellW - dotR, (y + 0.5) * cellH - dotR, dotR * 2, dotR * 2);
          }
        }
      }

      // Center ROI placement frame
      if (isCamera) {
        ctx.save();
        ctx.strokeStyle = isMatched
          ? 'rgba(52, 211, 153, 0.5)'
          : isRejected
            ? 'rgba(248, 113, 113, 0.45)'
            : tr.detected
              ? 'rgba(148, 163, 184, 0.26)'
              : 'rgba(56, 189, 248, 0.58)';
        ctx.lineWidth = tr.detected ? 1 : 1.5;
        ctx.setLineDash([6, 6]);
        ctx.strokeRect(roiPx, roiPy, roiPw, roiPh);
        ctx.restore();

        if (!tr.detected) {
          const prompt = strict ? 'วางฝาไฮโลสานในกรอบ' : 'วางวัตถุในกรอบ';
          ctx.font = '600 13.5px "Noto Sans Thai", sans-serif';
          const pw = ctx.measureText(prompt).width + 18;
          const px = (w - pw) / 2;
          const py = h / 2 - 12;
          ctx.fillStyle = 'rgba(5, 10, 20, 0.72)';
          ctx.fillRect(px, py, pw, 24);
          ctx.fillStyle = '#bae6fd';
          ctx.fillText(prompt, px + 9, py + 16.5);
        }
      }

      // Draw live object tracking reticle directly over detected object
      if (tr.detected) {
        const bx = (mirror ? 1 - tr.x - tr.w : tr.x) * w;
        const by = tr.y * h;
        const bw = tr.w * w;
        const bh = tr.h * h;
        const cx = (mirror ? 1 - tr.cx : tr.cx) * w;
        const cy = tr.cy * h;

        ctx.strokeStyle = reticleFill;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, by, bw, bh);

        const corner = Math.max(12, Math.min(26, Math.min(bw, bh) * 0.24));
        ctx.strokeStyle = reticleColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(bx, by + corner);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + corner, by);
        ctx.moveTo(bx + bw - corner, by);
        ctx.lineTo(bx + bw, by);
        ctx.lineTo(bx + bw, by + corner);
        ctx.moveTo(bx, by + bh - corner);
        ctx.lineTo(bx, by + bh);
        ctx.lineTo(bx + corner, by + bh);
        ctx.moveTo(bx + bw - corner, by + bh);
        ctx.lineTo(bx + bw, by + bh);
        ctx.lineTo(bx + bw, by + bh - corner);
        ctx.stroke();

        ctx.strokeStyle = reticleColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy);
        ctx.lineTo(cx + 8, cy);
        ctx.moveTo(cx, cy - 8);
        ctx.lineTo(cx, cy + 8);
        ctx.stroke();

        if (isCamera || (!strict && tr.confidencePct > 55)) {
          const text = isMatched
            ? `ตรงต้นแบบ ${tm.confidence}%`
            : isChecking
              ? 'กำลังตรวจต้นแบบ...'
              : isRejected
                ? `ไม่ตรง: ${tm.detectedObject}`
                : strict
                  ? `รอตรวจต้นแบบ ${tr.confidencePct}%`
                  : `วัตถุ ${tr.confidencePct}% · ${tr.widthPct}×${tr.heightPct}%`;
          ctx.font = '600 12px "Noto Sans Thai", "IBM Plex Mono", sans-serif';
          const tw = Math.min(w - 12, ctx.measureText(text).width + 12);
          const labelX = Math.max(6, Math.min(w - tw - 6, bx));
          const labelY = Math.max(6, by - 24);
          ctx.fillStyle = 'rgba(5, 10, 20, 0.88)';
          ctx.fillRect(labelX, labelY, tw, 20);
          ctx.fillStyle = reticleColor;
          ctx.fillText(text, labelX + 6, labelY + 14.2, tw - 12);
        }
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [processor]);

  const headerLabel =
    source === 'camera'
      ? cameraFacing === 'environment'
        ? 'วิดีโอกล้องหลัง'
        : 'วิดีโอกล้องหน้า'
      : source === 'file'
        ? 'สื่อจากไฟล์'
        : source === 'mic'
          ? 'สัญญาณไมค์'
          : 'ภาพสาธิต';

  const trackStatus =
    source !== 'camera'
      ? requireTargetMatch
        ? 'ล็อกต้นแบบ'
        : 'โหมดสาธิต'
      : targetMatch.status === 'matched'
        ? `ตรง ${targetMatch.confidence}%`
        : targetMatch.status === 'checking'
          ? 'กำลังตรวจ...'
          : targetMatch.status === 'rejected'
            ? 'ไม่ตรงต้นแบบ'
            : !objectTrack.detected
              ? 'รอวัตถุ'
              : `จับ ${Math.round(objectTrack.stability * 100)}%`;

  const statusTone =
    source === 'camera' && targetMatch.status === 'matched'
      ? 'text-emerald-300'
      : source === 'camera' && targetMatch.status === 'rejected'
        ? 'text-rose-300'
        : source === 'camera' && targetMatch.status === 'checking'
          ? 'text-amber-300'
          : 'text-sky-300/80';

  const barColor =
    targetMatch.status === 'matched'
      ? '#34d399'
      : targetMatch.status === 'rejected'
        ? '#f87171'
        : targetMatch.status === 'checking'
          ? '#fbbf24'
          : autoScanOnLock
            ? '#38bdf8'
            : '#94a3b8';

  return (
    <div className="relative flex flex-col h-full w-full overflow-hidden rounded-lg border border-sky-400/20 bg-[#060f1f]">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] font-medium text-sky-200/90 border-b border-sky-400/12">
        <span className="whitespace-nowrap truncate">{headerLabel}</span>
        <span className={`text-[10px] font-mono-num whitespace-nowrap shrink-0 ${statusTone}`}>
          {trackStatus}
        </span>
      </div>

      {/* Live Video + Object Reticle Overlay */}
      <div className="relative flex-1 min-h-[190px] sm:min-h-[220px] w-full overflow-hidden bg-black">
        {/* Native hardware-accelerated live camera video element */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-150 ${
            source === 'camera' ? 'opacity-100' : 'opacity-0 pointer-events-none'
          } ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
        />

        {/* If a still photo was captured via device camera/file picker, display it cleanly */}
        {source !== 'camera' && capturedThumb && (
          <img
            src={capturedThumb}
            alt="ภาพถ่ายที่จับได้"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}

        {/* Transparent tracking reticle & object mask overlay (or full canvas in demo/mic/file mode) */}
        <canvas
          ref={canvasRef}
          width={480}
          height={320}
          className={`relative z-10 h-full w-full object-cover ${
            source !== 'camera' && capturedThumb ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {/* Crisp shutter flash on photo capture */}
        {captureFlash && (
          <div className="pointer-events-none absolute inset-0 z-20 bg-white/70 transition-opacity duration-150" />
        )}

        {/* Reference Object Thumbnail Guide */}
        {requireTargetMatch && (
          <div
            className={`pointer-events-none absolute top-2 left-2 z-20 flex flex-col items-center overflow-hidden rounded-md border bg-[#040a16]/92 p-0.5 ${
              targetMatch.status === 'matched'
                ? 'border-emerald-400/80'
                : targetMatch.status === 'rejected'
                  ? 'border-rose-400/70'
                  : 'border-sky-400/45'
            }`}
          >
            <img
              src={TARGET_REFERENCE_IMG}
              alt="วัตถุต้นแบบที่ต้องสแกน"
              className="h-10 w-10 rounded-[4px] object-cover"
            />
            <span className="px-1 pt-0.5 text-[9px] font-medium leading-tight text-sky-100 whitespace-nowrap">
              ต้นแบบ
            </span>
          </div>
        )}

        {/* Delicate outer framing brackets */}
        {!requireTargetMatch && (
          <span className="pointer-events-none absolute top-2 left-2 z-20 h-4 w-4 border-t border-l border-sky-300/45" />
        )}
        <span className="pointer-events-none absolute top-2 right-2 z-20 h-4 w-4 border-t border-r border-sky-300/45" />
        <span className="pointer-events-none absolute bottom-2 left-2 z-20 h-4 w-4 border-b border-l border-sky-300/45" />
        <span className="pointer-events-none absolute bottom-2 right-2 z-20 h-4 w-4 border-b border-r border-sky-300/45" />

        {/* Direct camera controls overlaid cleanly along bottom edge */}
        <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-2 pb-2 pt-8">
          {source !== 'camera' ? (
            <div className="flex flex-col items-center gap-1.5">
              {cameraError && (
                <p className="w-full text-center text-[10px] leading-snug text-amber-200 bg-[#071326]/90 border border-amber-400/35 rounded-md px-2 py-1">
                  {cameraError}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenCamera}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sky-400/50 bg-[#0b2754]/95 px-2.5 text-[11px] font-medium text-sky-100 whitespace-nowrap shrink-0 transition-colors hover:bg-[#143c7a] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
                >
                  <Video className="h-3.5 w-3.5 text-sky-300" />
                  <span>อนุญาตเปิดกล้อง</span>
                </button>
                <button
                  type="button"
                  onClick={onCapturePhoto}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-[#0a2d27]/95 px-2.5 text-[11px] font-medium text-emerald-100 whitespace-nowrap shrink-0 transition-colors hover:border-emerald-300 hover:text-white"
                >
                  <Camera className="h-3.5 w-3.5 text-emerald-300" />
                  <span>ถ่ายรูป</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:items-center sm:justify-center">
              {requireTargetMatch && (
                <button
                  type="button"
                  onClick={onVerifyNow}
                  disabled={targetMatch.status === 'checking'}
                  title="จับภาพจากกล้องเพื่อตรวจกับฝาไฮโลสานต้นแบบ"
                  className="col-span-2 sm:col-span-1 inline-flex h-7 items-center justify-center gap-1 rounded-md border border-emerald-400/55 bg-[#0a2d27]/95 px-2.5 text-[10px] font-semibold text-emerald-100 whitespace-nowrap shrink-0 transition-colors hover:border-emerald-300 hover:text-white disabled:opacity-55"
                >
                  <Camera className="h-3 w-3 text-emerald-300" />
                  <span>{targetMatch.status === 'checking' ? 'กำลังตรวจ...' : 'จับภาพตรวจต้นแบบ'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onCalibrateBg}
                title="บันทึกภาพพื้นหลังปัจจุบันเพื่อแยกวัตถุให้แม่นยำขึ้น"
                className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-sky-400/35 bg-[#071326]/92 px-2 text-[10px] font-medium text-sky-100 whitespace-nowrap shrink-0 transition-colors hover:border-sky-300/60 hover:text-white"
              >
                <ScanSearch className="h-3 w-3 text-sky-300" />
                <span>ตั้งพื้นหลัง</span>
              </button>
              <button
                type="button"
                onClick={onToggleFocusOnly}
                title="เปิด/ปิดการหรี่พื้นหลังเพื่อเน้นเฉพาะวัตถุ"
                className={`inline-flex h-7 items-center justify-center gap-1 rounded-md border px-2 text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  objectFocusOnly
                    ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/18 bg-[#071326]/92 text-slate-300 hover:border-sky-400/45 hover:text-white'
                }`}
              >
                <Focus className="h-3 w-3" />
                <span>เฉพาะวัตถุ</span>
              </button>
              <button
                type="button"
                onClick={onSwitchCamera}
                title="สลับกล้องหน้า/หลัง"
                className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-white/18 bg-[#071326]/92 px-2 text-[10px] font-medium text-slate-100 whitespace-nowrap shrink-0 transition-colors hover:border-sky-400/50 hover:text-white"
              >
                <SwitchCamera className="h-3 w-3 text-sky-300" />
                <span>สลับกล้อง</span>
              </button>
              <button
                type="button"
                onClick={onCloseCamera}
                title="ปิดกล้อง"
                className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-white/18 bg-[#071326]/92 px-2 text-[10px] font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:border-red-400/50 hover:text-red-200"
              >
                <VideoOff className="h-3 w-3" />
                <span>ปิดกล้อง</span>
              </button>
            </div>
          )}
        </div>

        {/* Hairline lock stability progress bar when camera is active */}
        {source === 'camera' && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-white/10">
            <div
              className="h-full origin-left transition-transform duration-100"
              style={{
                transform: `scaleX(${targetMatch.status === 'matched' ? 1 : objectTrack.stability})`,
                backgroundColor: barColor,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
