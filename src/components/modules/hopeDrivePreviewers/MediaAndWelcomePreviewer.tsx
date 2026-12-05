import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Film,
  FolderArchive,
  Grid,
  ImagePlus,
  Link2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Plus,
  Presentation,
  RotateCcw,
  RotateCw,
  Search,
  StickyNote,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  isSafeSlideMediaUrl,
  ParsedPptxMediaItem,
  ParsedPptxSlide,
  ParsedZipEntry,
} from '../../../lib/hopeDriveVault';
import { DriveResource } from '../../../types/academic';
import { HopeDriveSmartFigure } from '../../MemphisIllustration';

function isSlideDarkBackground(hex?: string, hasBgImage?: boolean): boolean {
  if (hasBgImage) return true;
  if (!hex) return false;
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

async function compressSlideImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(32, Math.round((img.width || maxDim) * scale));
    canvas.height = Math.max(32, Math.round((img.height || maxDim) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image canvas unavailable.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let dataUrl = canvas.toDataURL('image/webp', 0.8);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 155_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.76);
    }
    if (dataUrl.length > 155_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.55);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface SlideDeckPreviewerProps {
  slides: ParsedPptxSlide[];
  activeSlideIdx: number;
  onSelectSlide: (idx: number) => void;
  canEditSlides?: boolean;
  savingSlideMedia?: boolean;
  onInsertSlideImage?: (slideIdx: number, media: ParsedPptxMediaItem) => Promise<void> | void;
  onRemoveSlideImage?: (slideIdx: number, mediaIdx: number) => Promise<void> | void;
  onAddSlide?: () => Promise<void> | void;
}

export const SlideDeckPreviewer: React.FC<SlideDeckPreviewerProps> = ({
  slides,
  activeSlideIdx,
  onSelectSlide,
  canEditSlides = false,
  savingSlideMedia = false,
  onInsertSlideImage,
  onRemoveSlideImage,
  onAddSlide,
}) => {
  const [slideFilter, setSlideFilter] = useState('');
  const [showNotes, setShowNotes] = useState(true);
  const [theaterMode, setTheaterMode] = useState(false);
  const [urlPopoverOpen, setUrlPopoverOpen] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageCaptionInput, setImageCaptionInput] = useState('');
  const [imageErrorMsg, setImageErrorMsg] = useState('');
  const [zoomedImage, setZoomedImage] = useState<ParsedPptxMediaItem | null>(null);
  const [failedMediaKeys, setFailedMediaKeys] = useState<Record<string, boolean>>({});
  const slideImageInputRef = useRef<HTMLInputElement>(null);

  const safeIdx = Math.min(activeSlideIdx, Math.max(0, slides.length - 1));
  const slide = slides[safeIdx];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape' && zoomedImage) {
        setZoomedImage(null);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        onSelectSlide(Math.min(slides.length - 1, safeIdx + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSelectSlide(Math.max(0, safeIdx - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelectSlide, safeIdx, slides.length, zoomedImage]);

  const filteredSlides = useMemo(() => {
    const term = slideFilter.trim().toLowerCase();
    return slides
      .map((s, originalIdx) => ({ slide: s, originalIdx }))
      .filter(
        ({ slide: s }) =>
          !term ||
          s.title.toLowerCase().includes(term) ||
          s.bullets.some((b) => b.toLowerCase().includes(term)) ||
          (s.notes || '').toLowerCase().includes(term)
      );
  }, [slides, slideFilter]);

  if (!slide) return null;

  const hasCustomSlideBg = Boolean(
    slide.backgroundImageUrl || slide.backgroundGradient || slide.backgroundColor
  );
  const darkStage = isSlideDarkBackground(
    slide.backgroundColor,
    Boolean(slide.backgroundImageUrl || slide.backgroundGradient)
  );
  const stageStyle: React.CSSProperties = {};
  if (slide.backgroundImageUrl) {
    stageStyle.backgroundImage = `linear-gradient(rgba(15,23,42,0.52), rgba(15,23,42,0.62)), url("${slide.backgroundImageUrl}")`;
    stageStyle.backgroundSize = 'cover';
    stageStyle.backgroundPosition = 'center';
  } else if (slide.backgroundGradient) {
    stageStyle.backgroundImage = slide.backgroundGradient;
  } else if (slide.backgroundColor) {
    stageStyle.backgroundColor = slide.backgroundColor;
  }

  const hasMedia = Boolean(slide.mediaItems && slide.mediaItems.length > 0);

  const handlePickedImageFile = async (file: File) => {
    if (!onInsertSlideImage) return;
    setImageErrorMsg('');
    try {
      const compressedDataUrl = await compressSlideImageFile(file);
      await onInsertSlideImage(safeIdx, {
        type: 'image',
        src: compressedDataUrl,
        name: file.name || `Slide ${safeIdx + 1} Image`,
      });
    } catch (err) {
      setImageErrorMsg(err instanceof Error ? err.message : 'Unable to add image to slide.');
    }
  };

  const handleSubmitImageUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onInsertSlideImage) return;
    const cleanUrl = imageUrlInput.trim();
    if (!isSafeSlideMediaUrl(cleanUrl)) {
      setImageErrorMsg('Enter a valid https:// image URL.');
      return;
    }
    setImageErrorMsg('');
    await onInsertSlideImage(safeIdx, {
      type: 'image',
      src: cleanUrl,
      name: imageCaptionInput.trim() || `Slide ${safeIdx + 1} Image`,
    });
    setImageUrlInput('');
    setImageCaptionInput('');
    setUrlPopoverOpen(false);
  };

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      <input
        ref={slideImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePickedImageFile(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-amber-50 dark:bg-amber-950/60 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            <Presentation className="h-3.5 w-3.5" />
            <span>Slide Deck</span>
          </span>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Slide {safeIdx + 1} of {slides.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canEditSlides && onInsertSlideImage && (
            <>
              <button
                type="button"
                disabled={savingSlideMedia}
                onClick={() => slideImageInputRef.current?.click()}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-blue-600 bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{savingSlideMedia ? 'Saving...' : 'Insert Slide Image'}</span>
              </button>
              <button
                type="button"
                disabled={savingSlideMedia}
                onClick={() => setUrlPopoverOpen((v) => !v)}
                title="Insert image by HTTPS URL"
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Link2 className="h-3 w-3" />
                <span>Image URL</span>
              </button>
            </>
          )}
          {canEditSlides && onAddSlide && (
            <button
              type="button"
              disabled={savingSlideMedia}
              onClick={() => void onAddSlide()}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              <span>Add Slide</span>
            </button>
          )}
          {slides.length > 1 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                value={slideFilter}
                onChange={(e) => setSlideFilter(e.target.value)}
                placeholder="Filter slides..."
                className="w-32 sm:w-40 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-1 pl-6 pr-2 text-[11px] text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
              />
            </div>
          )}
          {slide.notes && (
            <button
              type="button"
              onClick={() => setShowNotes((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                showNotes
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <StickyNote className="h-3 w-3" />
              <span>Notes</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setTheaterMode((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              theaterMode
                ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            {theaterMode ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            <span>{theaterMode ? 'Filmstrip' : 'Theater'}</span>
          </button>
          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() => onSelectSlide(Math.max(0, safeIdx - 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safeIdx >= slides.length - 1}
            onClick={() => onSelectSlide(Math.min(slides.length - 1, safeIdx + 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {urlPopoverOpen && canEditSlides && onInsertSlideImage && (
        <form
          onSubmit={(e) => void handleSubmitImageUrl(e)}
          className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-blue-50/70 px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="url"
            required
            value={imageUrlInput}
            onChange={(e) => setImageUrlInput(e.target.value)}
            placeholder="Paste https:// image URL for Slide..."
            className="min-w-[220px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <input
            value={imageCaptionInput}
            onChange={(e) => setImageCaptionInput(e.target.value)}
            placeholder="Caption (optional)"
            className="w-40 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={savingSlideMedia}
            className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Attach to Slide #{safeIdx + 1}
          </button>
          <button
            type="button"
            onClick={() => setUrlPopoverOpen(false)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            Cancel
          </button>
        </form>
      )}

      {imageErrorMsg && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300">
          {imageErrorMsg}
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Scrollable Left Slide Filmstrip */}
        {!theaterMode && slides.length > 1 && (
          <aside className="hidden w-48 shrink-0 overflow-y-auto border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-2 md:block">
            <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Slides ({filteredSlides.length})
            </div>
            {filteredSlides.map(({ slide: s, originalIdx }) => {
              const firstImg = s.mediaItems?.find((m) => m.type === 'image');
              const mediaCount = s.mediaItems?.length || 0;
              return (
                <button
                  key={s.slideNumber}
                  type="button"
                  onClick={() => onSelectSlide(originalIdx)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    originalIdx === safeIdx
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/60 shadow-xs'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                    <span>#{s.slideNumber}</span>
                    {mediaCount > 0 ? (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[9px] text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        {mediaCount} media
                      </span>
                    ) : originalIdx === safeIdx ? (
                      <span className="text-blue-600 dark:text-blue-400">Active</span>
                    ) : null}
                  </div>
                  {firstImg && (
                    <div className="mt-1.5 h-16 w-full overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                      <img
                        src={firstImg.src}
                        alt={firstImg.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <div className="mt-1 line-clamp-2 text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                    {s.title}
                  </div>
                  {s.bullets[0] && (
                    <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-500 dark:text-slate-400">
                      {s.bullets[0]}
                    </p>
                  )}
                </button>
              );
            })}
          </aside>
        )}

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className={`mx-auto space-y-4 ${theaterMode ? 'max-w-5xl' : 'max-w-4xl'}`}>
            <div
              style={stageStyle}
              className={`min-h-[340px] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-9 shadow-sm flex flex-col justify-center overflow-hidden ${
                hasCustomSlideBg ? '' : 'bg-white dark:bg-slate-900'
              }`}
            >
              <span
                className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${
                  darkStage ? 'text-sky-200' : 'text-blue-600 dark:text-blue-400'
                }`}
              >
                Slide {slide.slideNumber}
              </span>
              <h2
                className={`mt-2 font-display text-xl sm:text-2xl font-bold leading-tight ${
                  darkStage
                    ? 'text-white'
                    : hasCustomSlideBg
                    ? 'text-slate-950'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {slide.title}
              </h2>

              <div className={`mt-4 grid gap-5 ${hasMedia ? 'md:grid-cols-12 items-start' : ''}`}>
                {slide.bullets.length > 0 && (
                  <ul
                    className={`${hasMedia ? 'md:col-span-6 lg:col-span-7' : ''} space-y-2 text-sm list-disc pl-5 ${
                      darkStage
                        ? 'text-slate-100'
                        : hasCustomSlideBg
                        ? 'text-slate-800'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {slide.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}

                {hasMedia && (
                  <div
                    className={`${
                      slide.bullets.length > 0 ? 'md:col-span-6 lg:col-span-5' : 'md:col-span-12'
                    } grid gap-3 ${slide.bullets.length === 0 && slide.mediaItems!.length > 1 ? 'sm:grid-cols-2' : ''}`}
                  >
                    {slide.mediaItems!.map((item, mIdx) => {
                      const failKey = `${safeIdx}_${mIdx}_${item.src.slice(0, 32)}`;
                      if (item.type === 'video') {
                        return (
                          <div
                            key={`${item.name}_${mIdx}`}
                            className="group relative overflow-hidden rounded-xl border border-white/20 bg-black shadow-sm"
                          >
                            <video
                              controls
                              playsInline
                              preload="metadata"
                              src={item.src}
                              className="max-h-60 w-full bg-black"
                            />
                            {canEditSlides && onRemoveSlideImage && (
                              <button
                                type="button"
                                onClick={() => void onRemoveSlideImage(safeIdx, mIdx)}
                                title="Remove media from slide"
                                className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-950/75 text-white opacity-0 transition hover:bg-rose-600 group-hover:opacity-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      }
                      return (
                        <div
                          key={`${item.name}_${mIdx}`}
                          className="group relative overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 p-1.5 shadow-xs dark:border-slate-700 dark:bg-slate-900/95"
                        >
                          {failedMediaKeys[failKey] ? (
                            <div className="flex h-36 flex-col items-center justify-center rounded-lg bg-slate-50 px-3 text-center text-[11px] text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {item.name}
                              </span>
                              <span className="mt-1">External image blocked or expired</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setZoomedImage(item)}
                              className="block w-full cursor-zoom-in overflow-hidden rounded-lg"
                              title="Click to inspect full image"
                            >
                              <img
                                src={item.src}
                                alt={item.name}
                                onError={() =>
                                  setFailedMediaKeys((prev) => ({ ...prev, [failKey]: true }))
                                }
                                className="max-h-64 w-full rounded-lg object-contain"
                              />
                            </button>
                          )}
                          <div className="mt-1 flex items-center justify-between gap-2 px-1 text-[10px] text-slate-500 dark:text-slate-400">
                            <span className="truncate">{item.name}</span>
                            {canEditSlides && onRemoveSlideImage && (
                              <button
                                type="button"
                                onClick={() => void onRemoveSlideImage(safeIdx, mIdx)}
                                className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {slides.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 md:hidden">
                {filteredSlides.map(({ slide: s, originalIdx }) => (
                  <button
                    key={s.slideNumber}
                    type="button"
                    onClick={() => onSelectSlide(originalIdx)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                      originalIdx === safeIdx
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {originalIdx + 1}. {s.title.slice(0, 18)}
                  </button>
                ))}
              </div>
            )}

            {slide.notes && showNotes && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-bold text-slate-800 dark:text-slate-100">Speaker Notes: </span>
                {slide.notes}
              </div>
            )}
          </div>
        </div>
      </div>

      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3 px-1 text-xs text-slate-200">
              <span className="truncate font-semibold">{zoomedImage.name}</span>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomedImage.src}
              alt={zoomedImage.name}
              className="max-h-[78vh] w-auto max-w-full rounded-xl bg-white object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface ArchivePreviewerProps {
  entries: ParsedZipEntry[];
  onExtractEntry: (path: string) => void;
}

export const ArchivePreviewer: React.FC<ArchivePreviewerProps> = ({
  entries,
  onExtractEntry,
}) => (
  <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 overflow-y-auto">
    <div className="mx-auto w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <FolderArchive className="h-4 w-4 text-slate-600 dark:text-slate-300" />
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Archive Contents ({entries.filter((e) => !e.dir).length} files)
          </h3>
        </div>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {entries.map((entry) => (
          <div key={entry.path} className="flex items-center justify-between gap-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <Archive className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate font-mono text-slate-800 dark:text-slate-200">{entry.path}</span>
            </div>
            {!entry.dir && (
              <button
                type="button"
                onClick={() => onExtractEntry(entry.path)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60"
              >
                <Download className="h-3 w-3" />
                <span>Extract</span>
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  </div>
);

interface ImagePreviewerProps {
  title: string;
  imageUrl: string;
  zoom: 'fit' | number;
  rotation: number;
  onZoomChange: (z: 'fit' | number) => void;
  onRotateChange: (deg: number) => void;
}

export const ImagePreviewer: React.FC<ImagePreviewerProps> = ({
  title,
  imageUrl,
  zoom,
  rotation,
  onZoomChange,
  onRotateChange,
}) => {
  const [checkeredBg, setCheckeredBg] = useState(false);

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-200">Image Inspector</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { label: 'Fit', val: 'fit' as const },
              { label: '50%', val: 0.5 },
              { label: '100%', val: 1 },
              { label: '150%', val: 1.5 },
              { label: '200%', val: 2 },
            ]
          ).map((preset) => {
            const active = zoom === preset.val;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onZoomChange(preset.val)}
                className={`whitespace-nowrap rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition ${
                  active
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(0.25, (zoom === 'fit' ? 1 : zoom) - 0.2))}
            aria-label="Zoom out image"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(3, (zoom === 'fit' ? 1 : zoom) + 0.2))}
            aria-label="Zoom in image"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRotateChange((rotation - 90 + 360) % 360)}
            aria-label="Rotate counterclockwise"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRotateChange((rotation + 90) % 360)}
            aria-label="Rotate clockwise"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCheckeredBg((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              checkeredBg
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Grid className="h-3 w-3" />
            <span>{checkeredBg ? 'Checkered' : 'Clean'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onZoomChange('fit');
              onRotateChange(0);
            }}
            className="whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Reset View
          </button>
        </div>
      </div>
      <div
        className={`flex flex-1 items-center justify-center overflow-auto p-6 ${
          checkeredBg
            ? 'bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:16px_16px] dark:bg-[radial-gradient(#334155_1px,transparent_1px)]'
            : ''
        }`}
      >
        <img
          src={imageUrl}
          alt={title}
          style={{
            transform: `rotate(${rotation}deg) scale(${zoom === 'fit' ? 1 : zoom})`,
          }}
          className="max-h-full max-w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white object-contain shadow-sm transition-transform"
        />
      </div>
    </div>
  );
};

interface VideoPreviewerProps {
  title: string;
  videoUrl: string;
  sizeLabel?: string;
  onDownload: () => void;
}

export const VideoPreviewer: React.FC<VideoPreviewerProps> = ({
  title,
  videoUrl,
  sizeLabel,
  onDownload,
}) => {
  const [rate, setRate] = useState(1);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);

  const handleRateChange = (nextRate: number) => {
    setRate(nextRate);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextRate;
    }
  };

  const handleSeekOffset = (deltaSeconds: number) => {
    const el = videoRef.current;
    if (!el) return;
    const duration = Number.isFinite(el.duration) ? el.duration : el.currentTime + 60;
    el.currentTime = Math.max(0, Math.min(duration, el.currentTime + deltaSeconds));
  };

  const handleTogglePiP = async () => {
    const el = videoRef.current;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
      }
    } catch {
      // Picture-in-Picture blocked or unsupported by frame
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-purple-950/70 px-2.5 py-1 text-[11px] font-bold text-purple-300 border border-purple-800">
            <Film className="h-3.5 w-3.5" />
            <span>Hope Drive Video Player</span>
          </span>
          {sizeLabel && (
            <span className="font-mono text-[11px] text-slate-400">{sizeLabel}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSeekOffset(-10)}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            -10s
          </button>
          <button
            type="button"
            onClick={() => handleSeekOffset(10)}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            +10s
          </button>
          <span className="ml-1 text-[11px] text-slate-400">Speed:</span>
          {[0.75, 1, 1.25, 1.5, 2].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => handleRateChange(r)}
              className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                rate === r
                  ? 'bg-purple-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {r}x
            </button>
          ))}
          <button
            type="button"
            onClick={() => void handleTogglePiP()}
            title="Toggle Picture-in-Picture"
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            <PictureInPicture2 className="h-3 w-3" />
            <span>PiP</span>
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-3 w-3" />
            <span>Download</span>
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-auto p-4 sm:p-6">
        <div className="w-full max-w-4xl">
          <video
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            src={videoUrl}
            aria-label={title}
            className="max-h-[72vh] w-full rounded-2xl border border-slate-800 bg-black shadow-2xl"
          />
          <div className="mt-2.5 text-center text-xs font-medium text-slate-300">{title}</div>
        </div>
      </div>
    </div>
  );
};

interface OriginalAppEmbedPreviewerProps {
  title: string;
  embedUrl: string;
  externalUrl?: string;
}

export const OriginalAppEmbedPreviewer: React.FC<OriginalAppEmbedPreviewerProps> = ({
  title,
  embedUrl,
  externalUrl,
}) => (
  <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950 p-3 sm:p-4">
    <iframe
      src={embedUrl}
      title={title}
      className="min-h-[480px] w-full flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white shadow-xs"
      sandbox="allow-same-origin allow-scripts allow-popups allow-forms allow-presentation"
      allowFullScreen
    />
    {externalUrl && !externalUrl.startsWith('data:') && (
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
        <span>Original app interactive frame</span>
        <a
          href={externalUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-blue-600 dark:text-blue-400 hover:underline"
        >
          <span>Open Original Tab</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    )}
  </div>
);

interface WelcomePreviewerProps {
  resource: DriveResource;
  workspaceBusy: boolean;
  googleKind: 'doc' | 'slide' | 'sheet' | 'form' | 'drive' | null;
  onLoadGoogleWorkspace: () => void;
  onDownload: () => void;
}

export const WelcomePreviewer: React.FC<WelcomePreviewerProps> = ({
  resource,
  workspaceBusy,
  googleKind,
  onLoadGoogleWorkspace,
  onDownload,
}) => (
  <div className="flex h-full items-center justify-center overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6">
    <div className="max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 text-center shadow-xs">
      <HopeDriveSmartFigure
        mode="welcome"
        studioKind={resource.fileType === 'SLIDE' ? 'slide' : resource.fileType === 'CSV' ? 'workbook' : undefined}
        className="mx-auto mb-4 h-44 w-68"
      />
      <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
        {resource.title}
      </h3>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {resource.summaryNotes ||
          'Ready to preview or load directly inside Hope Drive. Connect Google Workspace or download an offline copy below.'}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {googleKind && (
          <button
            type="button"
            disabled={workspaceBusy}
            onClick={onLoadGoogleWorkspace}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <span>{workspaceBusy ? 'Connecting Google...' : 'Load Live Google File'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onDownload}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download Copy</span>
        </button>
        {resource.url && !resource.url.startsWith('data:') && (
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <span>Open Link</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    </div>
  </div>
);

