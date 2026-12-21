import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  QrCode,
  Share,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const SHARED_APP_URL =
  'https://ais-pre-m2m3we5a4iqid7i44vk7gx-430547752141.asia-northeast1.run.app/';

interface PWAInstallButtonProps {
  variant?: 'header' | 'qr' | 'drawer';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return SHARED_APP_URL;
    // When previewing on ais-dev-*, point QR/links to the shareable URL so phones can open it.
    if (window.location.hostname.startsWith('ais-dev-')) {
      return SHARED_APP_URL;
    }
    return `${window.location.origin}/`;
  }, []);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  // Hide the header install button once already installed as a standalone PWA,
  // while keeping the QR button available for sharing with other phones.
  if (isInstalled && variant === 'header') {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable && !isInstalled) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: 'X-ray Dice 3D',
        text: 'สแกนหรือเปิดลิงก์นี้เพื่อติดตั้งแอป X-ray Dice 3D ลงมือถือ',
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet.
    }
  };

  const handleDownloadQR = () => {
    const svg = qrWrapRef.current?.querySelector('svg');
    if (!svg) return;
    const size = 640;
    const pad = 48;
    const serialized = new XMLSerializer().serializeToString(svg);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size + 76;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
        ctx.fillStyle = '#050a14';
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('X-ray Dice 3D', canvas.width / 2, size + 24);
        ctx.fillStyle = '#475569';
        ctx.font = '18px sans-serif';
        ctx.fillText('สแกนเพื่อเปิดและติดตั้งแอป', canvas.width / 2, size + 54);
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = 'xray-dice-3d-qr.png';
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          title="ติดตั้งลงหน้าจอมือถือ"
          aria-label="ติดตั้งแอป"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-400/35 bg-[#112447] px-3 text-xs font-medium text-sky-100 transition-colors hover:border-sky-400/60 hover:bg-[#1a3465] whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-sky-300" />
          <span className="sm:hidden">ติดตั้ง</span>
          <span className="hidden sm:inline">ติดตั้งแอป</span>
        </button>
      ) : variant === 'qr' ? (
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          title="QR Code สำหรับติดตั้งลงมือถือ"
          aria-label="แสดง QR Code ติดตั้ง"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-sky-400/25 bg-[#0b1526] text-sky-300 transition-colors hover:border-sky-400/50 hover:text-white"
        >
          <QrCode className="h-4 w-4" />
        </button>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          {!isInstalled && (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-[#143061] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] whitespace-nowrap"
            >
              <Smartphone className="h-4 w-4 text-sky-200" />
              <span>ติดตั้ง X-ray Dice 3D</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="flex items-center justify-center gap-2 rounded-xl border border-sky-400/25 bg-[#060f1f] px-4 py-2.5 text-xs font-medium text-sky-100 transition-colors hover:border-sky-400/50 hover:bg-[#0e1e38] whitespace-nowrap"
          >
            <QrCode className="h-4 w-4 text-sky-300" />
            <span>QR / ลิงก์ติดตั้ง</span>
          </button>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#020612]/80 p-0 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-guide-title"
            className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl border border-sky-400/25 bg-[#0b1526] p-5 shadow-2xl max-h-[90vh] overflow-y-auto dock-scroll"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="X-ray Dice 3D"
                  className="h-11 w-11 shrink-0 rounded-xl border border-sky-400/30"
                />
                <div className="min-w-0">
                  <h3 id="pwa-guide-title" className="text-sm font-semibold text-white">
                    QR Code ติดตั้งแอป
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    สแกนด้วยกล้องมือถือเพื่อเปิดและติดตั้งได้ทันที
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="ปิดคำแนะนำการติดตั้ง"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scannable High-Contrast QR Code */}
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-sky-400/20 bg-[#060f1f] p-4">
              <div ref={qrWrapRef} className="rounded-xl bg-white p-3 shadow-sm">
                <QRCodeSVG
                  value={shareUrl}
                  size={200}
                  level="H"
                  bgColor="#ffffff"
                  fgColor="#050a14"
                  aria-label="QR Code สำหรับเปิดและติดตั้งแอป X-ray Dice 3D"
                />
              </div>
              <p className="w-full truncate text-center font-mono-num text-[11px] text-sky-200/90">
                {shareUrl}
              </p>
              <button
                type="button"
                onClick={handleDownloadQR}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#112447] px-3.5 py-1.5 text-xs font-medium text-sky-100 hover:bg-[#1a3465] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-sky-300" />
                <span>บันทึกรูป QR (PNG)</span>
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2 text-xs text-slate-200">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-300">
                    <Share className="h-3 w-3" />
                  </span>
                  <span>
                    1. เปิดลิงก์ใน <strong>Safari</strong> แล้วแตะ <strong>แชร์ (Share)</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-300">
                    <PlusSquare className="h-3 w-3" />
                  </span>
                  <span>
                    2. เลือก <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2 text-xs text-slate-200">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-300">
                    <MoreVertical className="h-3 w-3" />
                  </span>
                  <span>
                    1. เปิดลิงก์ใน <strong>Chrome</strong> แล้วแตะเมนู <strong>⋮</strong> มุมขวาบน
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-300">
                    <Download className="h-3 w-3" />
                  </span>
                  <span>
                    2. เลือก <strong>ติดตั้งแอป</strong> หรือ <strong>เพิ่มลงในหน้าจอหลัก</strong>
                  </span>
                </li>
              </ol>
            )}

            {isInIframe && (
              <div className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
                QR นี้ชี้ไปที่ลิงก์แชร์สำหรับเปิดบนมือถือโดยตรงครับ
              </div>
            )}

            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#11203a] px-3 py-2 text-xs font-medium text-sky-100 hover:bg-[#1a3058] whitespace-nowrap"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</span>
              </button>
              {canNativeShare ? (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1d4ed8] px-3 py-2 text-xs font-medium text-white hover:bg-[#2563eb] whitespace-nowrap"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>แชร์ลิงก์</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="inline-flex flex-1 items-center justify-center rounded-lg bg-[#1d4ed8] px-3 py-2 text-xs font-medium text-white hover:bg-[#2563eb] whitespace-nowrap"
                >
                  ปิด
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
