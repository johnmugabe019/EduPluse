import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  FileSpreadsheet,
  Search,
} from 'lucide-react';
import { ParsedWorkbookSheet } from '../../../lib/hopeDriveVault';
import { DriveResource } from '../../../types/academic';

interface SpreadsheetPreviewerProps {
  resource: DriveResource;
  sheets: ParsedWorkbookSheet[];
}

export const SpreadsheetPreviewer: React.FC<SpreadsheetPreviewerProps> = ({
  resource,
  sheets,
}) => {
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [search, setSearch] = useState('');
  const [sortState, setSortState] = useState<{ colIdx: number; dir: 'asc' | 'desc' } | null>(null);

  const safeSheetIdx = Math.min(activeSheetIdx, Math.max(0, sheets.length - 1));
  const currentSheet = sheets[safeSheetIdx] || { sheetName: 'Sheet1', headers: [], rows: [] };

  const processedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = currentSheet.rows;
    if (q) {
      list = list.filter((row) => row.some((cell) => cell.toLowerCase().includes(q)));
    }
    if (sortState) {
      const { colIdx, dir } = sortState;
      list = [...list].sort((a, b) => {
        const va = a[colIdx] ?? '';
        const vb = b[colIdx] ?? '';
        const na = Number(va.replace(/[%,$+\s]/g, ''));
        const nb = Number(vb.replace(/[%,$+\s]/g, ''));
        if (va !== '' && vb !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
          return dir === 'asc' ? na - nb : nb - na;
        }
        return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      });
    }
    return list;
  }, [currentSheet.rows, search, sortState]);

  const handleToggleSort = (colIdx: number) => {
    setSortState((prev) => {
      if (!prev || prev.colIdx !== colIdx) return { colIdx, dir: 'asc' };
      if (prev.dir === 'asc') return { colIdx, dir: 'desc' };
      return null;
    });
  };

  const handleExportCsv = () => {
    const escapeCell = (v: string) =>
      /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    const csvLines = [
      currentSheet.headers.map(escapeCell).join(','),
      ...processedRows.map((r) => r.map(escapeCell).join(',')),
    ].join('\n');
    const blob = new Blob([csvLines], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resource.title.replace(/\.[^.]+$/, '')}-${currentSheet.sheetName}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950">
      {/* Spreadsheet Toolbar & Sheet Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Workbook</span>
          </span>
          {sheets.map((s, idx) => (
            <button
              key={s.sheetName + idx}
              type="button"
              onClick={() => {
                setActiveSheetIdx(idx);
                setSortState(null);
              }}
              className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                safeSheetIdx === idx
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {s.sheetName}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rows..."
              className="h-7 w-40 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-2 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
            />
          </div>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {processedRows.length} rows × {currentSheet.headers.length} cols
          </span>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3 w-3" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Data Grid */}
      <div className="flex-1 overflow-auto p-4">
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/90">
              <tr>
                <th className="w-10 border-b border-r border-slate-200 dark:border-slate-700 px-2.5 py-2 text-center font-mono text-[10px] font-semibold text-slate-400">
                  #
                </th>
                {currentSheet.headers.map((header, idx) => {
                  const isSorted = sortState?.colIdx === idx;
                  return (
                    <th
                      key={`${header}-${idx}`}
                      className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 font-semibold text-slate-800 dark:text-slate-100 last:border-r-0"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort(idx)}
                        className="flex w-full items-center justify-between gap-2 text-left hover:text-blue-700 dark:hover:text-blue-300"
                      >
                        <span className="whitespace-nowrap">{header}</span>
                        <ArrowUpDown
                          className={`h-3 w-3 shrink-0 ${
                            isSorted ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                          }`}
                        />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {processedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(1, currentSheet.headers.length + 1)}
                    className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No matching rows found in "{currentSheet.sheetName}".
                  </td>
                </tr>
              ) : (
                processedRows.map((row, rIdx) => (
                  <tr key={rIdx} className="border-b border-slate-100 dark:border-slate-800 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 last:border-b-0">
                    <td className="border-r border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 px-2.5 py-2 text-center font-mono text-[10px] text-slate-400 tabular-nums">
                      {rIdx + 1}
                    </td>
                    {currentSheet.headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className="max-w-[280px] border-r border-slate-100 dark:border-slate-800 px-3 py-2 text-slate-700 dark:text-slate-200 last:border-r-0 [overflow-wrap:break-word]"
                      >
                        {row[cIdx] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
