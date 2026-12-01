import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  FileText,
  Printer,
  RotateCw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderMarkdownToSanitizedHtml } from '../../../lib/hopeDriveVault';
import { DriveResource } from '../../../types/academic';

interface PdfCanvasPreviewerProps {
  resource: DriveResource;
  pdfDoc: PDFDocumentProxy | null;
  fallbackText: string;
  embedFallbackUrl?: string;
  onDownload: () => void;
}

export const PdfCanvasPreviewer: React.FC<PdfCanvasPreviewerProps> = ({
  resource,
  pdfDoc,
  fallbackText,
  embedFallbackUrl,
  onDownload,
}) => {
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [rotation, setRotation] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [renderBusy, setRenderBusy] = useState(false);
  const [containerWidth, setContainerWidth] = useState(760);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Split pages cleanly if using structured fallback document preview
  const fallbackPages = useMemo(() => {
    const clean = (fallbackText || resource.summaryNotes || resource.title).trim();
    const sections = clean.split(/\n{3,}|(?=^##\s)/m).filter((s) => s.trim().length > 0);
    if (sections.length === 0) return [clean];
    const chunks: string[] = [];
    let buffer = '';
    for (const sec of sections) {
      if ((buffer + '\n\n' + sec).length > 1400 && buffer) {
        chunks.push(buffer.trim());
        buffer = sec;
      } else {
        buffer = buffer ? `${buffer}\n\n${sec}` : sec;
      }
    }
    if (buffer.trim()) chunks.push(buffer.trim());
    return chunks.length > 0 ? chunks : [clean];
  }, [fallbackText, resource.summaryNotes, resource.title]);

  const totalPages = pdfDoc ? pdfDoc.numPages : fallbackPages.length;

  useEffect(() => {
    setPage(1);
    setPageInput('1');
    setRotation(0);
    setSearchQuery('');
  }, [resource.id, pdfDoc]);

  // Observe container resize so Split-Screen toggles crisp-fit the PDF canvas cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 120) {
        setContainerWidth(Math.floor(w));
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Render PDF.js page into canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: { cancel?: () => void; promise: Promise<void> } | null = null;

    const renderPage = async () => {
      setRenderBusy(true);
      try {
        const pdfPage = await pdfDoc.getPage(Math.max(1, Math.min(page, pdfDoc.numPages)));
        if (cancelled) return;
        const baseViewport = pdfPage.getViewport({ scale: 1, rotation });
        const targetWidth = Math.max(280, containerWidth - 48);
        const scale = zoom === 'fit' ? Math.min(2.2, targetWidth / baseViewport.width) : zoom;
        const viewport = pdfPage.getViewport({ scale, rotation });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, viewport.width, viewport.height);

        renderTask = pdfPage.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });
        await renderTask.promise;
      } catch {
        // Ignore cancellation
      } finally {
        if (!cancelled) setRenderBusy(false);
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [pdfDoc, page, zoom, rotation, containerWidth]);

  const goToPage = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    setPageInput(String(clamped));
  };

  const activeFallbackHtml = useMemo(() => {
    const text = fallbackPages[Math.max(0, Math.min(page - 1, fallbackPages.length - 1))] || '';
    return renderMarkdownToSanitizedHtml(text).html;
  }, [fallbackPages, page]);

  const numericZoomPct = zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`;
  const matchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return 0;
    const haystack = (fallbackText || resource.summaryNotes || '').toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = haystack.indexOf(q, idx)) !== -1) {
      count += 1;
      idx += q.length;
    }
    return count;
  }, [searchQuery, fallbackText, resource.summaryNotes]);

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      {/* Interactive PDF Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => goToPage(page - 1)}
            aria-label="Previous PDF page"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(pageInput);
              if (Number.isFinite(parsed)) goToPage(parsed);
            }}
            className="flex items-center gap-1"
          >
            <input
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Current page"
              className="h-7 w-11 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
            />
            <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
              / {totalPages}
            </span>
          </form>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => goToPage(page + 1)}
            aria-label="Next PDF page"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          <button
            type="button"
            onClick={() => {
              const cur = zoom === 'fit' ? 1 : zoom;
              setZoom(Math.max(0.5, Number((cur - 0.15).toFixed(2))));
            }}
            aria-label="Zoom out"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom('fit')}
            className={`whitespace-nowrap shrink-0 rounded-md border px-2 py-1 font-mono text-[11px] font-semibold ${
              zoom === 'fit'
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {numericZoomPct}
          </button>
          <button
            type="button"
            onClick={() => {
              const cur = zoom === 'fit' ? 1 : zoom;
              setZoom(Math.min(2.5, Number((cur + 0.15).toFixed(2))));
            }}
            aria-label="Zoom in"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Rotate page 90°"
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <RotateCw className="h-3 w-3" />
            <span>Rotate</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find text..."
              className="h-7 w-36 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-2 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
            />
            {searchQuery.trim() && (
              <span className="ml-1.5 whitespace-nowrap font-mono text-[10px] text-blue-700 dark:text-blue-400">
                {matchCount} match{matchCount === 1 ? '' : 'es'}
              </span>
            )}
          </div>
          {pdfDoc && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Printer className="h-3 w-3" />
              <span>Print</span>
            </button>
          )}
        </div>
      </div>

      {/* PDF Canvas or Structured Document Page Viewport */}
      <div ref={containerRef} className="flex-1 overflow-auto p-4 sm:p-6">
        {pdfDoc ? (
          <div className="flex flex-col items-center">
            <div className="relative overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700 bg-white shadow-sm">
              <canvas ref={canvasRef} className="block" />
              {renderBusy && (
                <div className="absolute inset-0 flex items-center justify-center bg-white/75 text-xs font-semibold text-slate-700">
                  Rendering page {page}...
                </div>
              )}
            </div>
          </div>
        ) : embedFallbackUrl && embedFallbackUrl.includes('drive.google.com') ? (
          <div className="mx-auto flex h-full max-w-4xl flex-col gap-3">
            <iframe
              src={embedFallbackUrl}
              title={resource.title}
              className="min-h-[480px] w-full flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
              sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
              <span>External Google Drive PDF frame</span>
              <a
                href={resource.url || embedFallbackUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                <span>Open Full Window</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        ) : (
          /* Structured PDF Sheet fallback when seeded/notes-backed PDF has no binary blob */
          <div className="flex flex-col items-center">
            <div
              className="w-full max-w-[760px] origin-top rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-7 sm:p-10 shadow-sm transition-transform"
              style={{
                transform: zoom === 'fit' ? undefined : `scale(${Math.min(1.5, Math.max(0.7, zoom))})`,
                rotate: `${rotation}deg`,
              }}
            >
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                    <FileText className="h-3 w-3" /> PDF Document
                  </span>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{resource.className || 'Campus Resource'}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Page {page} of {totalPages}
                </span>
              </div>
              <h1 className="font-display text-lg font-bold leading-snug text-slate-900 dark:text-slate-100">
                {resource.title.replace(/\.pdf$/i, '')}
              </h1>
              <div
                className="prose prose-slate dark:prose-invert mt-4 max-w-none text-sm leading-relaxed text-slate-800 dark:text-slate-200 [overflow-wrap:break-word] [&_h1]:mt-4 [&_h1]:text-base [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-blue-900 dark:[&_h2]:text-blue-300 [&_li]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2.5"
                dangerouslySetInnerHTML={{ __html: activeFallbackHtml }}
              />
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-3 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Published by {resource.ownerName} · {resource.sizeLabel}</span>
                <button
                  type="button"
                  onClick={onDownload}
                  className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <Download className="h-3 w-3" />
                  <span>Download Offline Copy</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
