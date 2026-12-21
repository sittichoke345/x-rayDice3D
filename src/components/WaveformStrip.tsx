import { useEffect, useRef } from 'react';
import { SignalProcessor } from '../engine/signalProcessor';
import {
  PALETTES,
  type DiceScanStatus,
  type ScanPalette,
  type SourceMode,
} from '../types/scanner';

interface WaveformStripProps {
  processor: SignalProcessor;
  source: SourceMode;
  dice: DiceScanStatus;
  palette: ScanPalette;
  freqHz: number;
  rmsDb: number;
  paused: boolean;
}

const SOURCE_DESC: Record<SourceMode, string> = {
  demo: 'วิเคราะห์สัญญาณ · สาธิต',
  mic: 'วิเคราะห์สัญญาณ · ไมโครโฟน',
  camera: 'วิเคราะห์สัญญาณ · กล้องและเสียง',
  file: 'วิเคราะห์สัญญาณ · ไฟล์สื่อ',
};

export function WaveformStrip({
  processor,
  source,
  dice,
  palette,
  freqHz,
  rmsDb,
  paused,
}: WaveformStripProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  const paletteRef = useRef(palette);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    paletteRef.current = palette;
  }, [palette]);

  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (pausedRef.current && lastDraw !== 0) return;
      if (now - lastDraw < 40) return;
      lastDraw = now;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle center baseline
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      const wave = processor.getWaveform();
      const pal = PALETTES[paletteRef.current];
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, pal.primaryHex);
      grad.addColorStop(0.5, pal.highHex);
      grad.addColorStop(1, pal.secondaryHex);

      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < wave.length; i++) {
        const x = (i / (wave.length - 1)) * w;
        const y = h / 2 + wave[i] * (h * 0.42);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [processor]);

  const statusRight =
    dice.phase === 'shaking'
      ? 'กำลังเขย่าถ้วย'
      : dice.phase === 'scanning'
        ? `กำลังสแกน ${Math.round(dice.progress * 100)}%`
        : 'สแกนเสร็จสมบูรณ์';

  return (
    <div className="mt-3 rounded-lg border border-sky-400/14 bg-[#060f1f] px-3.5 py-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-300/85 truncate">
          {SOURCE_DESC[source]}
          <span className="ml-2 font-mono-num text-slate-400">
            {freqHz > 0 ? `${freqHz} Hz` : '— Hz'} · {rmsDb.toFixed(0)} dB
          </span>
        </span>
        <span
          className="font-medium whitespace-nowrap shrink-0 font-mono-num"
          style={{ color: PALETTES[palette].secondaryHex }}
        >
          {statusRight}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        width={640}
        height={42}
        className="h-9 w-full block"
      />
    </div>
  );
}
