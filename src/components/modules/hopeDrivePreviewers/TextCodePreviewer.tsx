import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Code2,
  Edit3,
  Eye,
  Hash,
  Save,
  Search,
  WrapText,
  X,
} from 'lucide-react';
import { DriveResource } from '../../../types/academic';

interface TextCodePreviewerProps {
  resource: DriveResource;
  textSrc: string;
  canEdit: boolean;
  initialMode?: 'preview' | 'edit';
  onSaveEdit: (newText: string) => Promise<void>;
  onCopyText: (text: string) => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedLine(line: string, query: string) {
  const q = query.trim();
  if (!q || !line) return line || ' ';
  const parts = line.split(new RegExp(`(${escapeRegExp(q)})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rounded bg-amber-200 px-0.5 text-slate-950 dark:bg-amber-400/85">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export const TextCodePreviewer: React.FC<TextCodePreviewerProps> = ({
  resource,
  textSrc,
  canEdit,
  initialMode = 'preview',
  onSaveEdit,
  onCopyText,
}) => {
  const [mode, setMode] = useState<'preview' | 'edit'>(canEdit && initialMode === 'edit' ? 'edit' : 'preview');
  const [draft, setDraft] = useState(textSrc);
  const [showLineNums, setShowLineNums] = useState(true);
  const [wordWrap, setWordWrap] = useState(true);
  const [fontSizePx, setFontSizePx] = useState<11 | 12 | 14 | 16>(12);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const lines = useMemo(() => (mode === 'edit' ? draft : textSrc).split('\n'), [draft, textSrc, mode]);

  const matchingLineIndices = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [];
    const list: number[] = [];
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes(q)) list.push(i);
    });
    return list;
  }, [findQuery, lines]);

  const matchCount = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return 0;
    const hay = textSrc.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = hay.indexOf(q, idx)) !== -1) {
      count += 1;
      idx += q.length;
    }
    return count;
  }, [findQuery, textSrc]);

  const jumpToMatch = (delta: number) => {
    if (matchingLineIndices.length === 0) return;
    const next = (activeMatchIdx + delta + matchingLineIndices.length) % matchingLineIndices.length;
    setActiveMatchIdx(next);
    const targetLineIdx = matchingLineIndices[next];
    lineRefs.current[targetLineIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveEdit(draft);
      setMode('preview');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            <Code2 className="h-3.5 w-3.5" />
            <span>Text &amp; Code Studio</span>
          </span>
          {canEdit && (
            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded px-2.5 py-0.5 text-[11px] font-semibold ${
                  mode === 'preview' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>Read</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft(textSrc);
                  setMode('edit');
                }}
                className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded px-2.5 py-0.5 text-[11px] font-semibold ${
                  mode === 'edit' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Edit3 className="h-3 w-3" />
                <span>Edit</span>
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowLineNums((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium ${
              showLineNums ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Hash className="h-3 w-3" />
            <span>Lines</span>
          </button>
          <button
            type="button"
            onClick={() => setWordWrap((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium ${
              wordWrap ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <WrapText className="h-3 w-3" />
            <span>Wrap</span>
          </button>
          <select
            aria-label="Code font size"
            value={fontSizePx}
            onChange={(e) => setFontSizePx(Number(e.target.value) as 11 | 12 | 14 | 16)}
            className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value={11}>11px</option>
            <option value={12}>12px</option>
            <option value={14}>14px</option>
            <option value={16}>16px</option>
          </select>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {lines.length} lines · {resource.sizeLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'preview' ? (
            <>
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                <input
                  value={findQuery}
                  onChange={(e) => {
                    setFindQuery(e.target.value);
                    setActiveMatchIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && matchingLineIndices.length > 0) {
                      e.preventDefault();
                      jumpToMatch(e.shiftKey ? -1 : 1);
                    }
                  }}
                  placeholder="Find..."
                  className="h-7 w-36 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-6 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
                />
                {findQuery && (
                  <button
                    type="button"
                    aria-label="Clear code search"
                    onClick={() => setFindQuery('')}
                    className="absolute right-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {findQuery.trim() && (
                <div className="flex items-center gap-1">
                  <span className="whitespace-nowrap font-mono text-[10px] text-blue-700 dark:text-blue-400 tabular-nums">
                    {matchCount}
                  </span>
                  {matchingLineIndices.length > 0 && (
                    <>
                      <button
                        type="button"
                        aria-label="Previous match"
                        onClick={() => jumpToMatch(-1)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ChevronUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Next match"
                        onClick={() => jumpToMatch(1)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => onCopyText(textSrc)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ClipboardCopy className="h-3 w-3" />
                <span>Copy</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-3 w-3" />
              <span>{saving ? 'Saving...' : 'Save to Drive'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4">
        {mode === 'edit' ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            style={{ fontSize: `${fontSizePx}px` }}
            className="h-full min-h-[420px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 font-mono leading-relaxed text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
          />
        ) : (
          <div className="mx-auto max-w-5xl overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <div
              className="overflow-x-auto p-4 font-mono leading-relaxed text-slate-800 dark:text-slate-200"
              style={{ fontSize: `${fontSizePx}px` }}
            >
              {lines.map((line, i) => {
                const isMatch =
                  findQuery.trim() && line.toLowerCase().includes(findQuery.trim().toLowerCase());
                const isActive =
                  isMatch && matchingLineIndices[activeMatchIdx] === i;
                return (
                  <div
                    key={i}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    className={`flex gap-4 px-2 py-0.5 ${
                      isActive
                        ? 'rounded bg-amber-100 ring-1 ring-amber-400 dark:bg-amber-900/50'
                        : isMatch
                        ? 'rounded bg-amber-50/90 dark:bg-amber-900/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {showLineNums && (
                      <span className="w-9 shrink-0 select-none text-right text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {i + 1}
                      </span>
                    )}
                    <span
                      className={
                        wordWrap
                          ? 'min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:break-word]'
                          : 'whitespace-pre'
                      }
                    >
                      {renderHighlightedLine(line, findQuery)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

