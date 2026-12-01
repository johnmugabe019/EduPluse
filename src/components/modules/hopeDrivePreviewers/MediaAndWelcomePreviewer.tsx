import React, { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Film,
  FolderArchive,
  Presentation,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ParsedPptxSlide, ParsedZipEntry } from '../../../lib/hopeDriveVault';
import { DriveResource } from '../../../types/academic';
import { MemphisIllustration } from '../../MemphisIllustration';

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

interface SlideDeckPreviewerProps {
  slides: ParsedPptxSlide[];
  activeSlideIdx: number;
  onSelectSlide: (idx: number) => void;
}

export const SlideDeckPreviewer: React.FC<SlideDeckPreviewerProps> = ({
  slides,
  activeSlideIdx,
  onSelectSlide,
}) => {
  const safeIdx = Math.min(activeSlideIdx, Math.max(0, slides.length - 1));
  const slide = slides[safeIdx];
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

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-amber-50 dark:bg-amber-950/60 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            <Presentation className="h-3.5 w-3.5" />
            <span>Slide Deck</span>
          </span>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Slide {safeIdx + 1} of {slides.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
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

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-4xl space-y-4">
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
                  className={`${hasMedia ? 'md:col-span-7' : ''} space-y-2 text-sm list-disc pl-5 ${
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
                    slide.bullets.length > 0 ? 'md:col-span-5' : 'md:col-span-12'
                  } grid gap-3`}
                >
                  {slide.mediaItems!.map((item, mIdx) =>
                    item.type === 'video' ? (
                      <div key={`${item.name}_${mIdx}`} className="overflow-hidden rounded-xl border border-white/20 bg-black shadow-sm">
                        <video
                          controls
                          playsInline
                          preload="metadata"
                          src={item.src}
                          className="max-h-56 w-full bg-black"
                        />
                      </div>
                    ) : (
                      <img
                        key={`${item.name}_${mIdx}`}
                        src={item.src}
                        alt={item.name}
                        className="max-h-60 w-full rounded-xl border border-slate-200/60 bg-white/90 object-contain p-1 shadow-xs"
                      />
                    )
                  )}
                </div>
              )}
            </div>
          </div>

          {slides.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
              {slides.map((s, idx) => (
                <button
                  key={s.slideNumber}
                  type="button"
                  onClick={() => onSelectSlide(idx)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                    idx === safeIdx
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {idx + 1}. {s.title.slice(0, 18)}
                </button>
              ))}
            </div>
          )}

          {slide.notes && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-bold text-slate-800 dark:text-slate-100">Speaker Notes: </span>
              {slide.notes}
            </div>
          )}
        </div>
      </div>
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
}) => (
  <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
      <span className="font-semibold text-slate-700 dark:text-slate-200">Image Inspector</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onZoomChange(Math.max(0.25, (zoom === 'fit' ? 1 : zoom) - 0.2))}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomChange('fit')}
          className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200"
        >
          {zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(Math.min(3, (zoom === 'fit' ? 1 : zoom) + 0.2))}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onRotateChange((rotation - 90 + 360) % 360)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onRotateChange((rotation + 90) % 360)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RotateCw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
    <div className="flex flex-1 items-center justify-center overflow-auto p-6">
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
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-400">Speed:</span>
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
            onClick={onDownload}
            className="ml-2 inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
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
      <MemphisIllustration
        scene="drive_welcome"
        className="mx-auto mb-4 h-40 w-56 rounded-xl bg-white p-2 dark:bg-slate-800/80"
        imgClassName="h-full w-full object-contain rounded-lg"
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

