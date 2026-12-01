import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardCopy,
  FileText,
  Film,
  ListTree,
  Search,
} from 'lucide-react';
import { DocHeadingItem } from '../../../lib/hopeDriveVault';
import { DriveResource } from '../../../types/academic';

export interface EmbeddedDocVideo {
  name: string;
  src: string;
}

interface WordDocPreviewerProps {
  resource: DriveResource;
  docHtml: string;
  docHeadings: DocHeadingItem[];
  plainText: string;
  backgroundColor?: string;
  bodyStyle?: string;
  embeddedVideos?: EmbeddedDocVideo[];
  onCopyText: (text: string) => void;
}

function isDarkHexColor(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}

export const WordDocPreviewer: React.FC<WordDocPreviewerProps> = ({
  resource,
  docHtml,
  docHeadings,
  plainText,
  backgroundColor,
  bodyStyle,
  embeddedVideos = [],
  onCopyText,
}) => {
  const [fontScale, setFontScale] = useState<'compact' | 'comfort' | 'large'>('comfort');
  const [showOutline, setShowOutline] = useState(true);
  const [findQuery, setFindQuery] = useState('');
  const paperRef = useRef<HTMLDivElement | null>(null);

  const wordStats = useMemo(() => {
    const clean = (plainText || '').trim();
    const words = clean ? clean.split(/\s+/).length : 0;
    const readMins = Math.max(1, Math.ceil(words / 200));
    return { words, readMins };
  }, [plainText]);

  const highlightedCount = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q || !plainText) return 0;
    const text = plainText.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = text.indexOf(q, idx)) !== -1) {
      count += 1;
      idx += q.length;
    }
    return count;
  }, [findQuery, plainText]);

  const proseSizeCls =
    fontScale === 'compact'
      ? 'text-[13px] leading-6'
      : fontScale === 'large'
      ? 'text-[16px] leading-8'
      : 'text-[14.5px] leading-7';

  const scrollToHeading = (headingId: string) => {
    const container = paperRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const hasCustomBg = Boolean(
    backgroundColor &&
      backgroundColor.trim().toUpperCase() !== '#FFFFFF' &&
      backgroundColor.trim().toUpperCase() !== '#FFF'
  );
  const darkCustomBg = isDarkHexColor(backgroundColor);

  const articleInlineStyle: React.CSSProperties | undefined = useMemo(() => {
    if (!hasCustomBg && !bodyStyle) return undefined;
    const styleObj: React.CSSProperties = {};
    if (hasCustomBg && backgroundColor) {
      styleObj.backgroundColor = backgroundColor;
      styleObj.color = darkCustomBg ? '#F8FAFC' : '#0F172A';
    }
    return styleObj;
  }, [hasCustomBg, backgroundColor, bodyStyle, darkCustomBg]);

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      {/* Document Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {docHeadings.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOutline((v) => !v)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                showOutline
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>Outline ({docHeadings.length})</span>
            </button>
          )}
          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            {(['compact', 'comfort', 'large'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontScale(sz)}
                className={`whitespace-nowrap shrink-0 rounded px-2 py-0.5 text-[11px] font-medium capitalize transition ${
                  fontScale === sz
                    ? 'bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {wordStats.words.toLocaleString()} words · ~{wordStats.readMins} min read
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
            <input
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              placeholder="Search document..."
              className="h-7 w-40 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-2 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
            />
            {findQuery.trim() && (
              <span className="ml-1.5 whitespace-nowrap font-mono text-[10px] text-blue-700 dark:text-blue-400">
                {highlightedCount} hit{highlightedCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCopyText(plainText)}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ClipboardCopy className="h-3 w-3" />
            <span>Copy Text</span>
          </button>
        </div>
      </div>

      {/* Outline + Paper Surface */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showOutline && docHeadings.length > 0 && (
          <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/95 p-3 md:block">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <BookOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Document Outline</span>
            </div>
            <nav className="space-y-1">
              {docHeadings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => scrollToHeading(h.id)}
                  style={{ paddingLeft: `${Math.min(3, Math.max(0, h.level - 1)) * 10 + 8}px` }}
                  className="block w-full truncate rounded-md py-1 pr-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300"
                  title={h.text}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          </aside>
        )}

        <div ref={paperRef} className="flex-1 overflow-y-auto p-4 sm:p-8">
          <article
            style={articleInlineStyle}
            className={`mx-auto max-w-[780px] rounded-xl border border-slate-200 dark:border-slate-800 p-7 sm:p-10 shadow-xs ${
              hasCustomBg ? '' : 'bg-white dark:bg-slate-900'
            }`}
          >
            <div
              className={`mb-5 flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${
                darkCustomBg
                  ? 'border-white/20 text-slate-200'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                <FileText className="h-3.5 w-3.5" />
                <span>Word &amp; Document Reader</span>
              </span>
              <span
                className={`text-[11px] ${
                  darkCustomBg ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {resource.className || 'Hope Drive'} · {resource.ownerName}
              </span>
            </div>

            <div
              className={`max-w-none [overflow-wrap:break-word] ${
                darkCustomBg
                  ? 'text-slate-100 [&_h1]:text-white [&_h2]:text-white [&_h3]:text-slate-100'
                  : hasCustomBg
                  ? 'text-slate-900 [&_h1]:text-slate-950 [&_h2]:text-slate-900 [&_h3]:text-slate-900'
                  : 'text-slate-800 dark:text-slate-200 [&_h1]:text-slate-900 dark:[&_h1]:text-slate-100 [&_h2]:text-slate-900 dark:[&_h2]:text-slate-100 dark:[&_h3]:text-slate-100'
              } [&_h1]:mt-5 [&_h1]:font-display [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-bold [&_h3]:mt-4 [&_h3]:text-sm [&_h3]:font-bold [&_p]:my-2.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_img]:my-4 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-xl [&_img]:border [&_img]:border-slate-200/80 [&_img]:shadow-xs [&_video]:my-4 [&_video]:w-full [&_video]:max-h-[420px] [&_video]:rounded-xl [&_video]:bg-black [&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_th]:bg-slate-50 dark:[&_th]:bg-slate-800 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-xs [&_td]:border [&_td]:border-slate-200 dark:[&_td]:border-slate-700 [&_td]:px-3 [&_td]:py-2 [&_td]:text-xs [&_blockquote]:border-l-4 [&_blockquote]:border-blue-500 [&_blockquote]:bg-slate-50/90 dark:[&_blockquote]:bg-slate-800/70 [&_blockquote]:px-4 [&_blockquote]:py-2 [&_code]:rounded [&_code]:bg-slate-100 dark:[&_code]:bg-slate-800 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.9em] ${proseSizeCls}`}
              dangerouslySetInnerHTML={{
                __html:
                  docHtml ||
                  `<p>${(plainText || resource.summaryNotes || resource.title).replace(/\n/g, '<br/>')}</p>`,
              }}
            />

            {embeddedVideos.length > 0 && (
              <div className="mt-6 space-y-4 border-t border-slate-200/70 dark:border-slate-800 pt-5">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                  <Film className="h-3.5 w-3.5" />
                  <span>Embedded Document Videos ({embeddedVideos.length})</span>
                </div>
                <div className="grid gap-4">
                  {embeddedVideos.map((vid, vIdx) => (
                    <div
                      key={`${vid.name}_${vIdx}`}
                      className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 p-2"
                    >
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={vid.src}
                        className="max-h-[380px] w-full rounded-lg bg-black"
                      />
                      <div className="px-2 pt-1.5 text-[11px] font-medium text-slate-300">
                        {vid.name}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
};

