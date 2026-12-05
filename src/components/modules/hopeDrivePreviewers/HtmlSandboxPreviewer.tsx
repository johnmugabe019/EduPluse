import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Eye,
  Laptop,
  Shield,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { sanitizeRenderedHtmlRich } from '../../../lib/hopeDriveVault';

interface HtmlSandboxPreviewerProps {
  title: string;
  htmlSrc: string;
}

export const HtmlSandboxPreviewer: React.FC<HtmlSandboxPreviewerProps> = ({
  title,
  htmlSrc,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [viewMode, setViewMode] = useState<'render' | 'source'>('render');
  const [copied, setCopied] = useState(false);

  const safeDocSrc = useMemo(() => {
    const rich = sanitizeRenderedHtmlRich(htmlSrc || '<p>Empty HTML document.</p>');
    const safeInlineBodyStyle = rich.bodyStyle.replace(/"/g, '&quot;');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #ffffff; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  video { max-width: 100%; height: auto; border-radius: 10px; background: #000000; }
  ${rich.headStyles}
</style>
</head>
<body${safeInlineBodyStyle ? ` style="${safeInlineBodyStyle}"` : ''}>${rich.html}</body>
</html>`;
  }, [htmlSrc]);

  const widthClass =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
      ? 'max-w-[768px]'
      : 'w-full';

  const viewportLabel =
    viewport === 'mobile' ? '390px Mobile' : viewport === 'tablet' ? '768px Tablet' : 'Full Width';

  const sourceLines = useMemo(() => (htmlSrc || '<!-- Empty HTML -->').split('\n'), [htmlSrc]);

  const handleCopySource = async () => {
    try {
      await navigator.clipboard.writeText(htmlSrc || '');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard unavailability
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-cyan-50 dark:bg-cyan-950/60 px-2.5 py-1 text-[11px] font-bold text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800">
            <Shield className="h-3.5 w-3.5" />
            <span>Sandboxed HTML Reader</span>
          </span>
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('render')}
              className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded px-2.5 py-0.5 text-[11px] font-semibold ${
                viewMode === 'render' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Eye className="h-3 w-3" />
              <span>Rendered</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('source')}
              className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded px-2.5 py-0.5 text-[11px] font-semibold ${
                viewMode === 'source' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Code2 className="h-3 w-3" />
              <span>HTML Source</span>
            </button>
          </div>
          {viewMode === 'render' && (
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {viewportLabel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'render' && (
            <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
              {(
                [
                  { id: 'desktop', label: 'Desktop', icon: Laptop },
                  { id: 'tablet', label: 'Tablet', icon: Tablet },
                  { id: 'mobile', label: 'Mobile', icon: Smartphone },
                ] as const
              ).map((vp) => {
                const Icon = vp.icon;
                return (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => setViewport(vp.id)}
                    className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded px-2 py-0.5 text-[11px] font-medium ${
                      viewport === vp.id
                        ? 'bg-white dark:bg-slate-900 font-semibold text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{vp.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleCopySource()}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy Source'}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {viewMode === 'render' ? (
          <div className={`mx-auto h-full min-h-[440px] ${widthClass} transition-all`}>
            <iframe
              srcDoc={safeDocSrc}
              title={title}
              sandbox=""
              className="h-full min-h-[440px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white shadow-xs"
            />
          </div>
        ) : (
          <div className="mx-auto max-w-4xl overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-4 text-xs text-slate-100">
            <table className="w-full border-collapse font-mono text-xs leading-relaxed">
              <tbody>
                {sourceLines.map((line, i) => (
                  <tr key={i} className="hover:bg-slate-900/70">
                    <td className="select-none pr-4 text-right text-[11px] text-slate-500 tabular-nums align-top">
                      {i + 1}
                    </td>
                    <td className="whitespace-pre-wrap break-all text-slate-100">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
