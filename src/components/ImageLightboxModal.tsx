import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, RotateCw, Sparkles, X, ZoomIn, ZoomOut } from 'lucide-react';

export const ImageLightboxModal: React.FC<{
  src: string;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onAskAi?: () => void;
}> = ({ src, title = 'Image Preview', subtitle, onClose, onAskAi }) => {
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(2.5, (typeof z === 'number' ? z : 1) + 0.25));
      if (e.key === '-') setZoom((z) => Math.max(0.5, (typeof z === 'number' ? z : 1) - 0.25));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = title || 'image.png';
    if (src.startsWith('http')) {
      a.target = '_blank';
      a.rel = 'noreferrer';
    }
    a.click();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${title}`}
      className="fixed inset-0 z-[70] flex flex-col bg-slate-950/90 text-white backdrop-blur-xs"
      onClick={onClose}
    >
      <header
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-950/90 px-5 py-3"
      >
        <div className="min-w-0">
          <div className="truncate font-display text-sm font-bold text-white">{title}</div>
          {subtitle && (
            <div className="truncate font-mono text-[11px] text-slate-400">{subtitle}</div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/15 bg-white/5 p-0.5 text-xs">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(0.5, Number(((typeof z === 'number' ? z : 1) - 0.25).toFixed(2))))
              }
              aria-label="Zoom out"
              className="rounded-md px-2 py-1 text-slate-200 hover:bg-white/10"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom('fit')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] tabular-nums ${
                zoom === 'fit' ? 'bg-blue-600 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              {zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(2.5, Number(((typeof z === 'number' ? z : 1) + 0.25).toFixed(2))))
              }
              aria-label="Zoom in"
              className="rounded-md px-2 py-1 text-slate-200 hover:bg-white/10"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>Rotate</span>
          </button>

          {onAskAi && (
            <button
              type="button"
              onClick={onAskAi}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ask AI</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </button>

          {src.startsWith('http') && (
            <a
              href={src}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open</span>
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-1 items-center justify-center overflow-auto p-6"
      >
        <img
          src={src}
          alt={title}
          referrerPolicy="no-referrer"
          style={{
            transform: `rotate(${rotation}deg) ${typeof zoom === 'number' ? `scale(${zoom})` : ''}`,
            transformOrigin: 'center center',
            transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className={
            zoom === 'fit'
              ? 'max-h-[82vh] max-w-[92vw] rounded-xl border border-white/15 bg-white object-contain shadow-2xl'
              : 'rounded-xl border border-white/15 bg-white shadow-2xl'
          }
        />
      </div>
    </div>
  );
};
