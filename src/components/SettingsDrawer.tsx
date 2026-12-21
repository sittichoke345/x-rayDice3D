import { useRef } from 'react';
import {
  Download,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  PALETTES,
  type CameraPreset,
  type CupStyle,
  type SavedSnapshot,
  type ScanPalette,
  type ScannerSettings,
  type SourceMode,
} from '../types/scanner';

interface PWASettingsControlProps {
  keepScreenAwake: boolean;
  updateAvailable: boolean;
  checkingUpdate: boolean;
  clearingCache: boolean;
  onToggleKeepScreenAwake: () => void;
  onCheckForUpdate: () => void;
  onApplyUpdate: () => void;
  onClearOfflineCache: () => void;
}

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  source: SourceMode;
  cameraPreset: CameraPreset;
  settings: ScannerSettings;
  snapshots: SavedSnapshot[];
  pwa: PWASettingsControlProps;
  onSelectCamera: (preset: CameraPreset) => void;
  onUpdateSettings: (partial: Partial<ScannerSettings>) => void;
  onDownloadSnapshot: (snap: SavedSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onExportData: () => void;
  onImportData: (file: File) => void;
}

const CUP_STYLES: { id: CupStyle; label: string }[] = [
  { id: 'xray', label: 'โปร่งแสง' },
  { id: 'opaque', label: 'ทึบแสง' },
  { id: 'wireframe', label: 'โครงลวด' },
];

const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'free', label: 'อิสระ' },
  { id: 'front', label: 'หน้าตรง' },
  { id: 'top', label: 'ด้านบน' },
  { id: 'side', label: 'ด้านข้าง' },
];

export function SettingsDrawer({
  open,
  onClose,
  source,
  cameraPreset,
  settings,
  snapshots,
  pwa,
  onSelectCamera,
  onUpdateSettings,
  onDownloadSnapshot,
  onDeleteSnapshot,
  onExportData,
  onImportData,
}: SettingsDrawerProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  if (!open) return null;
  const accent = PALETTES[settings.palette].accentCss;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-[#020612]/70 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl border border-sky-400/20 bg-[#0b1526] p-5 shadow-2xl max-h-[85vh] overflow-y-auto dock-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="text-base font-semibold text-white">ปรับแต่งการสแกน</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างตั้งค่า"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Dice count selector */}
          <div>
            <p className="mb-2 text-xs text-slate-400">จำนวนลูกเต๋า</p>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#060f1f] p-1">
              {([3, 2] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => onUpdateSettings({ diceCount: cnt })}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    settings.diceCount === cnt
                      ? 'bg-[#2563eb] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cnt} ลูก
                </button>
              ))}
            </div>
          </div>

          {/* Cup style & camera presets */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="mb-2 text-xs text-slate-400">ลักษณะถ้วยครอบ</p>
              <div className="flex items-center gap-1 rounded-lg bg-[#060f1f] p-1">
                {CUP_STYLES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ cupStyle: opt.id })}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      settings.cupStyle === opt.id
                        ? 'bg-[#2563eb] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs text-slate-400">มุมกล้อง 3 มิติ</p>
              <div className="flex items-center gap-1 rounded-lg bg-[#060f1f] p-1">
                {CAMERA_PRESETS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectCamera(opt.id)}
                    className={`flex-1 rounded-md py-1.5 text-xs transition-colors whitespace-nowrap ${
                      cameraPreset === opt.id
                        ? 'bg-white/14 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Palette & toggles */}
          <div className="space-y-3 border-t border-white/8 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400">โทนสีสแกน</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(PALETTES) as ScanPalette[]).map((pId) => {
                  const p = PALETTES[pId];
                  const active = settings.palette === pId;
                  return (
                    <button
                      key={pId}
                      type="button"
                      onClick={() => onUpdateSettings({ palette: pId })}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white/16 text-white font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: p.primaryHex }}
                      />
                      <span>{p.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ requireTargetMatch: !settings.requireTargetMatch })
                }
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                  settings.requireTargetMatch
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/12 text-slate-400 hover:text-slate-200'
                }`}
              >
                ล็อกเฉพาะฝาไฮโลต้นแบบ
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ objectFocusOnly: !settings.objectFocusOnly })}
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                  settings.objectFocusOnly
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/12 text-slate-400 hover:text-slate-200'
                }`}
              >
                โฟกัสเฉพาะวัตถุ
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ autoScanOnLock: !settings.autoScanOnLock })}
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                  settings.autoScanOnLock
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/12 text-slate-400 hover:text-slate-200'
                }`}
              >
                จับวัตถุแล้วสแกนอัตโนมัติ
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ showWireframe: !settings.showWireframe })}
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  settings.showWireframe
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : 'border-white/12 text-slate-400 hover:text-slate-200'
                }`}
              >
                โครงตาข่าย
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ showScanBeam: !settings.showScanBeam })}
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  settings.showScanBeam
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : 'border-white/12 text-slate-400 hover:text-slate-200'
                }`}
              >
                ลำแสงสแกน
              </button>
              {source === 'demo' && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ demoAudioOn: !settings.demoAudioOn })}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition-colors ${
                    settings.demoAudioOn
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                      : 'border-white/12 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {settings.demoAudioOn ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  <span>เสียงสาธิต</span>
                </button>
              )}
            </div>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/8 pt-4">
            <label className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">ความไวเสียง</span>
                <span className="font-mono-num text-slate-400">{settings.sensitivity.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.4}
                step={0.1}
                value={settings.sensitivity}
                onChange={(e) => onUpdateSettings({ sensitivity: parseFloat(e.target.value) })}
                className="scanner-slider"
                style={{ '--slider-accent': accent } as React.CSSProperties}
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">ความเร็วลำแสงสแกน</span>
                <span className="font-mono-num text-slate-400">{settings.scanSpeed.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.2}
                step={0.1}
                value={settings.scanSpeed}
                onChange={(e) => onUpdateSettings({ scanSpeed: parseFloat(e.target.value) })}
                className="scanner-slider"
                style={{ '--slider-accent': accent } as React.CSSProperties}
              />
            </label>
          </div>

          {/* Snapshot Gallery */}
          <div className="border-t border-white/8 pt-4">
            <p className="mb-2.5 text-xs text-slate-400">
              ภาพที่บันทึกไว้ ({snapshots.length})
            </p>
            {snapshots.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-500">
                ยังไม่มีภาพสแกนที่บันทึก กดปุ่มกล้องด้านบนเพื่อบันทึกภาพ 3 มิติ
              </p>
            ) : (
              <div className="dock-scroll flex gap-2.5 overflow-x-auto pb-1">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="w-36 shrink-0 overflow-hidden rounded-lg border border-white/12 bg-[#060f1f]"
                  >
                    <img
                      src={snap.dataUrl}
                      alt={`ภาพสแกน ${snap.mode}`}
                      className="h-20 w-full object-cover"
                    />
                    <div className="flex items-center justify-between px-2 py-1 text-[10px] text-slate-300">
                      <span className="font-mono-num truncate">
                        {snap.dominantFreqHz} Hz
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onDownloadSnapshot(snap)}
                          aria-label="ดาวน์โหลดภาพ"
                          className="rounded p-1 text-slate-400 hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          aria-label="ลบภาพ"
                          className="rounded p-1 text-slate-400 hover:text-red-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* Local Device Backup (Export / Import JSON) */}
          <div className="border-t border-white/8 pt-4 space-y-2.5">
            <p className="text-xs text-slate-400">สำรอง / นำเข้าข้อมูลในเครื่อง (.json)</p>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportData(file);
                e.target.value = '';
              }}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onExportData}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#060f1f] px-3 py-2 text-xs font-medium text-sky-100 transition-colors hover:border-sky-400/50 hover:bg-[#0e1e38] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-sky-300" />
                <span>บันทึกไฟล์ลงเครื่อง</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-100 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 text-emerald-300" />
                <span>นำเข้าข้อมูล (Import)</span>
              </button>
            </div>
          </div>

          {/* Mobile App / PWA Settings */}
          <div className="border-t border-white/8 pt-4 space-y-2.5">
            <p className="text-xs text-slate-400">การตั้งค่าแอปมือถือ (PWA)</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={pwa.onToggleKeepScreenAwake}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                  pwa.keepScreenAwake
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/12 bg-[#060f1f] text-slate-300 hover:text-white'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>หน้าจอสว่างค้างขณะสแกน</span>
              </button>
              <button
                type="button"
                onClick={pwa.updateAvailable ? pwa.onApplyUpdate : pwa.onCheckForUpdate}
                disabled={pwa.checkingUpdate}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors whitespace-nowrap disabled:opacity-60 ${
                  pwa.updateAvailable
                    ? 'border-sky-400/60 bg-[#1d4ed8] text-white font-medium'
                    : 'border-sky-400/25 bg-[#060f1f] text-sky-100 hover:border-sky-400/50'
                }`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${pwa.checkingUpdate ? 'animate-spin' : ''}`} />
                <span>
                  {pwa.updateAvailable
                    ? 'อัปเดตเวอร์ชันใหม่'
                    : pwa.checkingUpdate
                      ? 'กำลังตรวจ...'
                      : 'ตรวจอัปเดตแอป'}
                </span>
              </button>
              <button
                type="button"
                onClick={pwa.onClearOfflineCache}
                disabled={pwa.clearingCache}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#060f1f] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-rose-400/40 hover:text-rose-200 whitespace-nowrap disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{pwa.clearingCache ? 'กำลังล้าง...' : 'ล้างแคชออฟไลน์'}</span>
              </button>
            </div>
            <PWAInstallButton variant="drawer" />
          </div>
        </div>
      </div>
    </div>
  );
}
