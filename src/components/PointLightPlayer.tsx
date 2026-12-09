import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

interface PointLightPlayerProps {
  frames: number[][][];
  fps: number;
  title: string;
  accentColor?: string;
  showIds?: boolean;
  heightPx?: number;
}

export const PointLightPlayer: React.FC<PointLightPlayerProps> = ({
  frames,
  fps,
  title,
  accentColor = '#0f766e',
  showIds = true,
  heightPx = 340,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [coordsHover, setCoordsHover] = useState<{ x: number; y: number } | null>(null);

  const totalFrames = frames.length;

  const bounds = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const fr of frames) {
      for (const pt of fr) {
        if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          if (pt[0] < minX) minX = pt[0];
          if (pt[0] > maxX) maxX = pt[0];
          if (pt[1] < minY) minY = pt[1];
          if (pt[1] > maxY) maxY = pt[1];
        }
      }
    }
    if (!Number.isFinite(minX)) return null;
    return {
      minX,
      minY,
      spanX: Math.max(40, maxX - minX),
      spanY: Math.max(40, maxY - minY),
    };
  }, [frames]);

  useEffect(() => {
    setFrameIdx(0);
  }, [frames]);

  useEffect(() => {
    if (!playing || totalFrames <= 1) return;
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(5, fps)));
    const timer = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % totalFrames);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, totalFrames, fps]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || totalFrames === 0 || !bounds) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle clinical grid
    ctx.fillStyle = '#090f1c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let gx = 40; gx < w; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 40; gy < h; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const pad = 36;
    const scale = Math.min((w - 2 * pad) / bounds.spanX, (h - 2 * pad) / bounds.spanY);
    const offsetX = (w - bounds.spanX * scale) * 0.5 - bounds.minX * scale;
    const offsetY = (h - bounds.spanY * scale) * 0.5 - bounds.minY * scale;

    const toCanvas = (pt: number[]) => [pt[0] * scale + offsetX, pt[1] * scale + offsetY];
    const curFrame = frames[Math.min(frameIdx, totalFrames - 1)] || [];

    // Motion trails (last 10 frames)
    if (showTrails) {
      const startTrail = Math.max(0, frameIdx - 10);
      const nPts = curFrame.length;
      for (let j = 0; j < nPts; j++) {
        ctx.beginPath();
        let started = false;
        for (let t = startTrail; t <= frameIdx; t++) {
          const p = frames[t]?.[j];
          if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
          const [cx, cy] = toCanvas(p);
          if (!started) {
            ctx.moveTo(cx, cy);
            started = true;
          } else {
            ctx.lineTo(cx, cy);
          }
        }
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.36)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Points
    curFrame.forEach((pt, idx) => {
      if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return;
      const [cx, cy] = toCanvas(pt);
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = accentColor === '#0f172a' ? '#2dd4bf' : accentColor;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      if (showIds) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        ctx.font = '10px IBM Plex Mono, monospace';
        ctx.fillText(String(idx), cx + 6, cy + 3);
      }
    });
  }, [frames, bounds, frameIdx, showTrails, showIds, accentColor, totalFrames]);

  return (
    <div className="glass-card rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200/70 bg-white/50 gap-3">
        <span className="text-sm font-semibold text-slate-900 truncate">{title}</span>
        <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap shrink-0 flex items-center gap-2">
          <span>
            فریم {totalFrames > 0 ? frameIdx + 1 : 0} از {totalFrames}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span dir="ltr">{fps.toFixed(0)} fps</span>
        </span>
      </div>
      <div className="relative bg-slate-950 flex justify-center">
        <canvas
          ref={canvasRef}
          width={480}
          height={heightPx}
          data-testid="point-light-canvas"
          className="w-full max-w-[480px] cursor-crosshair block"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setCoordsHover({
              x: Math.round(((e.clientX - rect.left) / rect.width) * 480),
              y: Math.round(((e.clientY - rect.top) / rect.height) * heightPx),
            });
          }}
          onMouseLeave={() => setCoordsHover(null)}
        />
        {coordsHover && (
          <div
            dir="ltr"
            className="absolute bottom-2 right-2 px-2 py-0.5 bg-slate-900/90 border border-slate-700 text-[11px] font-mono tabular-nums text-slate-200 rounded"
          >
            x:{coordsHover.x} y:{coordsHover.y}
          </div>
        )}
      </div>
      <div className="px-4 py-2.5 border-t border-slate-200/70 flex flex-wrap items-center gap-3 bg-white/45">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? 'توقف پخش' : 'شروع پخش'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300/80 rounded-lg bg-white/80 text-slate-800 hover:bg-white whitespace-nowrap shrink-0"
        >
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {playing ? 'توقف' : 'پخش'}
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setFrameIdx(0);
          }}
          aria-label="بازنشانی فریم"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300/80 rounded-lg bg-white/80 text-slate-800 hover:bg-white whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          بازنشانی
        </button>
        <input
          type="range"
          min={0}
          max={Math.max(0, totalFrames - 1)}
          value={frameIdx}
          aria-label="نوار پیمایش فریم"
          onChange={(e) => {
            setPlaying(false);
            setFrameIdx(Number(e.target.value));
          }}
          className="flex-1 min-w-[120px] accent-teal-700"
        />
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={showTrails}
            onChange={(e) => setShowTrails(e.target.checked)}
            className="accent-teal-700"
          />
          نمایش رد حرکت
        </label>
      </div>
    </div>
  );
};
