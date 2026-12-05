import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  PanelLeft,
  Printer,
  RotateCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderMarkdownToSanitizedHtml } from '../../../lib/hopeDriveVault';
import { DriveResource } from '../../../types/academic';
import { FlatArtPreviewLoader } from '../../MemphisIllustration';

interface PdfCanvasPreviewerProps {
  resource: DriveResource;
  pdfDoc: PDFDocumentProxy | null;
  fallbackText: string;
  embedFallbackUrl?: string;
  onDownload: () => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightHtmlTextNodes(html: string, query: string): string {
  const q = query.trim();
  if (!q || !html) return html;
  const regex = new RegExp(`(${escapeRegExp(q)})`, 'gi');
  return html
    .split(/(<[^>]+>)/g)
    .map((part) => {
      if (part.startsWith('<')) return part;
      return part.replace(
        regex,
        '<mark class="rounded bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-400/80">$1</mark>'
      );
    })
    .join('');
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
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [containerWidth, setContainerWidth] = useState(760);
  const [pdfPageTexts, setPdfPageTexts] = useState<string[]>([]);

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
    setActiveMatchIdx(0);
    setPdfPageTexts([]);
  }, [resource.id, pdfDoc]);

  // Index PDF text per page in the background so Find jumps straight to matching PDF pages
  useEffect(() => {
    if (!pdfDoc) {
      setPdfPageTexts([]);
      return;
    }
    let cancelled = false;
    const maxIndexed = Math.min(pdfDoc.numPages, 60);
    const extractAll = async () => {
      const collected: string[] = [];
      for (let p = 1; p <= maxIndexed; p += 1) {
        if (cancelled) return;
        try {
          const pdfPage = await pdfDoc.getPage(p);
          const content = await pdfPage.getTextContent();
          const line = content.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ');
          collected.push(line);
        } catch {
          collected.push('');
        }
      }
      if (!cancelled) {
        setPdfPageTexts(collected);
      }
    };
    void extractAll();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc]);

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
        const targetWidth = Math.max(280, containerWidth - (showThumbnails ? 200 : 48));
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
  }, [pdfDoc, page, zoom, rotation, containerWidth, showThumbnails]);

  const goToPage = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    setPageInput(String(clamped));
  };

  const pageTextSource = useMemo(
    () => (pdfDoc && pdfPageTexts.length > 0 ? pdfPageTexts : fallbackPages),
    [pdfDoc, pdfPageTexts, fallbackPages]
  );

  const matchingPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const pages: number[] = [];
    pageTextSource.forEach((txt, idx) => {
      if (txt.toLowerCase().includes(q)) {
        pages.push(idx + 1);
      }
    });
    return pages;
  }, [searchQuery, pageTextSource]);

  const matchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return 0;
    const haystack = pageTextSource.join('\n').toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = haystack.indexOf(q, idx)) !== -1) {
      count += 1;
      idx += q.length;
    }
    return count;
  }, [searchQuery, pageTextSource]);

  const stepSearchMatch = (delta: number) => {
    if (matchingPages.length === 0) return;
    const nextIdx = (activeMatchIdx + delta + matchingPages.length) % matchingPages.length;
    setActiveMatchIdx(nextIdx);
    goToPage(matchingPages[nextIdx]);
  };

  const activeFallbackHtml = useMemo(() => {
    const text = fallbackPages[Math.max(0, Math.min(page - 1, fallbackPages.length - 1))] || '';
    const html = renderMarkdownToSanitizedHtml(text).html;
    return highlightHtmlTextNodes(html, searchQuery);
  }, [fallbackPages, page, searchQuery]);

  const zoomSelectValue = zoom === 'fit' ? 'fit' : String(Math.round(zoom * 100));

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      {/* Interactive PDF Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {totalPages > 1 && (
            <button
              type="button"
              onClick={() => setShowThumbnails((v) => !v)}
              title="Toggle page strip"
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition ${
                showThumbnails
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <PanelLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Pages</span>
            </button>
          )}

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
              className="h-7 w-11 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 tabular-nums"
            />
            <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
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
          <select
            aria-label="PDF zoom preset"
            value={zoomSelectValue}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'fit') {
                setZoom('fit');
              } else {
                setZoom(Number(val) / 100);
              }
            }}
            className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-blue-600"
          >
            <option value="fit">Fit</option>
            <option value="75">75%</option>
            <option value="100">100%</option>
            <option value="125">125%</option>
            <option value="150">150%</option>
            <option value="200">200%</option>
            {!['fit', '75', '100', '125', '150', '200'].includes(zoomSelectValue) && (
              <option value={zoomSelectValue}>{zoomSelectValue}%</option>
            )}
          </select>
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

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matchingPages.length > 0) {
                  e.preventDefault();
                  stepSearchMatch(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder="Find text in PDF..."
              className="h-7 w-36 sm:w-44 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-6 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {searchQuery.trim() && (
            <div className="flex items-center gap-1">
              <span className="whitespace-nowrap font-mono text-[10px] text-blue-700 dark:text-blue-400 tabular-nums">
                {matchCount} hit{matchCount === 1 ? '' : 's'}
                {matchingPages.length > 0 ? ` (${matchingPages.length}p)` : ''}
              </span>
              {matchingPages.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous matching page"
                    onClick={() => stepSearchMatch(-1)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next matching page"
                    onClick={() => stepSearchMatch(1)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          )}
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

      {/* Collapsible Thumbnail Strip + PDF Canvas / Page Viewport */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showThumbnails && totalPages > 1 && (
          <aside className="hidden w-36 shrink-0 overflow-y-auto border-r border-slate-200 bg-white/90 p-2.5 sm:block dark:border-slate-800 dark:bg-slate-900/95">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Page Navigator
            </div>
            <div className="space-y-1.5">
              {Array.from({ length: totalPages }).map((_, idx) => {
                const pNum = idx + 1;
                const isActive = pNum === page;
                const isMatch = matchingPages.includes(pNum);
                const snippet = (pageTextSource[idx] || '').trim().slice(0, 42);
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => goToPage(pNum)}
                    className={`w-full rounded-lg border p-2 text-left transition ${
                      isActive
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/60'
                        : isMatch
                        ? 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] font-bold text-slate-700 dark:text-slate-200">
                      <span>Page {pNum}</span>
                      {isMatch && <span className="text-amber-600 dark:text-amber-400">Match</span>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                      {snippet || `PDF Sheet ${pNum}`}
                    </p>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        <div ref={containerRef} className="flex-1 overflow-auto p-4 sm:p-6">
          {pdfDoc ? (
            <div className="flex flex-col items-center">
              <div className="relative overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700 bg-white shadow-sm">
                <canvas ref={canvasRef} className="block" />
                {renderBusy && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/85 p-4 backdrop-blur-xs dark:bg-slate-950/85">
                    <FlatArtPreviewLoader
                      compact
                      title={`Rendering PDF Page ${page}...`}
                      subtitle="Sharpening vector typography and diagrams."
                    />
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
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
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
    </div>
  );
};

