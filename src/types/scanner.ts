export type SourceMode = 'demo' | 'mic' | 'camera' | 'file';

export type ScanMode = 'dice' | 'hybrid' | 'waterfall' | 'depth' | 'resonance';

export type CameraPreset = 'free' | 'front' | 'top' | 'side';

export type ScanPalette = 'cobalt' | 'amber' | 'cyan' | 'platinum';

export type DepthChannel = 'luminance' | 'edges' | 'combined';

export type CupStyle = 'xray' | 'opaque' | 'wireframe';

export type DicePhase = 'idle' | 'shaking' | 'scanning' | 'done';

export interface DiceScanStatus {
  values: [number, number, number];
  count: 2 | 3;
  total: number;
  phase: DicePhase;
  progress: number; // 0..1 during scan
  scanned: boolean;
  lockedCount: number; // 0..count dice locked by the scan beam
  scanId: number; // increments every time a scan completes
}

export type MediaKind = 'none' | 'audio' | 'video';

export type CameraFacing = 'environment' | 'user';

export interface ObjectTrackState {
  detected: boolean;
  x: number; // normalized 0..1 left
  y: number; // normalized 0..1 top
  w: number; // normalized 0..1 width
  h: number; // normalized 0..1 height
  cx: number; // normalized centroid X
  cy: number; // normalized centroid Y
  coveragePct: number;
  confidencePct: number;
  widthPct: number;
  heightPct: number;
  stability: number; // 0..1 rises as object holds steady
}

export interface PaletteConfig {
  id: ScanPalette;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  lowHex: string;
  midHex: string;
  highHex: string;
  accentCss: string;
}

export const PALETTES: Record<ScanPalette, PaletteConfig> = {
  cobalt: {
    id: 'cobalt',
    label: 'น้ำเงินสแกน',
    primaryHex: '#38bdf8',
    secondaryHex: '#2dd4bf',
    lowHex: '#0c234a',
    midHex: '#2563eb',
    highHex: '#bae6fd',
    accentCss: '#38bdf8',
  },
  amber: {
    id: 'amber',
    label: 'อำพัน',
    primaryHex: '#f59e0b',
    secondaryHex: '#38bdf8',
    lowHex: '#1e293b',
    midHex: '#d97706',
    highHex: '#fef3c7',
    accentCss: '#f59e0b',
  },
  cyan: {
    id: 'cyan',
    label: 'ฟ้าใส',
    primaryHex: '#38bdf8',
    secondaryHex: '#2dd4bf',
    lowHex: '#0f172a',
    midHex: '#0284c7',
    highHex: '#e0f2fe',
    accentCss: '#38bdf8',
  },
  platinum: {
    id: 'platinum',
    label: 'แพลทินัม',
    primaryHex: '#e2e8f0',
    secondaryHex: '#94a3b8',
    lowHex: '#1e293b',
    midHex: '#94a3b8',
    highHex: '#ffffff',
    accentCss: '#e2e8f0',
  },
};

export interface LiveMetrics {
  dominantFreqHz: number;
  rmsDb: number;
  bass: number;
  mid: number;
  treble: number;
  luminancePct: number;
  motionPct: number;
  edgePct: number;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  mediaKind: MediaKind;
  fileName: string | null;
  hasVideoSignal: boolean;
  hasAudioSignal: boolean;
  dice: DiceScanStatus;
  objectTrack: ObjectTrackState;
}

export type TargetVerifyStatus = 'idle' | 'checking' | 'matched' | 'rejected' | 'error';

export interface TargetMatchState {
  status: TargetVerifyStatus;
  matched: boolean;
  confidence: number;
  detectedObject: string;
  reason: string;
  checkedAt: number;
}

export interface ScannerSettings {
  sensitivity: number;   // 0.4 - 2.5
  depthGain: number;     // 0.3 - 2.2
  scanSpeed: number;     // 0.2 - 2.2
  smoothing: number;     // 0.1 - 0.9
  palette: ScanPalette;
  depthChannel: DepthChannel;
  cupStyle: CupStyle;
  cupLifted: boolean;
  diceCount: 2 | 3;
  autoScanOnLock: boolean;
  requireTargetMatch: boolean;
  objectFocusOnly: boolean;
  showWireframe: boolean;
  showScanBeam: boolean;
  demoAudioOn: boolean;
  paused: boolean;
  muted: boolean;
}

export interface SavedSnapshot {
  id: string;
  createdAt: number;
  dataUrl: string;
  mode: ScanMode;
  source: SourceMode;
  dominantFreqHz: number;
  rmsDb: number;
  luminancePct: number;
}

export interface SignalFrameData {
  fft: Float32Array;       // length 128 normalized [0..1]
  waveform: Float32Array;  // length 128 signed [-1..1]
  gridWidth: number;       // e.g. 64
  gridHeight: number;      // e.g. 36
  luminance: Float32Array; // length gridWidth * gridHeight [0..1]
  edges: Float32Array;     // length gridWidth * gridHeight [0..1]
  rgb: Uint8Array;         // length gridWidth * gridHeight * 3 [0..255]
  videoCanvas: HTMLCanvasElement;
  videoTextureNeedsUpdate: boolean;
  metrics: LiveMetrics;
}
