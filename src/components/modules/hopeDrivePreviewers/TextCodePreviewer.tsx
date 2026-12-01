import React, { useMemo, useState } from 'react';
import {
  ClipboardCopy,
  Code2,
  Edit3,
  Eye,
  Hash,
  Save,
  Search,
  WrapText,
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
  const [findQuery, setFindQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const lines = useMemo(() => (mode === 'edit' ? draft : textSrc).split('\n'), [draft, textSrc, mode]);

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
        <div className="flex flex-wrap items-center gap-2">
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
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {lines.length} lines · {resource.sizeLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'preview' ? (
            <>
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                <input
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  placeholder="Find..."
                  className="h-7 w-36 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-2 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
                />
                {findQuery.trim() && (
                  <span className="ml-1.5 whitespace-nowrap font-mono text-[10px] text-blue-700 dark:text-blue-400">
                    {matchCount}
                  </span>
                )}
              </div>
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
            className="h-full min-h-[420px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 font-mono text-xs leading-6 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
          />
        ) : (
          <div className="mx-auto max-w-5xl overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <div className="overflow-x-auto p-4 font-mono text-xs leading-6 text-slate-800 dark:text-slate-200">
              {lines.map((line, i) => {
                const isMatch =
                  findQuery.trim() && line.toLowerCase().includes(findQuery.trim().toLowerCase());
                return (
                  <div
                    key={i}
                    className={`flex gap-4 px-2 py-0.5 ${isMatch ? 'rounded bg-amber-100/80 dark:bg-amber-900/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}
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
                      {line || ' '}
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
