import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CornerDownLeft,
  FileText,
  HardDrive,
  Lightbulb,
  Moon,
  Printer,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  Assessment,
  Assignment,
  Club,
  DriveResource,
  LibraryBook,
  PortalTab,
  SchoolClass,
  SchoolEvent,
  UserRole,
} from '../types/academic';

export interface CommandPaletteNavItem {
  id: PortalTab;
  label: string;
}

interface CommandItem {
  id: string;
  label: string;
  subtitle: string;
  group: 'Quick Actions' | 'Workspaces' | 'Campus Records';
  icon: React.FC<{ className?: string }>;
  onSelect: () => void;
}

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
  role: UserRole;
  dark: boolean;
  navItems: CommandPaletteNavItem[];
  classes: SchoolClass[];
  assignments: Assignment[];
  assessments: Assessment[];
  driveResources: DriveResource[];
  books: LibraryBook[];
  events: SchoolEvent[];
  clubs: Club[];
  onNavigateTab: (tab: PortalTab) => void;
  onToggleDark: () => void;
  onOpenOnboarding: () => void;
  onOpenReport: () => void;
}> = ({
  open,
  onClose,
  role,
  dark,
  navItems,
  classes,
  assignments,
  assessments,
  driveResources,
  books,
  events,
  clubs,
  onNavigateTab,
  onToggleDark,
  onOpenOnboarding,
  onOpenReport,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    // 1. Quick Actions
    const quickActions: CommandItem[] = [
      {
        id: 'act_report',
        label: 'Open Printable Academic Report',
        subtitle: 'Transcript, class gradebook, or governance PDF/CSV',
        group: 'Quick Actions',
        icon: Printer,
        onSelect: () => {
          onClose();
          onOpenReport();
        },
      },
      {
        id: 'act_tour',
        label: 'Open Interactive Getting Started Tour',
        subtitle: 'Role checklist, Workspace sync, and quick navigation',
        group: 'Quick Actions',
        icon: Sparkles,
        onSelect: () => {
          onClose();
          onOpenOnboarding();
        },
      },
      {
        id: 'act_theme',
        label: dark ? 'Switch to Light Academic Workspace' : 'Switch to Dark Academic Workspace',
        subtitle: 'Toggle display contrast theme',
        group: 'Quick Actions',
        icon: dark ? Sun : Moon,
        onSelect: () => {
          onToggleDark();
          onClose();
        },
      },
    ];

    quickActions.forEach((a) => {
      if (!q || a.label.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q)) {
        list.push(a);
      }
    });

    // 2. Navigation Workspaces
    navItems.forEach((nav) => {
      if (!q || nav.label.toLowerCase().includes(q) || nav.id.toLowerCase().includes(q)) {
        list.push({
          id: `nav_${nav.id}`,
          label: nav.label,
          subtitle: 'Navigate workspace module',
          group: 'Workspaces',
          icon: ArrowRight,
          onSelect: () => {
            onNavigateTab(nav.id);
            onClose();
          },
        });
      }
    });

    // 3. Live Records (only when searching >= 1 char or show top few)
    const matchText = (val: string) => (q ? val.toLowerCase().includes(q) : false);

    if (q.length >= 1) {
      classes
        .filter((c) => matchText(c.name) || matchText(c.subjectName || '') || matchText(c.schoolName || ''))
        .slice(0, 4)
        .forEach((c) =>
          list.push({
            id: `cls_${c.id}`,
            label: c.name,
            subtitle: `Class · ${c.gradeLevel}${c.schoolName ? ` · ${c.schoolName}` : ''}`,
            group: 'Campus Records',
            icon: BookOpen,
            onSelect: () => {
              onNavigateTab(role === 'STUDENT' ? 'learning' : 'classes');
              onClose();
            },
          })
        );

      assignments
        .filter((a) => matchText(a.title) || matchText(a.className || ''))
        .slice(0, 4)
        .forEach((a) =>
          list.push({
            id: `asg_${a.id}`,
            label: a.title,
            subtitle: `Assignment · Due ${a.dueDate}`,
            group: 'Campus Records',
            icon: FileText,
            onSelect: () => {
              onNavigateTab('assignments');
              onClose();
            },
          })
        );

      assessments
        .filter((as) => matchText(as.title) || matchText(as.className || ''))
        .slice(0, 4)
        .forEach((as) =>
          list.push({
            id: `ass_${as.id}`,
            label: as.title,
            subtitle: `Assessment · ${as.className || 'Class'}`,
            group: 'Campus Records',
            icon: FileText,
            onSelect: () => {
              onNavigateTab(role === 'STUDENT' ? 'assessments' : 'gradebook');
              onClose();
            },
          })
        );

      driveResources
        .filter((dr) => matchText(dr.title) || matchText(dr.className || ''))
        .slice(0, 4)
        .forEach((dr) =>
          list.push({
            id: `drv_${dr.id}`,
            label: dr.title,
            subtitle: `Hope Drive · ${dr.fileType}`,
            group: 'Campus Records',
            icon: HardDrive,
            onSelect: () => {
              onNavigateTab('edu_drive');
              onClose();
            },
          })
        );

      books
        .filter((b) => matchText(b.title) || matchText(b.author))
        .slice(0, 3)
        .forEach((b) =>
          list.push({
            id: `bk_${b.id}`,
            label: b.title,
            subtitle: `Library · ${b.author}`,
            group: 'Campus Records',
            icon: BookOpen,
            onSelect: () => {
              onNavigateTab('library');
              onClose();
            },
          })
        );

      events
        .filter((ev) => matchText(ev.title) || matchText(ev.location))
        .slice(0, 3)
        .forEach((ev) =>
          list.push({
            id: `ev_${ev.id}`,
            label: ev.title,
            subtitle: `Calendar · ${ev.date}`,
            group: 'Campus Records',
            icon: CalendarDays,
            onSelect: () => {
              onNavigateTab('calendar');
              onClose();
            },
          })
        );

      clubs
        .filter((cl) => matchText(cl.name))
        .slice(0, 3)
        .forEach((cl) =>
          list.push({
            id: `clb_${cl.id}`,
            label: cl.name,
            subtitle: `Innovation Club · ${cl.status}`,
            group: 'Campus Records',
            icon: Lightbulb,
            onSelect: () => {
              onNavigateTab('innovation');
              onClose();
            },
          })
        );
    }

    return list.slice(0, 18);
  }, [
    query,
    dark,
    navItems,
    classes,
    assignments,
    assessments,
    driveResources,
    books,
    events,
    clubs,
    role,
    onClose,
    onOpenReport,
    onOpenOnboarding,
    onToggleDark,
    onNavigateTab,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev - 1 + items.length) % items.length));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 p-4 pt-16 backdrop-blur-xs sm:pt-24"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, class, Drive file, or action..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder-slate-400 outline-none dark:text-white"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No workspaces or records matched &ldquo;{query}&rdquo;.
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition ${
                    selected
                      ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-100'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <item.icon
                      className={`h-4 w-4 shrink-0 ${
                        selected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{item.label}</div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[10px] font-medium text-slate-400">
                    <span>{item.group}</span>
                    {selected && <CornerDownLeft className="h-3 w-3 text-blue-600 dark:text-blue-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>Use Arrow keys to navigate · Enter to open</span>
          <span className="font-mono">Esc to close</span>
        </div>
      </div>
    </div>
  );
};
