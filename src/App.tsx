import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Dices,
  Loader2,
  Lock,
  Mic,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  Video,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { DieFaceIcon } from './components/DieFaceIcon';
import { LiveFeedPanel, TARGET_REFERENCE_IMG } from './components/LiveFeedPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ScannerViewport, type ScannerViewportHandle } from './components/ScannerViewport';
import { SettingsDrawer } from './components/SettingsDrawer';
import { WaveformStrip } from './components/WaveformStrip';
import { SignalProcessor } from './engine/signalProcessor';
import { usePWASettings } from './hooks/usePWASettings';
import {
  PALETTES,
  type CameraPreset,
  type LiveMetrics,
  type SavedSnapshot,
  type ScanMode,
  type ScannerSettings,
  type SourceMode,
  type TargetMatchState,
} from './types/scanner';

const STORAGE_KEY = 'voxlumen_snapshots_v1';

const INITIAL_METRICS: LiveMetrics = {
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
    values: [3, 5, 3],
    count: 3,
    total: 11,
    phase: 'idle',
    progress: 0,
    scanned: false,
    lockedCount: 0,
    scanId: 0,
  },
  objectTrack: {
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
  },
};

const INITIAL_SETTINGS: ScannerSettings = {
  sensitivity: 1.15,
  depthGain: 1.1,
  scanSpeed: 1.0,
  smoothing: 0.65,
  palette: 'cobalt',
  depthChannel: 'combined',
  cupStyle: 'xray',
  cupLifted: false,
  diceCount: 3,
  autoScanOnLock: false,
  requireTargetMatch: true,
  objectFocusOnly: true,
  showWireframe: true,
  showScanBeam: true,
  demoAudioOn: false,
  paused: false,
  muted: false,
};

const INITIAL_TARGET_MATCH: TargetMatchState = {
  status: 'idle',
  matched: false,
  confidence: 0,
  detectedObject: '',
  reason: '',
  checkedAt: 0,
};

const MODE_OPTIONS: { id: ScanMode; label: string }[] = [
  { id: 'dice', label: 'ถ้วยลูกเต๋า' },
  { id: 'hybrid', label: 'ผสมผสาน' },
  { id: 'waterfall', label: 'คลื่นเสียง' },
  { id: 'depth', label: 'ความลึกภาพ' },
  { id: 'resonance', label: 'เรโซแนนซ์' },
];

function loadSavedSnapshots(): SavedSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

export default function App() {
  const viewportRef = useRef<ScannerViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const processor = useMemo(() => new SignalProcessor(), []);

  const [source, setSource] = useState<SourceMode>('demo');
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<ScanMode>('dice');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('free');
  const [settings, setSettings] = useState<ScannerSettings>(INITIAL_SETTINGS);
  const [metrics, setMetrics] = useState<LiveMetrics>(INITIAL_METRICS);
  const [targetMatch, setTargetMatch] = useState<TargetMatchState>(INITIAL_TARGET_MATCH);
  const [snapshots, setSnapshots] = useState<SavedSnapshot[]>(loadSavedSnapshots);
  const [diceHistory, setDiceHistory] = useState<
    Array<{ id: number; values: number[]; total: number }>
  >([]);
  const [shuffleFaces, setShuffleFaces] = useState<[number, number, number]>([2, 6, 4]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [capturedThumb, setCapturedThumb] = useState<string | null>(null);
  const [captureFlash, setCaptureFlash] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const lastRecordedScanIdRef = useRef<number>(0);
  const lastAutoScanRef = useRef<number>(0);
  const lastVerifyAttemptRef = useRef<number>(0);
  const verifyInFlightRef = useRef<boolean>(false);
  const missingSinceRef = useRef<number | null>(null);
  const lastErrorToastRef = useRef<number>(0);
  const cameraClosedManuallyRef = useRef<boolean>(false);
  const flashTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const pwa = usePWASettings(showToast);

  // Handle PWA home-screen shortcut launch parameters (?action=settings / ?action=camera)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (action === 'settings') {
      setSettingsOpen(true);
      params.delete('action');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    } else if (action === 'camera') {
      cameraClosedManuallyRef.current = false;
      params.delete('action');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      processor.dispose();
    };
  }, [processor]);

  // Always auto-open live camera on every app launch, tab resume, or permission grant
  useEffect(() => {
    let active = true;
    let opening = false;
    let permStatus: PermissionStatus | null = null;

    const tryAutoOpen = () => {
      if (!active || opening || cameraClosedManuallyRef.current) return;
      const stream = processor.getMediaStream();
      if (processor.getSourceMode() === 'camera' && stream && stream.active) {
        setSource('camera');
        setCameraError(null);
        return;
      }
      opening = true;
      void processor.setSourceMode('camera', 'environment').then((res) => {
        opening = false;
        if (!active) return;
        if (res.ok) {
          setSource('camera');
          setCameraError(null);
          setTargetMatch(INITIAL_TARGET_MATCH);
          setCapturedThumb(null);
          missingSinceRef.current = null;
          setSettings((prev) => ({ ...prev, demoAudioOn: false, paused: false }));
        } else if (res.message) {
          setCameraError(res.message);
        }
      });
    };

    tryAutoOpen();

    // Immediately start live camera the instant the user grants permission in browser settings
    if (navigator.permissions?.query) {
      void navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (!active) return;
          permStatus = status;
          if (status.state === 'granted') {
            tryAutoOpen();
          }
          status.onchange = () => {
            if (status.state === 'granted') {
              cameraClosedManuallyRef.current = false;
              tryAutoOpen();
            }
          };
        })
        .catch(() => undefined);
    }

    // Re-open live camera whenever user returns to the app/tab on mobile or desktop
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tryAutoOpen();
      }
    };
    const onPageShow = () => tryAutoOpen();

    // If browser required a gesture before opening camera, unlock smoothly on the first tap
    const onFirstPointer = () => {
      tryAutoOpen();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('pointerdown', onFirstPointer, { once: true, passive: true });

    return () => {
      active = false;
      if (permStatus) permStatus.onchange = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('pointerdown', onFirstPointer);
    };
  }, [processor]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshots.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [snapshots]);

  // Kinetic random dice face cycling while shaking or scanning unlocked dice
  const dice = metrics.dice;
  const activeDiceCount = settings.diceCount;
  const isShuffling =
    dice.phase === 'shaking' || (dice.phase === 'scanning' && dice.lockedCount < activeDiceCount);

  useEffect(() => {
    if (!isShuffling) return;
    const id = window.setInterval(() => {
      setShuffleFaces([
        Math.floor(Math.random() * 6) + 1,
        Math.floor(Math.random() * 6) + 1,
        Math.floor(Math.random() * 6) + 1,
      ]);
    }, 70);
    return () => window.clearInterval(id);
  }, [isShuffling]);

  // Record each completed random scan into recent history
  useEffect(() => {
    if (dice.phase === 'done' && dice.scanId > 0 && dice.scanId !== lastRecordedScanIdRef.current) {
      lastRecordedScanIdRef.current = dice.scanId;
      const count = dice.count === 2 ? 2 : 3;
      const vals = dice.values.slice(0, count);
      const total = vals.reduce((acc, n) => acc + n, 0);
      setDiceHistory((prev) =>
        [
          {
            id: dice.scanId,
            values: vals,
            total,
          },
          ...prev,
        ].slice(0, 6),
      );
    }
  }, [dice]);

  const handleUpdateSettings = useCallback(
    (partial: Partial<ScannerSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...partial };
        if (partial.demoAudioOn !== undefined) processor.setDemoAudio(partial.demoAudioOn);
        if (partial.muted !== undefined) processor.setMuted(partial.muted);
        return next;
      });
    },
    [processor],
  );

  const handleSelectSource = useCallback(
    async (nextSource: SourceMode) => {
      cameraClosedManuallyRef.current = nextSource !== 'camera';
      const res = await processor.setSourceMode(nextSource);
      if (res.ok) {
        setSource(nextSource);
        setTargetMatch(INITIAL_TARGET_MATCH);
        setCapturedThumb(null);
        missingSinceRef.current = null;
        if (nextSource !== 'demo') {
          setSettings((prev) => ({ ...prev, demoAudioOn: false, paused: false }));
        }
        if (res.message) showToast(res.message);
      } else if (res.message) {
        showToast(res.message);
      }
    },
    [processor, showToast],
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      const res = await processor.loadFile(file);
      if (res.ok) {
        setSource('file');
        setSettings((prev) => ({ ...prev, demoAudioOn: false, paused: false }));
        showToast(`โหลดไฟล์สำเร็จ: ${file.name}`);
      } else if (res.message) {
        showToast(res.message);
      }
    },
    [processor, showToast],
  );

  const handleCaptureSnapshot = useCallback(() => {
    const dataUrl = viewportRef.current?.captureSnapshot();
    if (!dataUrl) {
      showToast('ไม่สามารถบันทึกภาพได้ในขณะนี้');
      return;
    }
    const snap: SavedSnapshot = {
      id: `snap_${Date.now()}`,
      createdAt: Date.now(),
      dataUrl,
      mode,
      source,
      dominantFreqHz: metrics.dominantFreqHz,
      rmsDb: metrics.rmsDb,
      luminancePct: metrics.luminancePct,
    };
    setSnapshots((prev) => [snap, ...prev].slice(0, 12));
    showToast('บันทึกภาพ 3 มิติเรียบร้อยแล้ว');
  }, [metrics.dominantFreqHz, metrics.luminancePct, metrics.rmsDb, mode, showToast, source]);

  const handleDownloadSnapshot = useCallback((snap: SavedSnapshot) => {
    const link = document.createElement('a');
    link.href = snap.dataUrl;
    link.download = `xray-dice-3d-${snap.mode}-${snap.createdAt}.png`;
    link.click();
  }, []);

  const handleDeleteSnapshot = useCallback((id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleResetCamera = useCallback(() => {
    setCameraPreset('free');
    viewportRef.current?.resetCamera();
  }, []);

  const handleShakeDice = useCallback(() => {
    setMode('dice');
    setSettings((prev) => ({ ...prev, cupLifted: false, paused: false }));
    viewportRef.current?.shakeDice();
  }, []);

  const executeDiceScan = useCallback(() => {
    setMode('dice');
    setSettings((prev) => ({ ...prev, paused: false }));
    viewportRef.current?.scanDice();
  }, []);

  const handleOpenCamera = useCallback(async () => {
    cameraClosedManuallyRef.current = false;
    const res = await processor.setSourceMode('camera', cameraFacing);
    if (res.ok) {
      setSource('camera');
      setCameraError(null);
      setTargetMatch(INITIAL_TARGET_MATCH);
      setCapturedThumb(null);
      missingSinceRef.current = null;
      setSettings((prev) => ({ ...prev, demoAudioOn: false, paused: false }));
      showToast('เปิดกล้องแล้ว — ส่องไปที่ฝาไฮโลไม้ไผ่สานตามต้นแบบ');
    } else if (res.message) {
      setCameraError(res.message);
      showToast(res.message);
    }
  }, [cameraFacing, processor, showToast]);

  const handleSwitchCamera = useCallback(async () => {
    const res = await processor.switchCamera();
    setCameraFacing(res.facing);
    setTargetMatch(INITIAL_TARGET_MATCH);
    setCapturedThumb(null);
    missingSinceRef.current = null;
    if (res.ok) {
      showToast(res.facing === 'environment' ? 'สลับเป็นกล้องหลังแล้ว' : 'สลับเป็นกล้องหน้าแล้ว');
    } else if (res.message) {
      showToast(res.message);
    }
  }, [processor, showToast]);

  const handleCalibrateBg = useCallback(() => {
    processor.calibrateBackground();
    setTargetMatch(INITIAL_TARGET_MATCH);
    setCapturedThumb(null);
    missingSinceRef.current = null;
    showToast('บันทึกพื้นหลังแล้ว — วางฝาไฮโลสานในกรอบเพื่อสแกน');
  }, [processor, showToast]);

  const verifyEncodedFrame = useCallback(
    async (
      base64: string,
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
      triggerScanOnMatch: boolean,
      forceManual: boolean,
    ) => {
      if (verifyInFlightRef.current) return;
      const now = Date.now();
      if (!forceManual && now - lastVerifyAttemptRef.current < 2600) return;

      if (forceManual) {
        setCaptureFlash(true);
        if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = window.setTimeout(() => setCaptureFlash(false), 160);
      }
      setCapturedThumb(`data:${mimeType};base64,${base64}`);

      verifyInFlightRef.current = true;
      lastVerifyAttemptRef.current = now;
      setTargetMatch((prev) => ({ ...prev, status: 'checking' }));

      try {
        const res = await fetch('/api/verify-object', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
          }),
        });
        const data = (await res.json()) as {
          matched?: boolean;
          confidence?: number;
          detectedObject?: string;
          reason?: string;
          error?: string;
        };

        if (!res.ok) {
          const message = data.error ?? 'ไม่สามารถตรวจสอบภาพจากกล้องได้';
          setTargetMatch({
            status: 'error',
            matched: false,
            confidence: 0,
            detectedObject: '',
            reason: message,
            checkedAt: Date.now(),
          });
          if (forceManual || Date.now() - lastErrorToastRef.current > 8000) {
            lastErrorToastRef.current = Date.now();
            showToast(message);
          }
          return;
        }

        const matched = Boolean(data.matched);
        const confidence = typeof data.confidence === 'number' ? Math.round(data.confidence) : 0;
        const detectedObject =
          typeof data.detectedObject === 'string' ? data.detectedObject : '';
        const reason = typeof data.reason === 'string' ? data.reason : '';

        setTargetMatch({
          status: matched ? 'matched' : 'rejected',
          matched,
          confidence,
          detectedObject,
          reason,
          checkedAt: Date.now(),
        });

        if (matched) {
          if (triggerScanOnMatch || settings.autoScanOnLock) {
            lastAutoScanRef.current = Date.now();
            executeDiceScan();
            showToast(`ตรวจพบฝาไฮโลสาน (${confidence}%) — กำลังสแกนลูกเต๋า`);
          } else {
            showToast(`ตรวจพบฝาไฮโลสานแล้ว (${confidence}%)`);
          }
        } else if (forceManual) {
          showToast(reason || `ยังไม่พบฝาไฮโลสานต้นแบบ (${detectedObject || 'วัตถุอื่น'})`);
        }
      } catch {
        const message = 'เชื่อมต่อระบบตรวจสอบภาพไม่สำเร็จ';
        setTargetMatch({
          status: 'error',
          matched: false,
          confidence: 0,
          detectedObject: '',
          reason: message,
          checkedAt: Date.now(),
        });
        if (forceManual || Date.now() - lastErrorToastRef.current > 8000) {
          lastErrorToastRef.current = Date.now();
          showToast(message);
        }
      } finally {
        verifyInFlightRef.current = false;
      }
    },
    [executeDiceScan, settings.autoScanOnLock, showToast],
  );

  const verifyTargetObject = useCallback(
    async (triggerScanOnMatch = false, forceManual = false) => {
      if (source !== 'camera') {
        await handleOpenCamera();
        return;
      }
      const frame = processor.captureCameraFrame();
      if (!frame) {
        if (forceManual) showToast('กล้องยังไม่พร้อม กรุณารอสักครู่');
        return;
      }
      await verifyEncodedFrame(frame.base64, frame.mimeType, triggerScanOnMatch, forceManual);
    },
    [handleOpenCamera, processor, showToast, source, verifyEncodedFrame],
  );

  const handlePhotoFileSelected = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('กรุณาเลือกรูปภาพเท่านั้น');
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 640;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const outW = Math.max(120, Math.round(img.width * scale));
          const outH = Math.max(120, Math.round(img.height * scale));
          const c = document.createElement('canvas');
          c.width = outW;
          c.height = outH;
          const ctx = c.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, outW, outH);
          const dataUrl = c.toDataURL('image/jpeg', 0.84);
          const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
          setCameraError(null);
          void verifyEncodedFrame(base64, 'image/jpeg', true, true);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        showToast('ไม่สามารถเปิดไฟล์รูปภาพนี้ได้');
      };
      img.src = objectUrl;
    },
    [showToast, verifyEncodedFrame],
  );

  const handleScanDice = useCallback(() => {
    if (settings.requireTargetMatch) {
      if (source === 'camera') {
        void verifyTargetObject(true, true);
        return;
      }
      if (!targetMatch.matched) {
        void handleOpenCamera();
        return;
      }
    }
    executeDiceScan();
  }, [
    executeDiceScan,
    handleOpenCamera,
    settings.requireTargetMatch,
    source,
    targetMatch.matched,
    verifyTargetObject,
  ]);

  // Clear verified target lock if the object leaves the camera view for >1.8s
  useEffect(() => {
    if (source !== 'camera' || !settings.requireTargetMatch) return;
    if (metrics.objectTrack.detected) {
      missingSinceRef.current = null;
      return;
    }
    if (missingSinceRef.current === null) {
      missingSinceRef.current = Date.now();
      return;
    }
    if (
      targetMatch.status !== 'idle' &&
      targetMatch.status !== 'checking' &&
      Date.now() - missingSinceRef.current > 1800
    ) {
      setTargetMatch(INITIAL_TARGET_MATCH);
    }
  }, [metrics.objectTrack.detected, settings.requireTargetMatch, source, targetMatch.status]);

  // Only auto-verify steady foreground objects when the user explicitly enables autoScanOnLock
  useEffect(() => {
    if (
      source !== 'camera' ||
      !settings.requireTargetMatch ||
      !settings.autoScanOnLock ||
      settings.paused ||
      targetMatch.matched ||
      targetMatch.status === 'checking' ||
      dice.phase === 'shaking' ||
      dice.phase === 'scanning'
    ) {
      return;
    }
    const tr = metrics.objectTrack;
    if (!tr.detected || tr.stability < 0.45) return;
    const waitMs = targetMatch.status === 'error' ? 6000 : 2800;
    if (Date.now() - lastVerifyAttemptRef.current < waitMs) return;
    void verifyTargetObject(false, false);
  }, [
    dice.phase,
    metrics.objectTrack,
    settings.autoScanOnLock,
    settings.paused,
    settings.requireTargetMatch,
    source,
    targetMatch.matched,
    targetMatch.status,
    verifyTargetObject,
  ]);

  // Auto-trigger 3D dice scan when live camera holds a steady lock on an object
  useEffect(() => {
    if (
      source !== 'camera' ||
      !settings.autoScanOnLock ||
      settings.paused ||
      dice.phase === 'shaking' ||
      dice.phase === 'scanning'
    ) {
      return;
    }
    if (settings.requireTargetMatch) {
      // Strictly gate auto-scan on verified match (handled on match transition above)
      return;
    }
    const tr = metrics.objectTrack;
    if (!tr.detected || tr.stability < 0.96) return;

    const now = Date.now();
    if (now - lastAutoScanRef.current < 4500) return;
    lastAutoScanRef.current = now;
    executeDiceScan();
    showToast('จับวัตถุสำเร็จ — กำลังสแกนลูกเต๋า');
  }, [
    dice.phase,
    executeDiceScan,
    metrics.objectTrack,
    settings.autoScanOnLock,
    settings.paused,
    settings.requireTargetMatch,
    showToast,
    source,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSettings((prev) => ({ ...prev, paused: !prev.paused }));
      } else if (e.key.toLowerCase() === 's') {
        handleScanDice();
      } else if (e.key.toLowerCase() === 'e') {
        handleShakeDice();
      } else if (e.key.toLowerCase() === 'l') {
        setSettings((prev) => ({ ...prev, cupLifted: !prev.cupLifted }));
      } else if (e.key.toLowerCase() === 'r') {
        handleResetCamera();
      } else if (e.key === '1') {
        setMode('dice');
      } else if (e.key === '2') {
        setMode('hybrid');
      } else if (e.key === '3') {
        setMode('waterfall');
      } else if (e.key === '4') {
        setMode('depth');
      } else if (e.key === '5') {
        setMode('resonance');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleResetCamera, handleScanDice, handleShakeDice]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleUploadFile(file);
  };

  const accent = PALETTES[settings.palette].accentCss;

  return (
    <div
      className="safe-area-root min-h-screen w-full overflow-y-auto bg-[#050a14] text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,video/*,.mp3,.wav,.ogg,.m4a,.mp4,.webm,.mov"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadFile(f);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handlePhotoFileSelected(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Minimal Top Bar */}
      <header className="mx-auto flex w-full max-w-[1180px] items-center justify-between gap-2 sm:gap-4 px-3 py-3 sm:px-6 sm:py-4">
        <span className="font-display text-sm sm:text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          X-ray Dice 3D
        </span>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <PWAInstallButton variant="header" />
          <PWAInstallButton variant="qr" />
          <button
            type="button"
            onClick={handleResetCamera}
            title="รีเซ็ตมุมกล้อง (R)"
            aria-label="รีเซ็ตมุมกล้อง"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-sky-400/18 bg-[#0b1526] text-slate-300 transition-colors hover:border-sky-400/40 hover:text-white"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleCaptureSnapshot}
            title="บันทึกภาพ 3 มิติ"
            aria-label="บันทึกภาพ 3 มิติ"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-400/18 bg-[#0b1526] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:text-white whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">บันทึกภาพ</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="ตั้งค่า"
            aria-label="ตั้งค่า"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-400/18 bg-[#0b1526] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:text-white whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">ตั้งค่า</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Dual-Panel Console (Mobile stack matches screenshot · Desktop 2-column studio) */}
      <main className="mx-auto w-full max-w-[1180px] px-4 pb-8 sm:px-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
          {/* LEFT / TOP CARD: Dual Camera + 3D Vision + Full-Width Live Waveform */}
          <section className="flex flex-col rounded-2xl border border-sky-400/20 bg-[#0b1526] p-3.5 sm:p-4 lg:col-span-7 shadow-[0_18px_50px_rgba(0,0,0,0.42)]">
            <div className="grid flex-1 grid-cols-2 gap-3 min-h-[240px] sm:min-h-[310px] lg:min-h-[360px]">
              {/* Left Window: Live Camera / Object Tracking Reticle Canvas */}
              <LiveFeedPanel
                processor={processor}
                source={source}
                cameraFacing={cameraFacing}
                objectTrack={metrics.objectTrack}
                targetMatch={targetMatch}
                requireTargetMatch={settings.requireTargetMatch}
                autoScanOnLock={settings.autoScanOnLock}
                objectFocusOnly={settings.objectFocusOnly}
                captureFlash={captureFlash}
                cameraError={cameraError}
                capturedThumb={capturedThumb}
                paused={settings.paused}
                onOpenCamera={() => void handleOpenCamera()}
                onCapturePhoto={() => photoInputRef.current?.click()}
                onSwitchCamera={() => void handleSwitchCamera()}
                onCloseCamera={() => void handleSelectSource('demo')}
                onToggleFocusOnly={() =>
                  handleUpdateSettings({ objectFocusOnly: !settings.objectFocusOnly })
                }
                onCalibrateBg={handleCalibrateBg}
                onVerifyNow={() => void verifyTargetObject(false, true)}
              />

              {/* Right Window: Interactive 3D Vision (Dice Inside Translucent Blue Cup) */}
              <div className="relative flex flex-col h-full w-full overflow-hidden rounded-lg border border-sky-400/25 bg-[#071022]">
                <div className="flex items-center justify-between px-3 py-2 text-[11px] font-medium text-sky-200/85 border-b border-sky-400/12">
                  <span className="whitespace-nowrap truncate">แบบจำลอง 3 มิติ</span>
                  <span className="text-[10px] text-sky-300/80 whitespace-nowrap shrink-0">
                    {MODE_OPTIONS.find((m) => m.id === mode)?.label}
                  </span>
                </div>
                <div className="relative flex-1 min-h-[180px] sm:min-h-[210px] w-full">
                  <ScannerViewport
                    ref={viewportRef}
                    processor={processor}
                    mode={mode}
                    cameraPreset={cameraPreset}
                    settings={settings}
                    onMetricsUpdate={setMetrics}
                    onCameraPresetClear={() => setCameraPreset('free')}
                  />
                </div>
              </div>
            </div>

            {/* Full-Width Real-Time Waveform Strip */}
            <WaveformStrip
              processor={processor}
              source={source}
              dice={dice}
              palette={settings.palette}
              freqHz={metrics.dominantFreqHz}
              rmsDb={metrics.rmsDb}
              paused={settings.paused}
            />

            {/* Optional File Playback Strip */}
            {source === 'file' && metrics.fileName && (
              <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-sky-400/14 bg-[#060f1f] px-3 py-2">
                <button
                  type="button"
                  onClick={() => processor.toggleFilePlayback()}
                  aria-label={metrics.isPlaying ? 'หยุดเล่นไฟล์' : 'เล่นไฟล์'}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/16"
                >
                  {metrics.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span className="truncate">{metrics.fileName}</span>
                    <span className="font-mono-num text-slate-400 shrink-0 ml-2">
                      {formatTime(metrics.currentTime)} / {formatTime(metrics.duration)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.002}
                    value={metrics.duration > 0 ? metrics.currentTime / metrics.duration : 0}
                    onChange={(e) => processor.seekFile(parseFloat(e.target.value))}
                    className="scanner-slider mt-1"
                    style={{ '--slider-accent': accent } as React.CSSProperties}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdateSettings({ muted: !settings.muted })}
                  aria-label={settings.muted ? 'เปิดเสียง' : 'ปิดเสียง'}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  {settings.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </div>
            )}

            {/* Compact 3D View Mode Switcher */}
            <div className="mt-3 flex flex-wrap items-center gap-1 rounded-lg bg-[#060f1f] p-1">
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    mode === opt.id
                      ? 'bg-[#1d4ed8] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          {/* RIGHT / BOTTOM CARD: 2 or 3 Large Dice Result + Sum + Big Cobalt Scan Button */}
          <section className="flex flex-col justify-between gap-4 rounded-2xl border border-sky-400/20 bg-[#0b1526] p-4 sm:p-5 lg:col-span-5 shadow-[0_18px_50px_rgba(0,0,0,0.42)]">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium tracking-wide text-sky-100/90 whitespace-nowrap">
                  ผลการสแกน
                </h2>
                <div
                  role="group"
                  aria-label="เลือกจำนวนลูกเต๋า"
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-400/20 bg-[#060f1f] p-0.5"
                >
                  {([3, 2] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => handleUpdateSettings({ diceCount: cnt })}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        activeDiceCount === cnt
                          ? 'bg-[#1d4ed8] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {cnt} ลูก
                    </button>
                  ))}
                </div>
              </div>

              {/* 2 or 3 Large Crisp Ivory Dice Icons */}
              <div className="flex items-start justify-center gap-5 sm:gap-6 py-1">
                {Array.from({ length: activeDiceCount }, (_, idx) => {
                  const locked =
                    dice.phase === 'done' ||
                    (dice.phase === 'scanning' && idx < dice.lockedCount);
                  const value = locked ? dice.values[idx] : shuffleFaces[idx];
                  return (
                    <div key={idx} className="flex flex-col items-center gap-2">
                      <DieFaceIcon
                        value={value}
                        size={activeDiceCount === 2 ? 92 : 82}
                        locked={locked}
                        dimmed={!locked}
                        accentColor={dice.phase === 'scanning' && locked ? accent : undefined}
                      />
                      <span className="font-mono-num text-sm font-semibold text-slate-200">
                        {locked ? value : '–'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Wide Total Sum Bar */}
              <div className="flex items-center justify-center gap-3.5 rounded-xl border border-sky-400/22 bg-[#11203a] px-5 py-3.5">
                <span className="text-sm font-medium text-sky-100/85">ผลรวมแต้ม</span>
                <span className="font-mono-num text-3xl font-bold leading-none text-sky-300">
                  {dice.phase === 'done' || dice.lockedCount >= activeDiceCount
                    ? dice.values.slice(0, activeDiceCount).reduce((acc, n) => acc + n, 0)
                    : '–'}
                </span>
              </div>
            </div>

            {/* Action Area */}
            <div className="space-y-3">
              {/* Target Reference Match Status Bar */}
              {settings.requireTargetMatch && (
                <div
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
                    targetMatch.status === 'matched' && targetMatch.matched
                      ? 'border-emerald-400/45 bg-emerald-500/12'
                      : targetMatch.status === 'rejected'
                        ? 'border-rose-400/40 bg-rose-500/10'
                        : targetMatch.status === 'checking'
                          ? 'border-amber-400/40 bg-amber-500/10'
                          : 'border-sky-400/20 bg-[#060f1f]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 shrink-0">
                    <img
                      src={TARGET_REFERENCE_IMG}
                      alt="ฝาไฮโลไม้ไผ่สานต้นแบบ"
                      className="h-10 w-10 rounded-md border border-white/15 object-cover"
                    />
                    {capturedThumb && (
                      <img
                        src={capturedThumb}
                        alt="ภาพล่าสุดจากกล้อง"
                        className={`h-10 w-12 rounded-md border object-cover ${
                          targetMatch.status === 'matched' && targetMatch.matched
                            ? 'border-emerald-400/70'
                            : targetMatch.status === 'rejected'
                              ? 'border-rose-400/70'
                              : 'border-sky-400/40'
                        }`}
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-medium truncate ${
                        targetMatch.status === 'matched' && targetMatch.matched
                          ? 'text-emerald-200'
                          : targetMatch.status === 'rejected'
                            ? 'text-rose-200'
                            : targetMatch.status === 'checking'
                              ? 'text-amber-200'
                              : 'text-sky-100'
                      }`}
                    >
                      {targetMatch.status === 'matched' && targetMatch.matched
                        ? `ตรงกับต้นแบบ ${targetMatch.confidence}% พร้อมสแกน`
                        : targetMatch.status === 'checking'
                          ? 'กำลังเทียบภาพกับต้นแบบ...'
                          : targetMatch.status === 'rejected'
                            ? `ไม่ตรงต้นแบบ (${targetMatch.detectedObject})`
                            : targetMatch.status === 'error'
                              ? 'ตรวจสอบภาพไม่สำเร็จ'
                              : source !== 'camera'
                                ? 'ต้องเห็นฝาไฮโลไม้ไผ่สานก่อนสแกน'
                                : 'ส่องกล้องไปที่ฝาไฮโลสาน'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {targetMatch.reason ||
                        (source !== 'camera'
                          ? 'กดอนุญาตเปิดกล้อง หรือกดถ่ายรูปวัตถุต้นแบบ'
                          : 'กดปุ่มสแกนทุกครั้งเพื่อตรวจจับและสแกนลูกเต๋า')}
                    </p>
                  </div>
                </div>
              )}

              {/* Primary Full-Width Vibrant Blue Scan Button (strictly gated when requireTargetMatch is on) */}
              {(() => {
                const lockedByTarget =
                  settings.requireTargetMatch && !targetMatch.matched;
                const checking = targetMatch.status === 'checking';
                const btnLabel =
                  dice.phase === 'scanning'
                    ? `กำลังสแกน ${Math.round(dice.progress * 100)}%`
                    : checking
                      ? 'กำลังตรวจสอบวัตถุ...'
                      : lockedByTarget && source !== 'camera'
                        ? 'สแกน (เปิดกล้อง)'
                        : 'สแกน';

                return (
                  <button
                    type="button"
                    onClick={handleScanDice}
                    disabled={dice.phase === 'shaking' || checking}
                    className={`flex h-12 w-full items-center justify-center gap-2.5 rounded-xl text-sm font-semibold text-white transition-colors active:scale-[0.99] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 ${
                      lockedByTarget
                        ? source !== 'camera'
                          ? 'bg-[#1d4ed8] shadow-[0_8px_24px_rgba(29,78,216,0.36)] hover:bg-[#1e40af]'
                          : 'border border-sky-400/45 bg-[#122647] hover:bg-[#193561]'
                        : 'bg-[#2563eb] shadow-[0_8px_24px_rgba(37,99,235,0.42)] hover:bg-[#1d4ed8]'
                    }`}
                  >
                    {checking ? (
                      <Loader2 className="h-4.5 w-4.5 animate-spin" />
                    ) : lockedByTarget && source !== 'camera' ? (
                      <Video className="h-4.5 w-4.5" />
                    ) : lockedByTarget ? (
                      targetMatch.status === 'rejected' ? (
                        <Lock className="h-4.5 w-4.5 text-rose-300" />
                      ) : (
                        <ShieldCheck className="h-4.5 w-4.5 text-sky-300" />
                      )
                    ) : (
                      <ScanLine className="h-4.5 w-4.5" />
                    )}
                    <span>{btnLabel}</span>
                  </button>
                );
              })()}

              {/* Secondary Dice Controls */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleShakeDice}
                  disabled={dice.phase === 'shaking'}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-sky-400/18 bg-[#060f1f] px-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <Dices className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span>เขย่าถ้วย</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateSettings({ cupLifted: !settings.cupLifted })}
                  className={`inline-flex h-10 items-center justify-center rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    settings.cupLifted
                      ? 'border-sky-400/60 bg-sky-500/18 text-sky-100'
                      : 'border-sky-400/18 bg-[#060f1f] text-slate-200 hover:border-sky-400/40 hover:text-white'
                  }`}
                >
                  {settings.cupLifted ? 'ปิดถ้วย' : 'เปิดถ้วย'}
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateSettings({ paused: !settings.paused })}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-sky-400/18 bg-[#060f1f] px-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:text-white whitespace-nowrap"
                >
                  {settings.paused ? (
                    <>
                      <Play className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span>สแกนต่อ</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span>หยุดภาพ</span>
                    </>
                  )}
                </button>
              </div>

              {/* Input Source Row */}
              <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-[#060f1f] p-1">
                <button
                  type="button"
                  onClick={() => void handleSelectSource('demo')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    source === 'demo' ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Waves className="h-3 w-3" />
                  <span>สาธิต</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenCamera()}
                  className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    source === 'camera' ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Video className="h-3 w-3" />
                  <span>กล้อง</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSelectSource('mic')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    source === 'mic' ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Mic className="h-3 w-3" />
                  <span>ไมค์</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    source === 'file' ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Upload className="h-3 w-3" />
                  <span>ไฟล์</span>
                </button>
              </div>

              {/* Recent History Strip with Mini Dice Icons */}
              {diceHistory.length > 0 && (
                <div className="border-t border-white/8 pt-2.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-400">
                    <span className="shrink-0">ล่าสุด</span>
                    {diceHistory.slice(0, 4).map((item, idx) => (
                      <span key={item.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                        {idx > 0 && <span aria-hidden="true" className="mr-1.5 text-slate-600">/</span>}
                        {item.values.map((val, dIdx) => (
                          <DieFaceIcon key={dIdx} value={val} size={16} />
                        ))}
                        <span className="font-mono-num text-slate-300">({item.total})</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        source={source}
        cameraPreset={cameraPreset}
        settings={settings}
        snapshots={snapshots}
        pwa={{
          keepScreenAwake: pwa.keepScreenAwake,
          updateAvailable: pwa.updateAvailable,
          checkingUpdate: pwa.checkingUpdate,
          clearingCache: pwa.clearingCache,
          onToggleKeepScreenAwake: pwa.toggleKeepScreenAwake,
          onCheckForUpdate: () => void pwa.checkForUpdate(),
          onApplyUpdate: () => void pwa.applyUpdate(),
          onClearOfflineCache: () => void pwa.clearOfflineCache(),
        }}
        onSelectCamera={setCameraPreset}
        onUpdateSettings={handleUpdateSettings}
        onDownloadSnapshot={handleDownloadSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
        onExportData={() => {
          const payload = {
            app: 'xray-dice-3d',
            version: 1,
            exportedAt: new Date().toISOString(),
            settings: {
              ...settings,
              paused: false,
            },
            snapshots: snapshots.slice(0, 12),
            diceHistory: diceHistory.slice(0, 6),
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], {
            type: 'application/json;charset=utf-8',
          });
          const url = URL.createObjectURL(blob);
          const dateTag = new Date().toISOString().slice(0, 10);
          const link = document.createElement('a');
          link.href = url;
          link.download = `xray-dice-3d-backup-${dateTag}.json`;
          link.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast('บันทึกไฟล์สำรองข้อมูลลงเครื่องเรียบร้อยแล้ว');
        }}
        onImportData={(file) => {
          if (file.size > 15 * 1024 * 1024) {
            showToast('ไฟล์มีขนาดใหญ่เกินไป (จำกัดไม่เกิน 15 MB)');
            return;
          }
          void file
            .text()
            .then((text) => {
              const parsed = JSON.parse(text) as Record<string, unknown>;
              if (!parsed || typeof parsed !== 'object' || parsed.app !== 'xray-dice-3d') {
                showToast('ไฟล์ไม่ถูกต้อง กรุณาเลือกไฟล์สำรองของ X-ray Dice 3D');
                return;
              }
              const clampNum = (v: unknown, min: number, max: number, fallback: number) =>
                typeof v === 'number' && Number.isFinite(v)
                  ? Math.min(max, Math.max(min, v))
                  : fallback;

              if (parsed.settings && typeof parsed.settings === 'object') {
                const s = parsed.settings as Record<string, unknown>;
                const validPalette =
                  typeof s.palette === 'string' && s.palette in PALETTES
                    ? (s.palette as ScannerSettings['palette'])
                    : undefined;
                const validCupStyle =
                  s.cupStyle === 'xray' || s.cupStyle === 'opaque' || s.cupStyle === 'wireframe'
                    ? s.cupStyle
                    : undefined;
                handleUpdateSettings({
                  sensitivity: clampNum(s.sensitivity, 0.4, 2.4, settings.sensitivity),
                  depthGain: clampNum(s.depthGain, 0.2, 2.5, settings.depthGain),
                  scanSpeed: clampNum(s.scanSpeed, 0.2, 2.2, settings.scanSpeed),
                  smoothing: clampNum(s.smoothing, 0.1, 0.95, settings.smoothing),
                  ...(validPalette ? { palette: validPalette } : {}),
                  ...(validCupStyle ? { cupStyle: validCupStyle } : {}),
                  ...(s.diceCount === 2 || s.diceCount === 3
                    ? { diceCount: s.diceCount }
                    : {}),
                  ...(typeof s.requireTargetMatch === 'boolean'
                    ? { requireTargetMatch: s.requireTargetMatch }
                    : {}),
                  ...(typeof s.objectFocusOnly === 'boolean'
                    ? { objectFocusOnly: s.objectFocusOnly }
                    : {}),
                  ...(typeof s.autoScanOnLock === 'boolean'
                    ? { autoScanOnLock: s.autoScanOnLock }
                    : {}),
                  ...(typeof s.showWireframe === 'boolean'
                    ? { showWireframe: s.showWireframe }
                    : {}),
                  ...(typeof s.showScanBeam === 'boolean'
                    ? { showScanBeam: s.showScanBeam }
                    : {}),
                  paused: false,
                });
              }

              if (Array.isArray(parsed.snapshots)) {
                const cleanSnaps: SavedSnapshot[] = parsed.snapshots
                  .filter((item): item is SavedSnapshot => {
                    if (!item || typeof item !== 'object') return false;
                    const rec = item as Record<string, unknown>;
                    return (
                      typeof rec.id === 'string' &&
                      typeof rec.dataUrl === 'string' &&
                      rec.dataUrl.startsWith('data:image/') &&
                      typeof rec.mode === 'string' &&
                      typeof rec.createdAt === 'number' &&
                      typeof rec.dominantFreqHz === 'number'
                    );
                  })
                  .slice(0, 12);
                setSnapshots(cleanSnaps);
              }

              if (Array.isArray(parsed.diceHistory)) {
                const cleanHistory = parsed.diceHistory
                  .map((item, i) => {
                    if (!item || typeof item !== 'object') return null;
                    const rec = item as Record<string, unknown>;
                    if (
                      !Array.isArray(rec.values) ||
                      (rec.values.length !== 2 && rec.values.length !== 3)
                    ) {
                      return null;
                    }
                    const vals = rec.values.map((n) =>
                      typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 6 ? n : null,
                    );
                    if (vals.some((n) => n === null)) return null;
                    const nums = vals as number[];
                    return {
                      id:
                        typeof rec.id === 'number' && Number.isFinite(rec.id)
                          ? rec.id
                          : Date.now() + i,
                      values: nums,
                      total: nums.reduce((acc, n) => acc + n, 0),
                    };
                  })
                  .filter(
                    (x): x is { id: number; values: number[]; total: number } => x !== null,
                  )
                  .slice(0, 6);
                setDiceHistory(cleanHistory);
              }

              showToast('นำเข้าข้อมูลลงเครื่องเรียบร้อยแล้ว');
            })
            .catch(() => {
              showToast('อ่านไฟล์ไม่สำเร็จ กรุณาตรวจสอบว่าเป็นไฟล์ .json ที่ถูกต้อง');
            });
        }}
      />

      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 m-4 flex items-center justify-center rounded-2xl border-2 border-dashed border-sky-400/70 bg-[#050a14]/90">
          <div className="flex flex-col items-center gap-2 text-center px-6">
            <Upload className="h-8 w-8 text-sky-400" />
            <p className="text-base font-semibold text-white">วางไฟล์เสียงหรือวิดีโอที่นี่เพื่อสแกน</p>
            <p className="text-xs text-slate-300">รองรับ MP3, WAV, OGG, M4A, MP4, WebM, MOV</p>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {pwa.updateAvailable && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2.5 rounded-xl border border-sky-400/45 bg-[#0e1e38] px-3.5 py-2 text-xs text-sky-100 shadow-lg whitespace-nowrap">
          <span>มีเวอร์ชันใหม่ของแอป</span>
          <button
            type="button"
            onClick={() => void pwa.applyUpdate()}
            className="rounded-lg bg-[#1d4ed8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#2563eb]"
          >
            อัปเดต
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-sky-400/30 bg-[#0e1c36] px-4 py-2 text-xs font-medium text-sky-100 shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
