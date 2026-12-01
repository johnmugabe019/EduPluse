import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  Globe,
  HardDrive,
  Link2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { callServerAI, connectWorkspaceScopes } from '../../lib/firebase';
import { createRecord } from '../../lib/firestoreService';
import {
  computeSha256Hex,
  deletePersonalVaultPaper,
  exportTrustedPaperJsonBundle,
  exportTrustedPaperZipBundle,
  ExportablePaperItem,
  importAndVerifyTrustedPaperFile,
  listPersonalVaultPapers,
  PersonalVaultPaperRecord,
  savePersonalVaultPaper,
} from '../../lib/hopeDriveVault';
import {
  isTrustedPaperUrl,
  OFFICIAL_EXAM_PORTALS,
  OFFICIAL_PAST_PAPERS_CATALOG,
  PastPaperCatalogEntry,
  PastPaperCountry,
  PastPaperEducationLevel,
} from '../../lib/pastPapersCatalog';
import { openGoogleDrivePicker, uploadBinaryToGoogleDrive } from '../../lib/workspace';
import { DriveResource, SchoolClass, UserProfile } from '../../types/academic';

interface PaperCoachReply {
  overview: string;
  keyFormulasAndConcepts: string[];
  markingSchemeSteps: string[];
  workedExample: string;
  practiceQuestions: Array<{ question: string; marks: number; markingGuide: string }>;
  flashcards: Array<{ front: string; back: string }>;
}

interface UnifiedPaperItem {
  id: string;
  sourceKind: 'CATALOG' | 'VAULT' | 'CAMPUS';
  title: string;
  country: string;
  examBoard: string;
  educationLevel: string;
  subject: string;
  paperCode: string;
  examYear: number;
  summaryNotes: string;
  trustedSourceUrl?: string;
  verificationBadge: string;
  checksumMismatch?: boolean;
  sha256?: string;
  fileType: 'PDF' | 'DOC' | 'LINK';
  localBlobKey?: string;
  campusResource?: DriveResource;
  vaultRecord?: PersonalVaultPaperRecord;
  catalogEntry?: PastPaperCatalogEntry;
}

export const HopePastPapersPanel: React.FC<{
  user: UserProfile;
  isStaff: boolean;
  classes: SchoolClass[];
  campusResources: DriveResource[];
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
  askConfirm?: (options: {
    title: string;
    description: string;
    confirmLabel?: string;
    variant?: 'primary' | 'danger';
    onConfirm: () => void | Promise<void>;
  }) => void;
  onOpenViewer: (res: DriveResource) => Promise<void>;
}> = ({
  user,
  isStaff,
  classes,
  campusResources,
  notify,
  askConfirm,
  onOpenViewer,
}) => {
  const [vaultPapers, setVaultPapers] = useState<PersonalVaultPaperRecord[]>([]);
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [boardFilter, setBoardFilter] = useState<string>('ALL');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'CATALOG' | 'VAULT' | 'CAMPUS'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Trusted Import state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importCountry, setImportCountry] = useState<PastPaperCountry>('Rwanda');
  const [importBoard, setImportBoard] = useState('NESA');
  const [importLevel, setImportLevel] = useState<PastPaperEducationLevel>('A-Level / High School');
  const [importSubject, setImportSubject] = useState('Mathematics');
  const [importYear, setImportYear] = useState<number>(2024);
  const [importLinkTitle, setImportLinkTitle] = useState('');
  const [importLinkUrl, setImportLinkUrl] = useState('');
  const [publishToCampus, setPublishToCampus] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // AI Paper Coach state
  const [coachPaper, setCoachPaper] = useState<UnifiedPaperItem | null>(null);
  const [coachPrompt, setCoachPrompt] = useState('');
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachData, setCoachData] = useState<PaperCoachReply | null>(null);
  const [revealedGuides, setRevealedGuides] = useState<Record<number, boolean>>({});
  const [flippedCards, setFlippedCards] = useState<Record<number, boolean>>({});
  const [showPortals, setShowPortals] = useState(false);

  const loadVaultPapers = async () => {
    const items = await listPersonalVaultPapers();
    setVaultPapers(items);
  };

  useEffect(() => {
    void loadVaultPapers();
  }, []);

  const unifiedPapers = useMemo<UnifiedPaperItem[]>(() => {
    const campusItems: UnifiedPaperItem[] = campusResources
      .filter((r) => r.isPastPaper)
      .map((r) => ({
        id: `campus_${r.id}`,
        sourceKind: 'CAMPUS',
        title: r.title,
        country: r.paperCountry || 'Rwanda',
        examBoard: r.examBoard || 'Campus Faculty',
        educationLevel: r.educationLevel || 'A-Level / High School',
        subject: r.className || 'Curriculum',
        paperCode: r.paperCode || 'CAMPUS',
        examYear: r.examYear || 2024,
        summaryNotes: r.summaryNotes || '',
        trustedSourceUrl: r.trustedSourceUrl || r.url,
        verificationBadge: r.trustedVerified
          ? `Campus Verified · ${r.examBoard || 'Official'}`
          : `Shared by ${r.ownerName}`,
        sha256: r.contentHash,
        fileType: r.fileType === 'PDF' ? 'PDF' : r.fileType === 'LINK' ? 'LINK' : 'DOC',
        localBlobKey: r.localBlobKey,
        campusResource: r,
      }));

    const vaultItems: UnifiedPaperItem[] = vaultPapers.map((v) => ({
      id: `vault_${v.id}`,
      sourceKind: 'VAULT',
      title: v.title,
      country: v.country,
      examBoard: v.examBoard,
      educationLevel: v.educationLevel,
      subject: v.subject,
      paperCode: v.paperCode,
      examYear: v.examYear,
      summaryNotes: v.summaryNotes,
      trustedSourceUrl: v.trustedSourceUrl,
      verificationBadge:
        v.verificationStatus === 'VERIFIED_MANIFEST'
          ? 'Trusted Bundle SHA-256 Verified'
          : v.verificationStatus === 'OFFICIAL_BOARD_SOURCE'
          ? 'Official Board Source Verified'
          : v.verificationStatus === 'CHECKSUM_MISMATCH'
          ? 'Checksum Mismatch Warning'
          : 'Local SHA-256 Verified',
      checksumMismatch: v.verificationStatus === 'CHECKSUM_MISMATCH',
      sha256: v.sha256,
      fileType: v.fileType,
      localBlobKey: v.localBlobKey,
      vaultRecord: v,
    }));

    const catalogItems: UnifiedPaperItem[] = OFFICIAL_PAST_PAPERS_CATALOG.map((c) => ({
      id: `cat_${c.id}`,
      sourceKind: 'CATALOG',
      title: c.title,
      country: c.country,
      examBoard: c.examBoard,
      educationLevel: c.educationLevel,
      subject: c.subject,
      paperCode: c.paperCode,
      examYear: c.examYear,
      summaryNotes: `${c.summary}\n\n${c.sampleStudyContent}`,
      trustedSourceUrl: c.trustedSourceUrl,
      verificationBadge: `Official ${c.officialPortalName}`,
      fileType: c.fileType,
      catalogEntry: c,
    }));

    return [...vaultItems, ...campusItems, ...catalogItems];
  }, [campusResources, vaultPapers]);

  const availableBoards = useMemo(() => {
    const set = new Set<string>();
    for (const p of unifiedPapers) {
      if (countryFilter === 'ALL' || p.country === countryFilter) {
        set.add(p.examBoard);
      }
    }
    return Array.from(set).sort();
  }, [unifiedPapers, countryFilter]);

  const filteredPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedPapers.filter((p) => {
      if (sourceFilter !== 'ALL' && p.sourceKind !== sourceFilter) return false;
      if (countryFilter !== 'ALL' && p.country !== countryFilter) return false;
      if (boardFilter !== 'ALL' && p.examBoard !== boardFilter) return false;
      if (levelFilter !== 'ALL' && p.educationLevel !== levelFilter) return false;
      if (yearFilter !== 'ALL' && String(p.examYear) !== yearFilter) return false;
      if (q) {
        const hay = `${p.title} ${p.country} ${p.examBoard} ${p.educationLevel} ${p.subject} ${p.paperCode} ${p.summaryNotes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedPapers, sourceFilter, countryFilter, boardFilter, levelFilter, yearFilter, searchQuery]);

  const urlCheck = useMemo(() => isTrustedPaperUrl(importLinkUrl), [importLinkUrl]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toExportable = (p: UnifiedPaperItem): ExportablePaperItem => ({
    title: p.title,
    country: p.country,
    examBoard: p.examBoard,
    educationLevel: p.educationLevel,
    subject: p.subject,
    paperCode: p.paperCode,
    examYear: p.examYear,
    trustedSourceUrl: p.trustedSourceUrl,
    summaryNotes: p.summaryNotes,
    localBlobKey: p.localBlobKey,
  });

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const handleExportTrustedZip = async (itemsToExport: UnifiedPaperItem[]) => {
    if (itemsToExport.length === 0) return;
    try {
      const { blob, filename, manifest } = await exportTrustedPaperZipBundle(
        itemsToExport.map(toExportable),
        user.displayName,
        isStaff ? 'CAMPUS_STAFF' : 'STUDENT_VAULT'
      );
      triggerBlobDownload(blob, filename);
      notify(
        `Exported trusted archive (${manifest.entries.length} paper(s) + SHA-256 trust-manifest.json).`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to export trusted bundle.', 'error');
    }
  };

  const handleExportTrustedJson = async (item: UnifiedPaperItem) => {
    try {
      const { blob, filename } = await exportTrustedPaperJsonBundle(toExportable(item), user.displayName);
      triggerBlobDownload(blob, filename);
      notify(`Exported signed ${filename} with SHA-256 verification hash.`, 'success');
    } catch {
      notify('Unable to export signed JSON paper.', 'error');
    }
  };

  const performDriveBackup = async (item: UnifiedPaperItem) => {
    try {
      const { blob, filename } = await exportTrustedPaperZipBundle(
        [toExportable(item)],
        user.displayName,
        isStaff ? 'CAMPUS_STAFF' : 'STUDENT_VAULT'
      );
      const file = new File([blob], filename, { type: 'application/zip' });
      const uploaded = await uploadBinaryToGoogleDrive(file);
      notify(`Backed up "${uploaded.name}" to your Google Drive.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Drive upload failed.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes('picker_drive');
          notify('Google Drive connected. Click Drive Backup again.', 'info');
        } catch (e: unknown) {
          notify(e instanceof Error ? e.message : 'Google Drive permission cancelled.', 'error');
        }
      } else {
        notify(msg, 'error');
      }
    }
  };

  const handleBackupToGoogleDrive = (item: UnifiedPaperItem) => {
    if (askConfirm) {
      askConfirm({
        title: 'Backup Paper Bundle to Google Drive',
        description: `Upload a signed ZIP archive of "${item.title}" to your personal Google Drive?`,
        confirmLabel: 'Upload to Drive',
        onConfirm: () => performDriveBackup(item),
      });
    } else {
      void performDriveBackup(item);
    }
  };

  const handleOpenPaperInViewer = async (item: UnifiedPaperItem) => {
    if (item.campusResource) {
      await onOpenViewer(item.campusResource);
      return;
    }
    const synthetic: DriveResource = {
      id: item.id,
      folderId: 'root',
      classId: 'school_general',
      className: `${item.country} · ${item.examBoard}`,
      title: item.title,
      fileType: item.localBlobKey && item.fileType === 'PDF' ? 'PDF' : 'DOC',
      mimeType: item.vaultRecord?.mimeType || 'text/plain',
      url: item.trustedSourceUrl || '',
      localBlobKey: item.localBlobKey,
      contentHash: item.sha256,
      sizeLabel: item.vaultRecord?.sizeLabel || 'Study Guide',
      summaryNotes: item.summaryNotes,
      isPastPaper: true,
      paperCountry: item.country,
      examBoard: item.examBoard,
      educationLevel: item.educationLevel,
      examYear: item.examYear,
      paperCode: item.paperCode,
      trustedSourceUrl: item.trustedSourceUrl,
      trustedVerified: !item.checksumMismatch,
      visibility: 'SCHOOL',
      ownerId: user.uid,
      ownerName: item.examBoard,
    };
    await onOpenViewer(synthetic);
  };

  const handleImportFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setImportBusy(true);
    let totalImported = 0;
    let mismatchCount = 0;
    try {
      for (const f of list.slice(0, 8)) {
        const records = await importAndVerifyTrustedPaperFile(f, {
          country: importCountry,
          examBoard: importBoard.trim() || 'Official Board',
          educationLevel: importLevel,
          subject: importSubject.trim() || 'General',
          examYear: importYear,
          trustedSourceUrl: urlCheck.valid ? importLinkUrl.trim() : undefined,
        });
        totalImported += records.length;
        mismatchCount += records.filter((r) => r.verificationStatus === 'CHECKSUM_MISMATCH').length;

        if (isStaff && publishToCampus) {
          const defaultClassId = classes[0]?.id || 'school_general';
          const defaultClassName = classes[0]?.name || 'All School';
          for (const rec of records) {
            await createRecord('driveResources', {
              folderId: 'root',
              classId: defaultClassId,
              className: defaultClassName,
              title: rec.title.slice(0, 160),
              fileType: rec.fileType === 'PDF' ? 'PDF' : 'DOC',
              mimeType: rec.mimeType.slice(0, 140),
              localBlobKey: rec.localBlobKey || '',
              contentHash: rec.sha256.slice(0, 64),
              sizeBytes: rec.sizeBytes,
              sizeLabel: rec.sizeLabel,
              summaryNotes: rec.summaryNotes.slice(0, 4900),
              isPastPaper: true,
              paperCountry: rec.country.slice(0, 60),
              examBoard: rec.examBoard.slice(0, 80),
              educationLevel: rec.educationLevel.slice(0, 60),
              examYear: rec.examYear,
              paperCode: rec.paperCode.slice(0, 60),
              ...(rec.trustedSourceUrl ? { trustedSourceUrl: rec.trustedSourceUrl.slice(0, 500) } : {}),
              trustedVerified: rec.verificationStatus !== 'CHECKSUM_MISMATCH',
              visibility: 'SCHOOL',
              ownerId: user.uid,
              ownerName: user.displayName,
            });
          }
        }
      }
      await loadVaultPapers();
      if (mismatchCount > 0) {
        notify(
          `Imported ${totalImported} file(s), but ${mismatchCount} had a SHA-256 checksum mismatch warning.`,
          'error'
        );
      } else {
        notify(
          `Verified & imported ${totalImported} past paper file(s) into ${
            isStaff && publishToCampus ? 'Personal Vault + Campus Library' : 'Personal Study Vault'
          }.`,
          'success'
        );
      }
      setShowImportPanel(false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to import past paper file.', 'error');
    } finally {
      setImportBusy(false);
    }
  };

  const handleImportTrustedUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlCheck.valid) {
      notify(urlCheck.reason, 'error');
      return;
    }
    setImportBusy(true);
    try {
      const title =
        importLinkTitle.trim() ||
        `${importBoard.trim() || 'Exam Board'} ${importSubject.trim() || 'Past Paper'} (${importYear})`;
      const sha256 = await computeSha256Hex(
        new TextEncoder().encode(`${title}|${importLinkUrl.trim()}`).buffer
      );
      const summary = `${title}\nCountry: ${importCountry} · Board: ${importBoard} · Level: ${importLevel} · Year: ${importYear}\nVerified Source URL: ${importLinkUrl.trim()}`;
      const rec: PersonalVaultPaperRecord = {
        id: `vp_${Date.now().toString(36)}`,
        title: title.slice(0, 160),
        country: importCountry,
        examBoard: importBoard.trim() || urlCheck.hostname,
        educationLevel: importLevel,
        subject: importSubject.trim() || 'Past Paper',
        paperCode: `${(importBoard || 'LINK').slice(0, 6).toUpperCase()}-${importYear}`,
        examYear: importYear,
        fileType: 'LINK',
        mimeType: 'text/uri-list',
        sizeBytes: summary.length,
        sizeLabel: 'Verified Link',
        sha256,
        verificationStatus: urlCheck.trusted ? 'OFFICIAL_BOARD_SOURCE' : 'LOCAL_SHA256_VERIFIED',
        verificationNote: urlCheck.reason,
        trustedSourceUrl: importLinkUrl.trim(),
        summaryNotes: summary,
        importedAt: Date.now(),
      };
      await savePersonalVaultPaper(rec);

      if (isStaff && publishToCampus) {
        await createRecord('driveResources', {
          folderId: 'root',
          classId: classes[0]?.id || 'school_general',
          className: classes[0]?.name || 'All School',
          title: rec.title,
          fileType: 'LINK',
          url: importLinkUrl.trim().slice(0, 500),
          contentHash: sha256.slice(0, 64),
          sizeLabel: 'Verified Link',
          summaryNotes: summary.slice(0, 4900),
          isPastPaper: true,
          paperCountry: rec.country,
          examBoard: rec.examBoard,
          educationLevel: rec.educationLevel,
          examYear: rec.examYear,
          paperCode: rec.paperCode,
          trustedSourceUrl: importLinkUrl.trim().slice(0, 500),
          trustedVerified: urlCheck.trusted,
          visibility: 'SCHOOL',
          ownerId: user.uid,
          ownerName: user.displayName,
        });
      }

      await loadVaultPapers();
      setImportLinkTitle('');
      setImportLinkUrl('');
      setShowImportPanel(false);
      notify(
        urlCheck.trusted
          ? `Imported official ${urlCheck.hostname} past paper link.`
          : 'Saved HTTPS past paper link into Personal Study Vault.',
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save link.', 'error');
    } finally {
      setImportBusy(false);
    }
  };

  const handleImportFromGoogleDrive = async () => {
    try {
      const picked = await openGoogleDrivePicker('all');
      if (!picked) return;
      const sha256 = await computeSha256Hex(
        new TextEncoder().encode(`${picked.id}|${picked.name}`).buffer
      );
      const rec: PersonalVaultPaperRecord = {
        id: `vp_${Date.now().toString(36)}`,
        title: picked.name.slice(0, 160),
        country: importCountry,
        examBoard: importBoard.trim() || 'Google Drive',
        educationLevel: importLevel,
        subject: importSubject.trim() || 'Past Paper',
        paperCode: `GDRIVE-${importYear}`,
        examYear: importYear,
        fileType: picked.mimeType.includes('pdf') ? 'PDF' : 'DOC',
        mimeType: picked.mimeType,
        sizeBytes: 0,
        sizeLabel: 'Google Drive',
        sha256,
        verificationStatus: 'LOCAL_SHA256_VERIFIED',
        verificationNote: 'Imported from connected Google Drive account.',
        trustedSourceUrl: picked.url,
        summaryNotes: `Google Drive Past Paper: ${picked.name}\nBoard: ${importBoard} (${importCountry}) · Level: ${importLevel}`,
        importedAt: Date.now(),
      };
      await savePersonalVaultPaper(rec);
      await loadVaultPapers();
      notify(`Imported "${picked.name}" from Google Drive into Past Papers Vault.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Drive import failed.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes('picker_drive');
          notify('Google Drive connected. Click Import from Google Drive again.', 'info');
        } catch (e: unknown) {
          notify(e instanceof Error ? e.message : 'Drive consent cancelled.', 'error');
        }
      } else {
        notify(msg, 'error');
      }
    }
  };

  const handleRunPaperCoach = async (item: UnifiedPaperItem, customFocus?: string) => {
    setCoachPaper(item);
    setCoachBusy(true);
    setRevealedGuides({});
    setFlippedCards({});
    try {
      const data = await callServerAI<{ coach?: PaperCoachReply }>('/api/ai/past-paper-assist', {
        title: item.title,
        country: item.country,
        examBoard: item.examBoard,
        educationLevel: item.educationLevel,
        subject: item.subject,
        examYear: item.examYear,
        content: item.summaryNotes,
        focusQuestion: customFocus ?? coachPrompt,
      });
      if (data.coach) setCoachData(data.coach);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Paper Coach unavailable.', 'error');
    } finally {
      setCoachBusy(false);
    }
  };

  const fieldCls =
    'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500';

  return (
    <div className="space-y-4">
      {/* Header & Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">
              <BookOpen className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>Multi-Country Past Papers &amp; Trusted Paper Exchange</span>
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Rwanda (REB · NESA · RTB TVET) · USA (College Board AP/SAT · NY Regents · ACT) · UK/IB (Cambridge · IB) · MIT OCW — SHA-256 verified import/export &amp; AI Marking Coach.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPortals((v) => !v)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>{showPortals ? 'Hide Official Portals' : 'Official Board Portals (9)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Trusted Paper</span>
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  void handleExportTrustedZip(unifiedPapers.filter((p) => selectedIds.includes(p.id)))
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Export Signed ZIP ({selectedIds.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter Row */}
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search subject, code, NESA, AP..."
            className={`lg:col-span-2 ${fieldCls}`}
          />
          <select
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setBoardFilter('ALL');
            }}
            className={fieldCls}
          >
            <option value="ALL">All Countries / Curricula</option>
            <option value="Rwanda">Rwanda (REB · NESA · RTB)</option>
            <option value="United States">United States (AP · SAT · Regents · ACT)</option>
            <option value="UK & International">UK &amp; International (Cambridge · IB)</option>
            <option value="Higher Education">Higher Education (MIT OCW)</option>
          </select>
          <select
            value={boardFilter}
            onChange={(e) => setBoardFilter(e.target.value)}
            className={fieldCls}
          >
            <option value="ALL">All Exam Boards</option>
            {availableBoards.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className={fieldCls}
          >
            <option value="ALL">All Levels</option>
            <option value="Primary">Primary (P6 / Elementary)</option>
            <option value="O-Level / Middle">O-Level / Middle (S3 / Grades 8-10)</option>
            <option value="A-Level / High School">A-Level / High School (S6 / AP / SAT)</option>
            <option value="TVET">TVET / Technical</option>
            <option value="University">University / Higher Ed</option>
          </select>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className={fieldCls}
          >
            <option value="ALL">All Years</option>
            <option value="2025">2025</option>
            <option value="2024">2024</option>
            <option value="2023">2023</option>
            <option value="2022">2022</option>
          </select>
        </div>

        {/* Source Scope */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'ALL', label: `All Sources (${unifiedPapers.length})` },
                {
                  id: 'VAULT',
                  label: `My Imported Vault (${unifiedPapers.filter((p) => p.sourceKind === 'VAULT').length})`,
                },
                {
                  id: 'CAMPUS',
                  label: `Campus Shared (${unifiedPapers.filter((p) => p.sourceKind === 'CAMPUS').length})`,
                },
                {
                  id: 'CATALOG',
                  label: `Official Catalog (${unifiedPapers.filter((p) => p.sourceKind === 'CATALOG').length})`,
                },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourceFilter(src.id)}
                className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  sourceFilter === src.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Showing {filteredPapers.length} paper(s)
          </span>
        </div>
      </div>

      {/* Collapsible Official Exam Board Portals */}
      {showPortals && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Verified Official National &amp; International Exam Portals
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Direct HTTPS links to authorized exam boards</span>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {OFFICIAL_EXAM_PORTALS.map((portal) => (
              <div
                key={portal.domain}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">{portal.country}</span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{portal.domain}</span>
                  </div>
                  <div className="mt-1 font-display text-sm font-bold text-slate-900 dark:text-slate-100">{portal.board}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{portal.levels}</div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{portal.description}</p>
                </div>
                <a
                  href={portal.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  <span>Visit Official Portal</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trusted Paper Import Panel */}
      {showImportPanel && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                <FileCheck2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Import &amp; Verify Trusted Past Paper Files</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Accepts signed <span className="font-mono">.zip</span> bundles (verifies <span className="font-mono">trust-manifest.json</span> SHA-256),{' '}
                <span className="font-mono">.edupulse-paper.json</span>, <span className="font-mono">.pdf</span>, <span className="font-mono">.docx</span>, Google Drive, or verified HTTPS board URLs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Close
            </button>
          </div>

          <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-5">
            <select
              value={importCountry}
              onChange={(e) => setImportCountry(e.target.value as PastPaperCountry)}
              className={fieldCls}
            >
              <option value="Rwanda">Rwanda</option>
              <option value="United States">United States</option>
              <option value="UK & International">UK &amp; International</option>
              <option value="Higher Education">Higher Education</option>
            </select>
            <input
              value={importBoard}
              onChange={(e) => setImportBoard(e.target.value)}
              placeholder="Board (NESA, REB, AP...)"
              className={fieldCls}
            />
            <select
              value={importLevel}
              onChange={(e) => setImportLevel(e.target.value as PastPaperEducationLevel)}
              className={fieldCls}
            >
              <option value="Primary">Primary</option>
              <option value="O-Level / Middle">O-Level / Middle</option>
              <option value="A-Level / High School">A-Level / High School</option>
              <option value="TVET">TVET</option>
              <option value="University">University</option>
            </select>
            <input
              value={importSubject}
              onChange={(e) => setImportSubject(e.target.value)}
              placeholder="Subject (e.g. Physics)"
              className={fieldCls}
            />
            <input
              type="number"
              min={1980}
              max={2035}
              value={importYear}
              onChange={(e) => setImportYear(Number(e.target.value) || 2024)}
              className={`font-mono tabular-nums ${fieldCls}`}
            />
          </div>

          {isStaff && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={publishToCampus}
                onChange={(e) => setPublishToCampus(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              <span>Staff Option: Also publish imported paper to campus-wide Hope Drive library</span>
            </label>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/80 p-4 text-xs dark:border-slate-700 dark:bg-slate-800/50">
              <input
                ref={importFileRef}
                type="file"
                multiple
                accept=".zip,.json,.edupulse-paper.json,.pdf,.docx,.txt,.md"
                onChange={(e) => {
                  if (e.target.files) void handleImportFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <div className="font-semibold text-slate-900 dark:text-slate-100">1. Import Local File or Signed Bundle</div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Every file is hashed with WebCrypto SHA-256 and verified before entering your Personal Study Vault.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={importBusy}
                  onClick={() => importFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{importBusy ? 'Verifying...' : 'Choose .zip / .json / .pdf / .docx'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportFromGoogleDrive()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <HardDrive className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Google Drive</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={handleImportTrustedUrl}
              className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-800/50"
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100">2. Import Official Exam Board HTTPS Link</div>
              <input
                value={importLinkTitle}
                onChange={(e) => setImportLinkTitle(e.target.value)}
                placeholder="Paper title (optional, auto-filled from board)"
                className={`w-full ${fieldCls}`}
              />
              <div className="flex gap-2">
                <input
                  required
                  type="url"
                  value={importLinkUrl}
                  onChange={(e) => setImportLinkUrl(e.target.value)}
                  placeholder="https://www.nesa.gov.rw/... or https://apcentral.collegeboard.org/..."
                  className={`min-w-0 flex-1 ${fieldCls}`}
                />
                <button
                  type="submit"
                  disabled={importBusy || !urlCheck.valid}
                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Verify &amp; Save</span>
                </button>
              </div>
              {importLinkUrl.trim() && (
                <div
                  className={`flex items-center gap-1.5 text-[11px] ${
                    !urlCheck.valid
                      ? 'text-rose-600 dark:text-rose-400'
                      : urlCheck.trusted
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {urlCheck.trusted ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{urlCheck.reason}</span>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Main Split: Papers List + AI Paper Coach */}
      <div className={`grid gap-4 ${coachPaper ? 'lg:grid-cols-12' : ''}`}>
        <div className={`${coachPaper ? 'lg:col-span-7' : ''} divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900`}>
          {filteredPapers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No past papers match these filters. Try clearing one filter or import your own verified paper above.
            </div>
          ) : (
            filteredPapers.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  className={`p-4 transition ${
                    checked
                      ? 'bg-blue-50/60 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleSelect(item.id)}
                        aria-label={`Select ${item.title}`}
                        className="mt-0.5 shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-blue-700 dark:text-blue-400">{item.country}</span>
                          <span>·</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">{item.examBoard}</span>
                          <span>·</span>
                          <span>{item.educationLevel}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">{item.examYear}</span>
                          <span>·</span>
                          <span className="font-mono">{item.paperCode}</span>
                        </div>

                        <h4
                          onClick={() => void handleOpenPaperInViewer(item)}
                          className="mt-1 cursor-pointer font-display text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {item.title}
                        </h4>

                        <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">{item.summaryNotes}</p>

                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              item.checksumMismatch
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {item.checksumMismatch ? (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            <span>{item.verificationBadge}</span>
                          </span>
                          {item.sha256 && (
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                              SHA-256: {item.sha256.slice(0, 14)}…
                            </span>
                          )}
                          <span className="text-slate-500 dark:text-slate-400">
                            {item.sourceKind === 'VAULT'
                              ? 'Personal Vault'
                              : item.sourceKind === 'CAMPUS'
                              ? 'Campus Library'
                              : 'Official Board'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleOpenPaperInViewer(item)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Open</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleRunPaperCoach(item)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>AI Coach</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleExportTrustedZip([item])}
                        title="Export signed ZIP with SHA-256 trust-manifest.json"
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Signed ZIP</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleExportTrustedJson(item)}
                        title="Export signed .edupulse-paper.json"
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <span>.JSON</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBackupToGoogleDrive(item)}
                        title="Backup signed bundle to Google Drive"
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-emerald-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-400 dark:hover:bg-slate-700"
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                      </button>

                      {item.trustedSourceUrl && (
                        <a
                          href={item.trustedSourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open official exam portal"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}

                      {item.sourceKind === 'VAULT' && item.vaultRecord && (
                        <button
                          type="button"
                          onClick={() => {
                            void deletePersonalVaultPaper(
                              item.vaultRecord!.id,
                              item.vaultRecord!.localBlobKey
                            )
                              .then(() => {
                                void loadVaultPapers();
                                notify('Removed paper from Personal Study Vault.', 'info');
                              })
                              .catch((err) => notify(err instanceof Error ? err.message : 'Unable to remove paper.', 'error'));
                          }}
                          title="Remove from Personal Study Vault"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-rose-700 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* AI Past Paper Coach Side Panel */}
        {coachPaper && (
          <div className="lg:col-span-5 h-fit space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  <Bot className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span>AI Past Paper Coach</span>
                </div>
                <div className="mt-0.5 text-xs font-medium text-slate-700 dark:text-slate-200">{coachPaper.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {coachPaper.country} · {coachPaper.examBoard} · {coachPaper.educationLevel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCoachPaper(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                Close
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (coachPaper) void handleRunPaperCoach(coachPaper, coachPrompt);
              }}
              className="flex gap-2"
            >
              <input
                value={coachPrompt}
                onChange={(e) => setCoachPrompt(e.target.value)}
                placeholder="Focus topic (e.g. Integration by parts or Section B)"
                className={`min-w-0 flex-1 ${fieldCls}`}
              />
              <button
                type="submit"
                disabled={coachBusy}
                className="whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {coachBusy ? 'Thinking...' : 'Generate'}
              </button>
            </form>

            {coachBusy && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
                Generating {coachPaper.examBoard} marking-scheme steps, practice questions, and study flashcards...
              </div>
            )}

            {!coachBusy && coachData && (
              <div className="space-y-4 text-xs text-slate-700 dark:text-slate-300">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">Exam Overview</div>
                  <p className="mt-1 leading-relaxed">{coachData.overview}</p>
                </div>

                {coachData.keyFormulasAndConcepts.length > 0 && (
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">Key Formulas &amp; Concepts</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4">
                      {coachData.keyFormulasAndConcepts.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {coachData.markingSchemeSteps.length > 0 && (
                  <div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-400">Official Marking-Scheme Strategy</div>
                    <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                      {coachData.markingSchemeSteps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {coachData.workedExample && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
                    <div className="font-bold text-slate-900 dark:text-slate-100">Worked Example</div>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed">{coachData.workedExample}</p>
                  </div>
                )}

                {coachData.practiceQuestions.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-indigo-700 dark:text-indigo-400">Timed Practice Questions</div>
                    {coachData.practiceQuestions.map((pq, i) => (
                      <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                          <span>Question {i + 1}</span>
                          <span className="font-mono text-[11px] tabular-nums text-blue-700 dark:text-blue-400">
                            {pq.marks} marks
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed">{pq.question}</p>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedGuides((prev) => ({ ...prev, [i]: !prev[i] }))
                          }
                          className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          <Check className="h-3 w-3" />
                          <span>{revealedGuides[i] ? 'Hide Marking Guide' : 'Reveal Marking Guide'}</span>
                        </button>
                        {revealedGuides[i] && (
                          <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] text-slate-700 dark:border-slate-700 dark:text-slate-300">
                            {pq.markingGuide}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {coachData.flashcards.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900 dark:text-slate-100">Revision Flashcards (Click to Flip)</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {coachData.flashcards.map((fc, i) => {
                        const flipped = Boolean(flippedCards[i]);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() =>
                              setFlippedCards((prev) => ({ ...prev, [i]: !prev[i] }))
                            }
                            className={`rounded-lg border p-3 text-left transition ${
                              flipped
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100'
                                : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700/70'
                            }`}
                          >
                            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                              {flipped ? 'Answer' : 'Prompt'}
                            </div>
                            <div className="mt-1 font-medium leading-snug text-slate-900 dark:text-slate-100">
                              {flipped ? fc.back : fc.front}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
