import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  Archive,
  BookmarkCheck,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Link2,
  List as ListIcon,
  Lock,
  Maximize2,
  Network,
  PieChart,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  UploadCloud,
  Wand2,
} from 'lucide-react';
import { callServerAI, connectWorkspaceScopes, db } from '../../lib/firebase';
import { createRecord, deleteRecord, updateRecord } from '../../lib/firestoreService';
import { AttachedUploadItem, formatBytesLabel, processDeviceFile } from '../../lib/fileUpload';
import {
  computeSha256Hex,
  createZipBundleFromEntries,
  dataUrlToArrayBuffer,
  deleteBlobFromVault,
  extractZipEntryBlob,
  getBlobFromVault,
  listVaultUsage,
  parseHopeDriveSlideDeck,
  saveBlobToVault,
  serializeHopeDriveSlideDeck,
} from '../../lib/hopeDriveVault';
import {
  createGooglePresentation,
  openGoogleDrivePicker,
  uploadBinaryToGoogleDrive,
} from '../../lib/workspace';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  DriveFileType,
  DriveFolder,
  DriveNetwork,
  DriveNetworkLead,
  DriveNetworkSubscription,
  DriveResource,
  DriveSavedCopy,
  EffectivePermissions,
  School,
  SchoolClass,
  UserProfile,
} from '../../types/academic';
import { isPersonalDomain } from '../../lib/policyEngine';
import { ClassicProportionPieChart } from '../ClassicProportionPieChart';
import {
  DomainCharacterBrand,
  HopeDriveSmartFigure,
  IllustratedEmptyState,
} from '../MemphisIllustration';
import { HopeDriveStudioViewer } from './HopeDriveStudioViewer';
import { HopePastPapersPanel } from './HopePastPapersPanel';
import { NetworkManagerPanel, NetworkManagerTab } from './NetworkManagerPanel';

type ExplorerSection = 'explorer' | 'networks' | 'past_papers' | 'vault' | 'insights';
type LibraryCategory = 'ALL' | DriveFileType;
type SortKey = 'updated' | 'name' | 'size' | 'type';

interface SemanticMatch {
  id: string;
  reason: string;
}

interface TidyCluster {
  folderName: string;
  subject: string;
  reason: string;
  itemIds: string[];
}

interface RenameSuggestion {
  id: string;
  currentTitle: string;
  suggestedTitle: string;
  reason: string;
}

interface DuplicateGroup {
  label: string;
  reason: string;
  keepId: string;
  duplicateIds: string[];
}

const FILE_TYPE_LABELS: Record<DriveFileType, { label: string; dotColor: string; textColor: string }> = {
  PDF: { label: 'PDF', dotColor: 'bg-rose-500', textColor: 'text-rose-700 dark:text-rose-400' },
  DOC: { label: 'DOC', dotColor: 'bg-blue-600', textColor: 'text-blue-700 dark:text-blue-400' },
  SLIDE: { label: 'SLIDE', dotColor: 'bg-amber-500', textColor: 'text-amber-700 dark:text-amber-400' },
  HTML: { label: 'HTML', dotColor: 'bg-cyan-600', textColor: 'text-cyan-700 dark:text-cyan-400' },
  CODE: { label: 'CODE', dotColor: 'bg-indigo-600', textColor: 'text-indigo-700 dark:text-indigo-400' },
  CSV: { label: 'CSV', dotColor: 'bg-emerald-600', textColor: 'text-emerald-700 dark:text-emerald-400' },
  IMAGE: { label: 'IMAGE', dotColor: 'bg-fuchsia-600', textColor: 'text-fuchsia-700 dark:text-fuchsia-400' },
  VIDEO: { label: 'VIDEO', dotColor: 'bg-purple-600', textColor: 'text-purple-700 dark:text-purple-400' },
  ARCHIVE: { label: 'ZIP', dotColor: 'bg-slate-600', textColor: 'text-slate-700 dark:text-slate-300' },
  LINK: { label: 'LINK', dotColor: 'bg-violet-600', textColor: 'text-violet-700 dark:text-violet-400' },
};

function parseSizeLabelToBytes(label?: string): number {
  if (!label) return 120_000;
  const match = label.trim().match(/([\d.]+)\s*(B|KB|MB|GB)/i);
  if (!match) return 150_000;
  const num = Number(match[1]) || 1;
  const unit = match[2].toUpperCase();
  if (unit === 'GB') return num * 1024 * 1024 * 1024;
  if (unit === 'MB') return num * 1024 * 1024;
  if (unit === 'KB') return num * 1024;
  return num;
}

function formatShortDate(ts?: unknown): string {
  if (!ts) return 'Today';
  try {
    const maybeTs = ts as { toDate?: () => Date; seconds?: number };
    const d =
      typeof maybeTs.toDate === 'function'
        ? maybeTs.toDate()
        : typeof maybeTs.seconds === 'number'
        ? new Date(maybeTs.seconds * 1000)
        : new Date(String(ts));
    if (Number.isNaN(d.getTime())) return 'Recent';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Recent';
  }
}

function getFileIcon(fileType: DriveFileType) {
  switch (fileType) {
    case 'CODE':
      return FileCode2;
    case 'CSV':
      return FileSpreadsheet;
    case 'HTML':
      return Code2;
    case 'IMAGE':
      return ImageIcon;
    case 'VIDEO':
      return Film;
    case 'ARCHIVE':
      return Archive;
    case 'LINK':
      return Link2;
    default:
      return FileText;
  }
}

function mimeForBlankTemplate(ext: string): { mime: string; fileType: DriveFileType; template: string } {
  const clean = ext.toLowerCase();
  if (clean === 'html') {
    return {
      mime: 'text/html',
      fileType: 'HTML',
      template: `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <title>Interactive Study Page</title>\n  <style>body{font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 16px;color:#0f172a;}</style>\n</head>\n<body>\n  <h1>Lesson Interactive Lab</h1>\n  <p>Edit this HTML page in Hope Drive and switch to Rendered Preview anytime.</p>\n</body>\n</html>\n`,
    };
  }
  if (clean === 'csv') {
    return {
      mime: 'text/csv',
      fileType: 'CSV',
      template: 'Topic,Section,Target Hours,Status\nKinematics,Unit 1,4,Ready\nThermodynamics,Unit 2,5,Draft\n',
    };
  }
  if (clean === 'py') {
    return {
      mime: 'text/plain',
      fileType: 'CODE',
      template: '# Python Study Script\n\ndef solve(values):\n    return sum(values) / max(1, len(values))\n\nprint("Mean:", solve([10, 20, 30]))\n',
    };
  }
  if (clean === 'ts' || clean === 'js') {
    return {
      mime: 'text/plain',
      fileType: 'CODE',
      template: '// TypeScript / JavaScript Notes\nexport function summarize(items: number[]): number {\n  return items.reduce((a, b) => a + b, 0);\n}\n',
    };
  }
  if (clean === 'form' || clean === 'form.json') {
    return {
      mime: 'application/json',
      fileType: 'CODE',
      template: JSON.stringify(
        {
          title: 'Quick Practice Form',
          description: 'Interactive study check fillable right inside Hope Drive Studio',
          questions: [
            {
              id: 'q1',
              prompt: 'Which principle was emphasized in this unit?',
              type: 'MULTIPLE_CHOICE',
              options: ['Option A', 'Option B', 'Option C', 'Option D'],
              correctAnswer: 'Option A',
              points: 2,
            },
            {
              id: 'q2',
              prompt: 'Write one key takeaway in your own words.',
              type: 'SHORT_ANSWER',
              points: 3,
            },
          ],
        },
        null,
        2
      ),
    };
  }
  if (clean === 'json') {
    return {
      mime: 'application/json',
      fileType: 'CODE',
      template: '{\n  "title": "Dataset",\n  "version": "1.0",\n  "records": []\n}\n',
    };
  }
  if (clean === 'md') {
    return {
      mime: 'text/markdown',
      fileType: 'CODE',
      template: '# Lesson Study Notes\n\n## Key Objectives\n- Objective 1\n- Objective 2\n\n## Summary\nWrite structured revision notes here.\n',
    };
  }
  return {
    mime: 'text/plain',
    fileType: 'DOC',
    template: 'Course Study Notes\n\nWrite lecture summaries, reading reflections, or formulas here.\n',
  };
}

function buildSafeInlineDataUrl(text: string, mimeType: string): string | undefined {
  const allowed = ['text/plain', 'text/csv', 'text/markdown', 'application/json'];
  if (!allowed.includes(mimeType)) return undefined;
  try {
    const encoded = btoa(unescape(encodeURIComponent(text)));
    const dataUrl = `data:${mimeType};base64,${encoded}`;
    return dataUrl.length <= 245_000 ? dataUrl : undefined;
  } catch {
    return undefined;
  }
}

export const EduDriveView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    schools?: School[];
    allUsers?: UserProfile[];
    permissions: EffectivePermissions;
    folders: DriveFolder[];
    resources: DriveResource[];
    networks?: DriveNetwork[];
    networkSubscriptions?: DriveNetworkSubscription[];
    savedCopies?: DriveSavedCopy[];
    networkLeads?: DriveNetworkLead[];
    isApprovedNetworkLead?: boolean;
    selectedClassId?: string;
    onOpenChat?: () => void;
  }
> = ({
  user,
  notify,
  askConfirm,
  classes,
  schools = [],
  allUsers = [],
  permissions,
  folders,
  resources,
  networks = [],
  networkSubscriptions = [],
  savedCopies = [],
  networkLeads = [],
  isApprovedNetworkLead = false,
  selectedClassId = '',
  onOpenChat,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const activeDriveSchool = useMemo(
    () =>
      schools.find(
        (s) =>
          s.id === user.schoolId ||
          s.id === user.policyMatchedSchoolId ||
          (user.orgDomain &&
            ((s.domain || '').toLowerCase() === user.orgDomain.toLowerCase() ||
              (s.verifiedDomains || []).some((d) => d.toLowerCase() === user.orgDomain!.toLowerCase())))
      ) || null,
    [schools, user.schoolId, user.policyMatchedSchoolId, user.orgDomain]
  );
  const driveDomainBrand: DomainCharacterBrand = useMemo(
    () => ({
      schoolName: activeDriveSchool?.name || user.schoolName,
      domain: activeDriveSchool?.domain || user.orgDomain,
      code: activeDriveSchool?.code,
      accentColor: activeDriveSchool?.brandAccentColor,
      isCustomDomain: Boolean(user.orgDomain && !isPersonalDomain(user.orgDomain)),
    }),
    [activeDriveSchool, user.schoolName, user.orgDomain]
  );

  // Navigation & View Controls
  const [section, setSection] = useState<ExplorerSection>('explorer');
  const [insightsTab, setInsightsTab] = useState<'analyzer' | 'hope_ai'>('analyzer');
  const [viewerPresentation, setViewerPresentation] = useState<'modal' | 'inline-split'>('modal');
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [selectedNetworkId, setSelectedNetworkId] = useState<string>('');
  const [networkTab, setNetworkTab] = useState<NetworkManagerTab>('discover');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [typeFilter, setTypeFilter] = useState<LibraryCategory>('ALL');
  const [driveSearch, setDriveSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [visibleLimit, setVisibleLimit] = useState<number>(60);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchMoveFolderId, setBatchMoveFolderId] = useState<string>('root');

  // Local IndexedDB Vault metrics
  const [vaultStats, setVaultStats] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });

  const refreshVaultStats = async () => {
    const stats = await listVaultUsage();
    setVaultStats(stats);
  };

  useEffect(() => {
    void refreshVaultStats();
  }, [resources.length, savedCopies.length]);

  // Folder Creator state (supports nested parentFolderId)
  const [showFolderForm, setShowFolderForm] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderParentId, setFolderParentId] = useState<string>('root');
  const [folderClassId, setFolderClassId] = useState(selectedClassId || classes[0]?.id || 'school_general');
  const [folderSubject, setFolderSubject] = useState(user.department || 'General');
  const [folderTerm, setFolderTerm] = useState('Term 3');
  const [folderVisibility, setFolderVisibility] = useState<DriveFolder['visibility']>('CLASS');
  const [folderDesc, setFolderDesc] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);

  // Blank Document / Code Creator state
  const [showBlankDocModal, setShowBlankDocModal] = useState(false);
  const [blankTitle, setBlankTitle] = useState('');
  const [blankExt, setBlankExt] = useState<'md' | 'txt' | 'html' | 'py' | 'ts' | 'csv' | 'json' | 'form'>('md');
  const [blankClassId, setBlankClassId] = useState(selectedClassId || classes[0]?.id || 'school_general');
  const [blankVisibility, setBlankVisibility] = useState<DriveResource['visibility']>('CLASS');
  const [creatingBlank, setCreatingBlank] = useState(false);

  // Hope Drive AI Resource Builder state
  const [showAiBuilder, setShowAiBuilder] = useState(false);
  const [builderKind, setBuilderKind] = useState<'study_doc' | 'fillable_form' | 'lesson_plan'>('study_doc');
  const [builderTopic, setBuilderTopic] = useState('');
  const [builderSubject, setBuilderSubject] = useState(user.department || 'General');
  const [builderGrade, setBuilderGrade] = useState('Secondary (S1–S6)');
  const [builderCount, setBuilderCount] = useState(5);
  const [builderInstructions, setBuilderInstructions] = useState('');
  const [builderClassId, setBuilderClassId] = useState(selectedClassId || classes[0]?.id || 'school_general');
  const [builderVisibility, setBuilderVisibility] = useState<DriveResource['visibility']>('CLASS');
  const [builderBusy, setBuilderBusy] = useState(false);

  // File Upload / Publish state
  const [showResourceForm, setShowResourceForm] = useState(false);
  const [resTitle, setResTitle] = useState('');
  const [resFolderId, setResFolderId] = useState<string>('root');
  const [resClassId, setResClassId] = useState(selectedClassId || classes[0]?.id || 'school_general');
  const [resFileType, setResFileType] = useState<DriveFileType>('PDF');
  const [resUrl, setResUrl] = useState('');
  const [resDriveFileId, setResDriveFileId] = useState('');
  const [resLocalBlobKey, setResLocalBlobKey] = useState('');
  const [resContentHash, setResContentHash] = useState('');
  const [resSizeBytes, setResSizeBytes] = useState<number>(0);
  const [resMimeType, setResMimeType] = useState<string>('');
  const [resSizeLabel, setResSizeLabel] = useState('1.2 MB');
  const [resVisibility, setResVisibility] = useState<DriveResource['visibility']>('CLASS');
  const [resSummary, setResSummary] = useState('');
  const [attachedUpload, setAttachedUpload] = useState<AttachedUploadItem | null>(null);
  const [resPageBg, setResPageBg] = useState('#FFFFFF');
  const [savingResource, setSavingResource] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const [batchUploading, setBatchUploading] = useState(false);
  const quickDeviceInputRef = useRef<HTMLInputElement | null>(null);
  const insertImageInputRef = useRef<HTMLInputElement | null>(null);
  const insertVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Full-Screen Multi-Format Document Studio + Hope AI Copilot state
  const [viewerResource, setViewerResource] = useState<DriveResource | null>(null);
  const [viewerInitialMode, setViewerInitialMode] = useState<'preview' | 'edit'>('preview');
  const [exportingToGDrive, setExportingToGDrive] = useState(false);

  // Hope AI Lab state
  const [aiConsentEnabled, setAiConsentEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem('hope_ai_indexing_consent') !== 'false';
    }
    return true;
  });
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticBusy, setSemanticBusy] = useState(false);
  const [semanticMatches, setSemanticMatches] = useState<SemanticMatch[]>([]);
  const [semanticNotice, setSemanticNotice] = useState<string | null>(null);
  const [tidyBusy, setTidyBusy] = useState(false);
  const [tidyClusters, setTidyClusters] = useState<TidyCluster[]>([]);
  const [tidyNotice, setTidyNotice] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameSuggestions, setRenameSuggestions] = useState<RenameSuggestion[]>([]);
  const [renameNotice, setRenameNotice] = useState<string | null>(null);
  const [dupBusy, setDupBusy] = useState(false);
  const [dupGroups, setDupGroups] = useState<DuplicateGroup[]>([]);
  const [dupNotice, setDupNotice] = useState<string | null>(null);
  const [exportingSlides, setExportingSlides] = useState(false);
  const [lastSlideDeckUrl, setLastSlideDeckUrl] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem('hope_ai_indexing_consent', String(aiConsentEnabled));
    } catch {
      // Ignore
    }
  }, [aiConsentEnabled]);

  const visibleFolders = useMemo(() => {
    return folders.filter((f) => {
      if (!isStaff && f.visibility === 'STAFF') return false;
      if (selectedClassId && f.classId !== selectedClassId && f.visibility !== 'SCHOOL') return false;
      return true;
    });
  }, [folders, isStaff, selectedClassId]);

  const permittedResources = useMemo(() => {
    return resources.filter((r) => {
      if (!isStaff && r.visibility === 'STAFF') return false;
      if (selectedClassId && r.classId !== selectedClassId && r.visibility !== 'SCHOOL') return false;
      return true;
    });
  }, [resources, isStaff, selectedClassId]);

  // Nested folder children map
  const folderChildrenMap = useMemo(() => {
    const map = new Map<string, DriveFolder[]>();
    const validIds = new Set(visibleFolders.map((f) => f.id));
    for (const f of visibleFolders) {
      const parentKey = f.parentFolderId && validIds.has(f.parentFolderId) ? f.parentFolderId : 'root';
      const arr = map.get(parentKey) || [];
      arr.push(f);
      map.set(parentKey, arr);
    }
    for (const [k, arr] of map.entries()) {
      map.set(
        k,
        [...arr].sort((a, b) => a.name.localeCompare(b.name))
      );
    }
    return map;
  }, [visibleFolders]);

  // Dynamic breadcrumb path for activeFolderId
  const breadcrumbTrail = useMemo(() => {
    const trail: DriveFolder[] = [];
    if (activeFolderId === 'all' || activeFolderId === 'root') return trail;
    const byId = new Map(visibleFolders.map((f) => [f.id, f]));
    const visited = new Set<string>();
    let cur = byId.get(activeFolderId);
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      trail.unshift(cur);
      cur = cur.parentFolderId ? byId.get(cur.parentFolderId) : undefined;
    }
    return trail;
  }, [visibleFolders, activeFolderId]);

  const activeChildFolders = useMemo(() => {
    if (activeFolderId === 'all') return folderChildrenMap.get('root') || [];
    return folderChildrenMap.get(activeFolderId) || [];
  }, [folderChildrenMap, activeFolderId]);

  const filteredResources = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    const list = permittedResources.filter((r) => {
      if (activeFolderId !== 'all' && r.folderId !== activeFolderId) return false;
      if (typeFilter !== 'ALL' && r.fileType !== typeFilter) return false;
      if (q) {
        const hay = `${r.title} ${r.summaryNotes || ''} ${r.fileType} ${r.className || ''} ${(r.aiTags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.title.localeCompare(b.title);
      if (sortBy === 'type') return a.fileType.localeCompare(b.fileType);
      if (sortBy === 'size') {
        const sa = a.sizeBytes || parseSizeLabelToBytes(a.sizeLabel);
        const sb = b.sizeBytes || parseSizeLabelToBytes(b.sizeLabel);
        return sb - sa;
      }
      return 0;
    });
  }, [permittedResources, activeFolderId, typeFilter, driveSearch, sortBy]);

  const displayedResources = useMemo(
    () => filteredResources.slice(0, visibleLimit),
    [filteredResources, visibleLimit]
  );

  // Storage analyzer breakdown + Exact SHA-256 duplicate groups
  const analyzerStats = useMemo(() => {
    const byType = new Map<DriveFileType, { count: number; bytes: number }>();
    const hashMap = new Map<string, DriveResource[]>();
    let totalBytes = 0;

    for (const r of permittedResources) {
      const b = r.sizeBytes || parseSizeLabelToBytes(r.sizeLabel);
      totalBytes += b;
      const cur = byType.get(r.fileType) || { count: 0, bytes: 0 };
      byType.set(r.fileType, { count: cur.count + 1, bytes: cur.bytes + b });
      if (r.contentHash && r.contentHash.length >= 8) {
        const list = hashMap.get(r.contentHash) || [];
        list.push(r);
        hashMap.set(r.contentHash, list);
      }
    }

    const exactDuplicates = Array.from(hashMap.entries())
      .filter(([, items]) => items.length > 1)
      .map(([hash, items]) => ({ hash, items }));

    const largestFiles = [...permittedResources]
      .sort(
        (a, b) =>
          (b.sizeBytes || parseSizeLabelToBytes(b.sizeLabel)) -
          (a.sizeBytes || parseSizeLabelToBytes(a.sizeLabel))
      )
      .slice(0, 8);

    return {
      totalBytes,
      safeDivisor: Math.max(totalBytes, 1),
      rows: Array.from(byType.entries()).sort((a, b) => b[1].bytes - a[1].bytes),
      exactDuplicates,
      largestFiles,
    };
  }, [permittedResources]);

  // Create Folder (supports nested parentFolderId)
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || !folderName.trim()) return;
    setSavingFolder(true);
    try {
      const targetCls = classes.find((c) => c.id === folderClassId);
      const validParent =
        folderParentId && folderParentId !== 'root' && visibleFolders.some((f) => f.id === folderParentId)
          ? folderParentId
          : undefined;
      const id = await createRecord('driveFolders', {
        name: folderName.trim().slice(0, 140),
        ...(validParent ? { parentFolderId: validParent } : {}),
        classId: targetCls?.id || 'school_general',
        className: targetCls?.name || 'All School',
        subject: folderSubject.trim() || 'General',
        term: folderTerm.trim() || 'Term 3',
        visibility: folderVisibility,
        description: folderDesc.trim().slice(0, 800),
        ownerId: user.uid,
        ownerName: user.displayName,
      });
      if (validParent) {
        setExpandedFolders((prev) => ({ ...prev, [validParent]: true }));
      }
      setFolderName('');
      setFolderDesc('');
      setShowFolderForm(false);
      setActiveFolderId(id);
      setResFolderId(id);
      notify('Folder created in Hope Drive.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create folder.', 'error');
    } finally {
      setSavingFolder(false);
    }
  };

  // Create Blank Document / Code File and open directly in Live Editor
  const handleCreateBlankFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || !blankTitle.trim()) return;
    setCreatingBlank(true);
    try {
      const rawName = blankTitle.trim().replace(/\.[^.]+$/, '');
      const fileName =
        blankExt === 'form' ? `${rawName}.form.json`.slice(0, 160) : `${rawName}.${blankExt}`.slice(0, 160);
      const spec = mimeForBlankTemplate(blankExt);
      const buffer = new TextEncoder().encode(spec.template).buffer;
      const contentHash = await computeSha256Hex(buffer);
      const localBlobKey = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      await saveBlobToVault({
        key: localBlobKey,
        name: fileName,
        mimeType: spec.mime,
        sizeBytes: buffer.byteLength,
        contentHash,
        buffer,
        textPreview: spec.template.slice(0, 4000),
      });

      const targetCls = classes.find((c) => c.id === blankClassId);
      const chosenFolderId =
        activeFolderId !== 'all' && visibleFolders.some((f) => f.id === activeFolderId)
          ? activeFolderId
          : 'root';
      const safeUrl = buildSafeInlineDataUrl(spec.template, spec.mime);
      const sizeLabel = formatBytesLabel(buffer.byteLength);

      const newId = await createRecord('driveResources', {
        folderId: chosenFolderId,
        classId: targetCls?.id || 'school_general',
        className: targetCls?.name || 'All School',
        title: fileName,
        fileType: spec.fileType,
        mimeType: spec.mime,
        ...(safeUrl ? { url: safeUrl } : {}),
        localBlobKey,
        contentHash,
        sizeBytes: buffer.byteLength,
        sizeLabel,
        summaryNotes: spec.template.slice(0, 4900),
        visibility: blankVisibility,
        ownerId: user.uid,
        ownerName: user.displayName,
      });

      await refreshVaultStats();
      setBlankTitle('');
      setShowBlankDocModal(false);
      notify(`Created "${fileName}" — opening Live Editor.`, 'success');

      openBuiltinViewer(
        {
          id: newId,
          folderId: chosenFolderId,
          classId: targetCls?.id || 'school_general',
          className: targetCls?.name || 'All School',
          title: fileName,
          fileType: spec.fileType,
          mimeType: spec.mime,
          url: safeUrl || '',
          localBlobKey,
          contentHash,
          sizeBytes: buffer.byteLength,
          sizeLabel,
          summaryNotes: spec.template.slice(0, 4900),
          visibility: blankVisibility,
          ownerId: user.uid,
          ownerName: user.displayName,
        },
        'edit'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create document.', 'error');
    } finally {
      setCreatingBlank(false);
    }
  };

  // Hope Drive AI Resource Builder (Study Guide, Fillable Form, Staff Lesson Plan)
  const handleBuildAiResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!builderTopic.trim()) return;
    if (builderKind === 'lesson_plan' && !isStaff) {
      notify('Only Teachers and Administrators can generate formal Lesson Plans.', 'error');
      return;
    }
    setBuilderBusy(true);
    try {
      const resp = await callServerAI<{
        resource: {
          title: string;
          fileName: string;
          fileType: DriveFileType;
          mimeType: string;
          content: string;
          summaryNotes: string;
        };
      }>('/api/ai/hope-drive', {
        action: 'build_resource',
        builderKind,
        topic: builderTopic.trim(),
        subject: builderSubject.trim() || 'General',
        gradeLevel: builderGrade.trim() || 'Secondary (S1-S6)',
        itemCount: builderCount,
        instructions: builderInstructions.trim(),
      });

      const built = resp.resource;
      if (!built?.content || !built?.fileName) {
        throw new Error('AI Builder returned an empty resource.');
      }

      const buffer = new TextEncoder().encode(built.content).buffer;
      const contentHash = await computeSha256Hex(buffer);
      const localBlobKey = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const sizeLabel = formatBytesLabel(buffer.byteLength);
      const safeUrl = buildSafeInlineDataUrl(built.content, built.mimeType);

      await saveBlobToVault({
        key: localBlobKey,
        name: built.fileName,
        mimeType: built.mimeType,
        sizeBytes: buffer.byteLength,
        contentHash,
        buffer,
        textPreview: built.content.slice(0, 4000),
      });

      const targetCls = classes.find((c) => c.id === builderClassId);
      const chosenFolderId =
        activeFolderId !== 'all' && visibleFolders.some((f) => f.id === activeFolderId)
          ? activeFolderId
          : 'root';

      let viewerItem: DriveResource;
      if (isStaff) {
        const newId = await createRecord('driveResources', {
          folderId: chosenFolderId,
          classId: targetCls?.id || 'school_general',
          className: targetCls?.name || 'All School',
          title: built.fileName.slice(0, 160),
          fileType: built.fileType,
          mimeType: built.mimeType,
          ...(safeUrl ? { url: safeUrl } : {}),
          localBlobKey,
          contentHash,
          sizeBytes: buffer.byteLength,
          sizeLabel,
          summaryNotes: built.summaryNotes.slice(0, 4900),
          visibility: builderVisibility,
          ownerId: user.uid,
          ownerName: user.displayName,
        });
        viewerItem = {
          id: newId,
          folderId: chosenFolderId,
          classId: targetCls?.id || 'school_general',
          className: targetCls?.name || 'All School',
          title: built.fileName.slice(0, 160),
          fileType: built.fileType,
          mimeType: built.mimeType,
          url: safeUrl || '',
          localBlobKey,
          contentHash,
          sizeBytes: buffer.byteLength,
          sizeLabel,
          summaryNotes: built.summaryNotes.slice(0, 4900),
          visibility: builderVisibility,
          ownerId: user.uid,
          ownerName: user.displayName,
        };
      } else {
        const savedId = await createRecord('driveSavedCopies', {
          ownerId: user.uid,
          ownerName: user.displayName,
          sourceNetworkId: 'hope_ai_builder',
          sourceNetworkName: 'Hope AI Builder',
          sourceItemId: `ai_${Date.now().toString(36)}`,
          title: built.fileName.slice(0, 160),
          fileType: built.fileType,
          mimeType: built.mimeType,
          ...(safeUrl ? { url: safeUrl } : {}),
          localBlobKey,
          contentHash,
          sizeBytes: buffer.byteLength,
          sizeLabel,
          summaryNotes: built.summaryNotes.slice(0, 4900),
          offlinePinned: true,
        });
        viewerItem = {
          id: savedId,
          folderId: 'root',
          classId: targetCls?.id || 'school_general',
          className: 'My Saved Vault',
          title: built.fileName.slice(0, 160),
          fileType: built.fileType,
          mimeType: built.mimeType,
          url: safeUrl || '',
          localBlobKey,
          contentHash,
          sizeBytes: buffer.byteLength,
          sizeLabel,
          summaryNotes: built.summaryNotes.slice(0, 4900),
          visibility: 'CLASS',
          ownerId: user.uid,
          ownerName: user.displayName,
        };
      }

      await refreshVaultStats();
      setBuilderTopic('');
      setBuilderInstructions('');
      setShowAiBuilder(false);
      notify(
        isStaff
          ? `Generated "${built.fileName}" and published to Hope Drive.`
          : `Generated "${built.fileName}" and saved to your personal Vault.`,
        'success'
      );
      openBuiltinViewer(viewerItem, 'preview');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to build AI resource.', 'error');
    } finally {
      setBuilderBusy(false);
    }
  };

  // Google Drive / Sheets / Slides Picker Import
  const handlePickFromGoogleDrive = async (
    mode: 'all' | 'sheets' | 'slides' = 'all'
  ) => {
    if (!isStaff) {
      notify('Only Teachers and Administrators can import Google Drive files into Hope Drive.', 'info');
      return;
    }
    try {
      const picked = await openGoogleDrivePicker(mode);
      if (picked) {
        setResTitle(picked.name);
        setResUrl(picked.url || '');
        setResDriveFileId(picked.id);
        setResLocalBlobKey('');
        setResMimeType(picked.mimeType);
        const mime = picked.mimeType.toLowerCase();
        if (mime.includes('spreadsheet') || mime.includes('csv') || mode === 'sheets') setResFileType('CSV');
        else if (mime.includes('presentation') || mode === 'slides') setResFileType('SLIDE');
        else if (mime.includes('html')) setResFileType('HTML');
        else if (mime.includes('document')) setResFileType('DOC');
        else if (mime.includes('video/')) setResFileType('VIDEO');
        else if (mime.includes('image/')) setResFileType('IMAGE');
        else setResFileType('PDF');
        setResFolderId(activeFolderId !== 'all' ? activeFolderId : 'root');
        setShowResourceForm(true);
        notify(`Attached "${picked.name}" from Google Workspace. Review details to publish.`, 'success');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not open Google Drive Picker.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes(mode === 'sheets' ? 'sheets' : mode === 'slides' ? 'slides' : 'picker_drive');
          notify('Google Drive connected. Click again to pick your file.', 'info');
        } catch (e: unknown) {
          notify(e instanceof Error ? e.message : 'Drive consent cancelled.', 'error');
        }
      } else {
        notify(msg, 'error');
      }
    }
  };

  const handleExportAiSlideDeck = () => {
    const topic = builderTopic.trim() || 'Lesson Overview';
    const subject = builderSubject.trim() || 'General Studies';
    const level = builderGrade.trim() || 'Secondary';
    askConfirm({
      title: 'Export Topic to Google Slides',
      description: `Create a live Google Slides deck for "${topic}" (${subject}) in your Google Drive?`,
      confirmLabel: 'Create Google Slides',
      onConfirm: async () => {
        setExportingSlides(true);
        setLastSlideDeckUrl(null);
        try {
          let outlinePoints: string[] = [
            `Learning objectives and core concepts for ${topic}`,
            `Key formulas, definitions, and terminology in ${subject}`,
            builderInstructions.trim() || `Worked classroom examples (${level})`,
            'Discussion questions & formative comprehension check',
          ];
          try {
            const aiRes = await callServerAI<{
              reply?: { summary?: string; keyPoints?: string[]; studyTip?: string };
            }>('/api/ai/hope-drive', {
              action: 'summarize_qa',
              fileTitle: `${topic} (${subject})`,
              fileType: 'SLIDE',
              question: `Generate 4 concise teaching slide talking points for "${topic}" (${subject}, ${level}). ${builderInstructions.trim()}`,
              fileContent: `Topic: ${topic}\nSubject: ${subject}\nLevel: ${level}\nNotes: ${builderInstructions.trim()}`,
            });
            if (Array.isArray(aiRes.reply?.keyPoints) && aiRes.reply.keyPoints.length >= 2) {
              outlinePoints = aiRes.reply.keyPoints.slice(0, 5);
            }
          } catch {
            // Fall back to deterministic structured slide outline
          }

          const slidesSpec = [
            {
              title: `${topic} · Overview`,
              body: `${subject} (${level})\n\n${outlinePoints[0] || ''}`,
            },
            ...outlinePoints.slice(1).map((pt, idx) => ({
              title: `${topic} · Part ${idx + 2}`,
              body: `• ${pt}`,
            })),
            {
              title: 'Class Activity & Review',
              body: `1. Summarize key takeaway from ${topic}\n2. Complete class check-in quiz\n3. Prepare questions for next lesson`,
            },
          ];

          let deck;
          try {
            deck = await createGooglePresentation({
              title: `${topic} — ${subject}`,
              slides: slidesSpec,
            });
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('slides');
              deck = await createGooglePresentation({
                title: `${topic} — ${subject}`,
                slides: slidesSpec,
              });
            } else {
              throw err;
            }
          }
          setLastSlideDeckUrl(deck.url);
          notify(`Created Google Slides "${deck.title}" (${deck.slideCount} slides).`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to export Google Slides deck.', 'error');
        } finally {
          setExportingSlides(false);
        }
      },
    });
  };

  const applyUploadedFileToResourceForm = (item: AttachedUploadItem | null) => {
    setAttachedUpload(item);
    if (!item) return;
    setResTitle(item.name.slice(0, 160));
    setResFileType(item.fileType);
    setResMimeType(item.mimeType.slice(0, 140));
    setResSizeBytes(item.sizeBytes || 0);
    setResSizeLabel(item.sizeLabel.slice(0, 40));
    setResUrl(item.url || '');
    setResDriveFileId(item.driveFileId || '');
    setResLocalBlobKey(item.localBlobKey || '');
    setResContentHash(item.contentHash || '');
    setResFolderId(activeFolderId !== 'all' ? activeFolderId : 'root');
    if (item.textContent) {
      setResSummary(item.textContent.slice(0, 4800));
    }
    setShowResourceForm(true);
  };

  // Multi-file or single-file upload
  const handleFilesDroppedOrPicked = async (files: FileList | File[]) => {
    if (!isStaff) {
      notify('Students have read, preview, download, and Hope AI access only.', 'error');
      return;
    }
    const list = Array.from(files);
    if (list.length === 0) return;

    if (list.length === 1) {
      try {
        const processed = await processDeviceFile(list[0], {
          preferDriveWhenLarge: true,
          storeInLocalVault: true,
          maxTextChars: 4800,
        });
        applyUploadedFileToResourceForm(processed);
        await refreshVaultStats();
        notify(`Loaded "${processed.name}" (${processed.sizeLabel}) into local vault.`, 'success');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Unable to read file.', 'error');
      }
      return;
    }

    setBatchUploading(true);
    let okCount = 0;
    const targetCls = classes.find((c) => c.id === resClassId);
    const chosenFolderId =
      activeFolderId !== 'all' && folders.some((f) => f.id === activeFolderId) ? activeFolderId : 'root';

    try {
      for (const f of list.slice(0, 12)) {
        try {
          const processed = await processDeviceFile(f, {
            preferDriveWhenLarge: true,
            storeInLocalVault: true,
            maxTextChars: 4800,
          });
          await createRecord('driveResources', {
            folderId: chosenFolderId,
            classId: targetCls?.id || 'school_general',
            className: targetCls?.name || 'All School',
            title: processed.name.slice(0, 160),
            fileType: processed.fileType,
            mimeType: processed.mimeType.slice(0, 140),
            url: processed.url || '',
            driveFileId: processed.driveFileId || '',
            localBlobKey: processed.localBlobKey || '',
            contentHash: processed.contentHash || '',
            sizeBytes: processed.sizeBytes || 0,
            sizeLabel: processed.sizeLabel.slice(0, 40),
            summaryNotes: (processed.textContent || `Uploaded ${processed.fileType} resource.`).slice(0, 4800),
            visibility: resVisibility,
            ownerId: user.uid,
            ownerName: user.displayName,
          });
          okCount += 1;
        } catch {
          // Continue other files
        }
      }
      await refreshVaultStats();
      notify(`Published ${okCount} of ${list.length} files to Hope Drive.`, okCount > 0 ? 'success' : 'error');
    } finally {
      setBatchUploading(false);
    }
  };

  const handleInsertMediaIntoDoc = async (file: File, kind: 'image' | 'video') => {
    try {
      const processed = await processDeviceFile(file, {
        preferDriveWhenLarge: false,
        storeInLocalVault: true,
        maxTextChars: 4800,
      });
      const src = processed.dataUrl || processed.url || '';
      if (!src) {
        notify(
          kind === 'image'
            ? 'Image was too large to inline safely; try a smaller PNG/JPG/WebP.'
            : 'Video exceeds inline preview size (keep under 175 KB for doc embed, or upload directly as a standalone VIDEO file).',
          'info'
        );
        return;
      }
      const snippet =
        kind === 'image'
          ? `\n<figure><img src="${src}" alt="${processed.name.replace(/"/g, '&quot;')}" /></figure>\n`
          : `\n<video controls playsinline src="${src}"></video>\n`;
      setResSummary((prev) => (prev ? `${prev}\n${snippet}` : snippet.trim()));
      if (!resMimeType && (resFileType === 'DOC' || resFileType === 'HTML')) {
        setResMimeType('text/html');
      }
      notify(`Inserted ${kind} "${processed.name}" into document content.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : `Unable to insert ${kind}.`, 'error');
    }
  };

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || !resTitle.trim()) return;
    setSavingResource(true);
    try {
      const targetCls = classes.find((c) => c.id === resClassId);
      const chosenFolderId =
        resFolderId && resFolderId !== 'root' && folders.some((f) => f.id === resFolderId)
          ? resFolderId
          : activeFolderId !== 'all' && folders.some((f) => f.id === activeFolderId)
          ? activeFolderId
          : 'root';

      let finalSummary = resSummary.trim();
      let finalBlobKey = resLocalBlobKey;
      let finalMime = resMimeType;
      let finalContentHash = resContentHash;
      let finalSizeBytes = resSizeBytes;
      let finalSizeLabel = resSizeLabel.trim() || '1.0 MB';
      let finalUrl = resUrl.trim();

      const isAuthoredSlideDeck =
        resFileType === 'SLIDE' &&
        !finalBlobKey &&
        finalSummary.length > 0;

      if (isAuthoredSlideDeck) {
        const parsedSlides = parseHopeDriveSlideDeck(finalSummary, resTitle.trim() || 'Slide Deck');
        const deckJson = serializeHopeDriveSlideDeck(parsedSlides);
        const buf = new TextEncoder().encode(deckJson).buffer;
        finalContentHash = await computeSha256Hex(buf);
        finalBlobKey = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        finalMime = 'application/json';
        finalSizeBytes = buf.byteLength;
        finalSizeLabel = formatBytesLabel(buf.byteLength);
        const readableDeckSummary = parsedSlides
          .map(
            (s) =>
              `Slide ${s.slideNumber}: ${s.title}${s.bullets.length ? ` — ${s.bullets.slice(0, 2).join('; ')}` : ''}`
          )
          .join('\n')
          .slice(0, 4800);
        await saveBlobToVault({
          key: finalBlobKey,
          name: resTitle.trim().slice(0, 160),
          mimeType: 'application/json',
          sizeBytes: buf.byteLength,
          contentHash: finalContentHash,
          buffer: buf,
          textPreview: readableDeckSummary,
        });
        if (!finalUrl) {
          finalUrl = buildSafeInlineDataUrl(deckJson, 'application/json') || '';
        }
        finalSummary = readableDeckSummary;
      }

      const hasRichDocLayout =
        (resFileType === 'DOC' || resFileType === 'HTML') &&
        (resPageBg !== '#FFFFFF' || /<(img|video|figure|div|article)\b/i.test(finalSummary)) &&
        !finalBlobKey;

      if (hasRichDocLayout && finalSummary) {
        const htmlDoc =
          resPageBg !== '#FFFFFF' && !finalSummary.toLowerCase().includes('<body')
            ? `<!doctype html><html><body style="background-color:${resPageBg};padding:24px;">${finalSummary}</body></html>`
            : finalSummary;
        const buf = new TextEncoder().encode(htmlDoc).buffer;
        finalContentHash = await computeSha256Hex(buf);
        finalBlobKey = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        finalMime = 'text/html';
        finalSizeBytes = buf.byteLength;
        finalSizeLabel = formatBytesLabel(buf.byteLength);
        await saveBlobToVault({
          key: finalBlobKey,
          name: resTitle.trim().slice(0, 160),
          mimeType: 'text/html',
          sizeBytes: buf.byteLength,
          contentHash: finalContentHash,
          buffer: buf,
          textPreview: finalSummary.slice(0, 3500),
        });
        finalSummary = finalSummary.replace(/data:[^"'\s)]+/gi, '[embedded media]').slice(0, 4800);
      }

      await createRecord('driveResources', {
        folderId: chosenFolderId,
        classId: targetCls?.id || 'school_general',
        className: targetCls?.name || 'All School',
        title: resTitle.trim().slice(0, 160),
        fileType: resFileType,
        ...(finalMime ? { mimeType: finalMime.slice(0, 140) } : {}),
        url: finalUrl,
        driveFileId: resDriveFileId.trim(),
        ...(finalBlobKey ? { localBlobKey: finalBlobKey } : {}),
        ...(finalContentHash ? { contentHash: finalContentHash } : {}),
        ...(finalSizeBytes > 0 ? { sizeBytes: finalSizeBytes } : {}),
        sizeLabel: finalSizeLabel,
        summaryNotes: finalSummary.slice(0, 4900),
        visibility: resVisibility,
        ownerId: user.uid,
        ownerName: user.displayName,
      });

      setResTitle('');
      setResUrl('');
      setResDriveFileId('');
      setResLocalBlobKey('');
      setResContentHash('');
      setResSizeBytes(0);
      setResMimeType('');
      setResSummary('');
      setResPageBg('#FFFFFF');
      setAttachedUpload(null);
      setShowResourceForm(false);
      await refreshVaultStats();
      notify('Published resource to Hope Drive.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to publish resource.', 'error');
    } finally {
      setSavingResource(false);
    }
  };

  // Full-Screen Studio Viewer opener
  const openBuiltinViewer = (resItem: DriveResource, initialMode: 'preview' | 'edit' = 'preview') => {
    setViewerInitialMode(initialMode);
    setViewerResource(resItem);
  };

  // Download single file
  const handleDownloadResource = async (resItem: DriveResource) => {
    try {
      const vaultRec = resItem.localBlobKey ? await getBlobFromVault(resItem.localBlobKey) : null;
      if (vaultRec?.buffer) {
        const blob = new Blob([vaultRec.buffer], { type: vaultRec.mimeType || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = resItem.title;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify(`Downloaded "${resItem.title}".`, 'success');
        return;
      }
      if (resItem.url && (resItem.url.startsWith('data:') || resItem.url.startsWith('http'))) {
        const a = document.createElement('a');
        a.href = resItem.url;
        a.target = '_blank';
        a.rel = 'noreferrer';
        if (resItem.url.startsWith('data:')) a.download = resItem.title;
        a.click();
        return;
      }
      if (resItem.summaryNotes) {
        const blob = new Blob([resItem.summaryNotes], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = resItem.title.includes('.') ? resItem.title : `${resItem.title}.txt`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      notify('No downloadable file payload attached to this entry.', 'info');
    } catch {
      notify('Unable to download this resource.', 'error');
    }
  };

  // Save Live Editor edits to IndexedDB Vault + Firestore (Campus Catalog files only)
  const viewerCanEditInCatalog = Boolean(
    isStaff && viewerResource && resources.some((r) => r.id === viewerResource.id)
  );
  const handleSaveTextEditForStudio = async (targetRes: DriveResource, newText: string) => {
    const encoded = new TextEncoder().encode(newText);
    const buffer = encoded.buffer;
    const contentHash = await computeSha256Hex(buffer);
    const blobKey =
      targetRes.localBlobKey ||
      `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const isStructuredSlideDeck =
      targetRes.fileType === 'SLIDE' &&
      newText.trim().startsWith('{') &&
      newText.includes('edupulse-slide-deck');
    const mime = isStructuredSlideDeck
      ? 'application/json'
      : targetRes.mimeType ||
        (targetRes.fileType === 'HTML'
          ? 'text/html'
          : targetRes.fileType === 'CSV'
          ? 'text/csv'
          : 'text/plain');
    const sizeBytes = buffer.byteLength;
    const sizeLabel = formatBytesLabel(sizeBytes);

    let cleanNotes = newText.slice(0, 4900);
    if (isStructuredSlideDeck) {
      const parsedSlides = parseHopeDriveSlideDeck(newText, targetRes.title);
      cleanNotes = parsedSlides
        .map(
          (s) =>
            `Slide ${s.slideNumber}: ${s.title}${
              s.mediaItems?.length ? ` (${s.mediaItems.length} media)` : ''
            }`
        )
        .join('\n')
        .slice(0, 4900);
    }

    await saveBlobToVault({
      key: blobKey,
      name: targetRes.title,
      mimeType: mime,
      sizeBytes,
      contentHash,
      buffer,
      textPreview: cleanNotes,
    });

    const keepExternalUrl = Boolean(targetRes.url && /^https?:\/\//i.test(targetRes.url));
    const safeUrl = keepExternalUrl ? undefined : buildSafeInlineDataUrl(newText, mime);
    await updateRecord('driveResources', targetRes.id, {
      localBlobKey: blobKey,
      contentHash,
      sizeBytes,
      sizeLabel,
      summaryNotes: cleanNotes,
      ...(isStructuredSlideDeck ? { mimeType: 'application/json' } : {}),
      ...(safeUrl ? { url: safeUrl } : {}),
    });

    setViewerResource((prev) =>
      prev && prev.id === targetRes.id
        ? {
            ...prev,
            localBlobKey: blobKey,
            contentHash,
            sizeBytes,
            sizeLabel,
            summaryNotes: cleanNotes,
            ...(isStructuredSlideDeck ? { mimeType: 'application/json' } : {}),
            ...(safeUrl ? { url: safeUrl } : {}),
          }
        : prev
    );
    await refreshVaultStats();
    notify(`Saved edits (${sizeLabel} · SHA-256 ${contentHash.slice(0, 8)}…).`, 'success');
    return { localBlobKey: blobKey, contentHash, sizeBytes, sizeLabel };
  };

  // Save Copy of currently open resource to Google Drive (with explicit confirmation)
  const handleSaveCopyToGoogleDrive = () => {
    if (!viewerResource) return;
    askConfirm({
      title: 'Save Copy to Google Drive',
      description: `Upload a copy of "${viewerResource.title}" to your personal Google Drive?`,
      confirmLabel: 'Upload to Drive',
      onConfirm: async () => {
        setExportingToGDrive(true);
        try {
          const vaultRec = viewerResource.localBlobKey
            ? await getBlobFromVault(viewerResource.localBlobKey)
            : null;
          const mime = viewerResource.mimeType || vaultRec?.mimeType || 'text/plain';
          const contentPayload: BlobPart =
            vaultRec?.buffer ||
            (viewerResource.url?.startsWith('data:') ? dataUrlToArrayBuffer(viewerResource.url) : null) ||
            viewerResource.summaryNotes ||
            viewerResource.title;
          const file = new File([contentPayload], viewerResource.title, { type: mime });
          const uploaded = await uploadBinaryToGoogleDrive(file);
          if (isStaff && (user.role === 'ADMINISTRATOR' || viewerResource.ownerId === user.uid)) {
            await updateRecord('driveResources', viewerResource.id, {
              driveFileId: uploaded.id,
              ...(uploaded.webViewLink && viewerResource.url === '' ? { url: uploaded.webViewLink } : {}),
            }).catch(() => {});
          }
          notify(`Saved "${uploaded.name}" to your Google Drive.`, 'success');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Google Drive upload failed.';
          if (msg === 'WORKSPACE_AUTH_REQUIRED') {
            try {
              await connectWorkspaceScopes('picker_drive');
              notify('Google Drive authorized. Click Save to Drive again.', 'info');
            } catch {
              notify('Google Drive permission cancelled.', 'info');
            }
          } else {
            notify(msg, 'error');
          }
        } finally {
          setExportingToGDrive(false);
        }
      },
    });
  };

  // Export selected files as ZIP
  const handleExportSelectedZip = async () => {
    const selected = permittedResources.filter((r) => selectedIds.includes(r.id));
    if (selected.length === 0) return;
    try {
      const entries: Array<{ name: string; content: ArrayBuffer | string }> = [];
      for (const item of selected) {
        const vaultRec = item.localBlobKey ? await getBlobFromVault(item.localBlobKey) : null;
        if (vaultRec?.buffer) {
          entries.push({ name: item.title, content: vaultRec.buffer });
        } else if (item.summaryNotes) {
          entries.push({
            name: item.title.includes('.') ? item.title : `${item.title}.txt`,
            content: item.summaryNotes,
          });
        }
      }
      if (entries.length === 0) {
        notify('Selected items are cloud links without local payloads to compress.', 'info');
        return;
      }
      const zipBlob = await createZipBundleFromEntries(entries);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hope-drive-bundle-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(`Exported ${entries.length} files into a ZIP archive.`, 'success');
    } catch {
      notify('Unable to bundle selected files into ZIP.', 'error');
    }
  };

  const handleExtractZipEntry = async (buffer: ArrayBuffer, entryPath: string) => {
    const blob = await extractZipEntryBlob(buffer, entryPath);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entryPath.split('/').pop() || 'extracted_file';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Batch Move Selected Files to Folder (Staff)
  const handleBatchMoveSelected = async () => {
    if (!isStaff || selectedIds.length === 0) return;
    const targetFolder = batchMoveFolderId === 'root' ? 'root' : batchMoveFolderId;
    let moved = 0;
    for (const id of selectedIds) {
      const target = resources.find((r) => r.id === id);
      if (target && (user.role === 'ADMINISTRATOR' || target.ownerId === user.uid)) {
        await updateRecord('driveResources', id, { folderId: targetFolder })
          .then(() => {
            moved += 1;
          })
          .catch(() => {});
      }
    }
    setSelectedIds([]);
    notify(`Moved ${moved} file(s).`, 'success');
  };

  // Hope AI Lab Actions
  const catalogPayloadForAI = useMemo(
    () =>
      permittedResources.slice(0, 80).map((r) => ({
        id: r.id,
        title: r.title,
        fileType: r.fileType,
        className: r.className || 'All School',
        sizeLabel: r.sizeLabel,
        summaryNotes: aiConsentEnabled ? (r.summaryNotes || '').slice(0, 220) : '',
        contentHash: r.contentHash || '',
      })),
    [permittedResources, aiConsentEnabled]
  );

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticQuery.trim()) return;
    if (catalogPayloadForAI.length === 0) {
      setSemanticMatches([]);
      setSemanticNotice('No permitted files in this drive catalog yet to search.');
      return;
    }
    setSemanticBusy(true);
    setSemanticNotice(null);
    try {
      const data = await callServerAI<{ matches?: SemanticMatch[] }>(
        '/api/ai/hope-drive',
        {
          action: 'semantic_search',
          query: semanticQuery.trim(),
          items: catalogPayloadForAI,
        },
        { suppressGlobalVideo: true, cacheTtlMs: 45_000 }
      );
      const found = Array.isArray(data.matches) ? data.matches : [];
      setSemanticMatches(found);
      if (found.length === 0) {
        setSemanticNotice(`No files matched "${semanticQuery.trim()}". Try broader keywords or toggle indexing consent.`);
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Semantic search failed.', 'error');
    } finally {
      setSemanticBusy(false);
    }
  };

  const handleRunSmartTidy = async () => {
    if (!isStaff) return;
    if (catalogPayloadForAI.length < 2) {
      setTidyClusters([]);
      setTidyNotice('Add at least 2 files to Hope Drive before running Smart Tidy clustering.');
      return;
    }
    setTidyBusy(true);
    setTidyNotice(null);
    try {
      const data = await callServerAI<{ clusters?: TidyCluster[] }>(
        '/api/ai/hope-drive',
        {
          action: 'smart_tidy',
          items: catalogPayloadForAI,
        },
        { suppressGlobalVideo: true, cacheTtlMs: 45_000 }
      );
      const clusters = Array.isArray(data.clusters) ? data.clusters : [];
      setTidyClusters(clusters);
      if (clusters.length === 0) {
        setTidyNotice('Your current files are already well organized across folders.');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Smart Tidy scan failed.', 'error');
    } finally {
      setTidyBusy(false);
    }
  };

  const handleApplyTidyCluster = async (cluster: TidyCluster) => {
    if (!isStaff || cluster.itemIds.length === 0) return;
    try {
      const folderId = await createRecord('driveFolders', {
        name: cluster.folderName.slice(0, 120),
        classId: selectedClassId || classes[0]?.id || 'school_general',
        className: classes.find((c) => c.id === selectedClassId)?.name || 'All School',
        subject: cluster.subject.slice(0, 60) || 'General',
        term: 'Term 3',
        visibility: 'CLASS',
        description: cluster.reason.slice(0, 400),
        ownerId: user.uid,
        ownerName: user.displayName,
      });
      for (const id of cluster.itemIds) {
        const resObj = resources.find((r) => r.id === id);
        if (resObj && (user.role === 'ADMINISTRATOR' || resObj.ownerId === user.uid)) {
          await updateRecord('driveResources', id, { folderId }).catch(() => {});
        }
      }
      setTidyClusters((prev) => prev.filter((c) => c.folderName !== cluster.folderName));
      notify(`Created "${cluster.folderName}" and organized ${cluster.itemIds.length} files.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to apply cluster.', 'error');
    }
  };

  const handleRunBatchRename = async () => {
    if (!isStaff) return;
    if (catalogPayloadForAI.length === 0) {
      setRenameSuggestions([]);
      setRenameNotice('Upload at least 1 file before scanning for academic filename improvements.');
      return;
    }
    setRenameBusy(true);
    setRenameNotice(null);
    try {
      const data = await callServerAI<{ suggestions?: RenameSuggestion[] }>(
        '/api/ai/hope-drive',
        {
          action: 'batch_rename',
          items: catalogPayloadForAI,
        },
        { suppressGlobalVideo: true, cacheTtlMs: 45_000 }
      );
      const suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
      setRenameSuggestions(suggestions);
      if (suggestions.length === 0) {
        setRenameNotice('All filenames already follow clear academic naming conventions.');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Batch AI rename scan failed.', 'error');
    } finally {
      setRenameBusy(false);
    }
  };

  const handleApplyAllRenames = async () => {
    if (!isStaff || renameSuggestions.length === 0) return;
    let applied = 0;
    for (const s of renameSuggestions) {
      const target = resources.find((r) => r.id === s.id);
      if (target && (user.role === 'ADMINISTRATOR' || target.ownerId === user.uid)) {
        await updateRecord('driveResources', s.id, { title: s.suggestedTitle.slice(0, 160) })
          .then(() => {
            applied += 1;
          })
          .catch(() => {});
      }
    }
    setRenameSuggestions([]);
    notify(`Applied ${applied} clean academic filenames.`, 'success');
  };

  const handleRunDuplicateScan = async () => {
    if (catalogPayloadForAI.length < 2) {
      setDupGroups([]);
      setDupNotice('Upload at least 2 files to compare near-duplicate resources.');
      return;
    }
    setDupBusy(true);
    setDupNotice(null);
    try {
      const data = await callServerAI<{ groups?: DuplicateGroup[] }>(
        '/api/ai/hope-drive',
        {
          action: 'duplicate_scan',
          items: catalogPayloadForAI,
        },
        { suppressGlobalVideo: true, cacheTtlMs: 45_000 }
      );
      const groups = Array.isArray(data.groups) ? data.groups : [];
      setDupGroups(groups);
      if (groups.length === 0) {
        setDupNotice('No AI near-duplicate files detected across your visible Hope Drive catalog.');
      } else {
        notify(`Found ${groups.length} near-duplicate group(s) for review.`, 'info');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Duplicate scan failed.';
      setDupNotice(msg);
      notify(msg, 'error');
    } finally {
      setDupBusy(false);
    }
  };

  const handleCleanDuplicateGroup = (group: DuplicateGroup) => {
    if (!isStaff || group.duplicateIds.length < 2) return;
    const removable = group.duplicateIds
      .slice(1)
      .map((id) => resources.find((r) => r.id === id))
      .filter((r): r is DriveResource =>
        Boolean(r && (user.role === 'ADMINISTRATOR' || r.ownerId === user.uid))
      );
    if (removable.length === 0) {
      notify('No removable owned duplicate copies were found in this group.', 'info');
      return;
    }
    askConfirm({
      title: 'Clean Duplicate Group',
      description: `Keep the primary file in "${group.label}" and permanently remove ${removable.length} redundant copy/copies?`,
      confirmLabel: 'Remove Duplicates',
      variant: 'danger',
      onConfirm: async () => {
        let removed = 0;
        for (const copy of removable) {
          if (copy.localBlobKey) await deleteBlobFromVault(copy.localBlobKey);
          await deleteRecord('driveResources', copy.id)
            .then(() => {
              removed += 1;
            })
            .catch(() => {});
        }
        setDupGroups((prev) => prev.filter((g) => g.label !== group.label));
        await refreshVaultStats();
        notify(`Kept primary copy and removed ${removed} duplicate file(s).`, 'success');
      },
    });
  };

  // Share / Visibility / Delete
  const handleShareToClassChat = async (resItem: DriveResource) => {
    if (!isStaff) return;
    try {
      const isStaffOnly = resItem.visibility === 'STAFF';
      const channelId = isStaffOnly
        ? 'staff_lounge'
        : resItem.classId && resItem.classId !== 'school_general'
        ? resItem.classId
        : 'campus_general';
      const channelName = isStaffOnly
        ? 'Faculty & Teachers Lounge'
        : resItem.className || 'Campus Common Room';
      await addDoc(collection(db, 'classMessages'), {
        channelId,
        ...(resItem.classId && !isStaffOnly ? { classId: resItem.classId } : {}),
        channelName,
        senderId: user.uid,
        senderName: user.displayName,
        senderRole: user.role,
        text: `Shared Hope Drive file: ${resItem.title} (${resItem.fileType})`,
        attachmentResourceId: resItem.id,
        attachmentTitle: resItem.title.slice(0, 160),
        attachmentFileType: resItem.fileType,
        attachmentUrl: resItem.url || '',
        createdAt: serverTimestamp(),
      });
      notify(`Shared "${resItem.title}" to ${channelName}.`, 'success');
      if (onOpenChat) onOpenChat();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to share file to Class Chat.', 'error');
    }
  };

  const handleToggleVisibility = async (resItem: DriveResource) => {
    if (!isStaff) return;
    const order: DriveResource['visibility'][] = ['CLASS', 'SCHOOL', 'STAFF'];
    const nextVis = order[(order.indexOf(resItem.visibility) + 1) % order.length];
    try {
      await updateRecord('driveResources', resItem.id, { visibility: nextVis });
      notify(`"${resItem.title}" visibility set to ${nextVis}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update visibility.', 'error');
    }
  };

  const handleDeleteResource = (resItem: DriveResource) => {
    if (!isStaff) return;
    askConfirm({
      title: 'Delete Hope Drive File',
      description: `Remove "${resItem.title}" permanently from Hope Drive?`,
      confirmLabel: 'Delete File',
      variant: 'danger',
      onConfirm: async () => {
        try {
          if (resItem.localBlobKey) await deleteBlobFromVault(resItem.localBlobKey);
          await deleteRecord('driveResources', resItem.id);
          setSelectedIds((prev) => prev.filter((id) => id !== resItem.id));
          if (viewerResource?.id === resItem.id) setViewerResource(null);
          await refreshVaultStats();
          notify('File removed from Hope Drive.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to delete file.', 'error');
        }
      },
    });
  };

  const handleDeleteFolder = (folder: DriveFolder) => {
    if (!isStaff) return;
    askConfirm({
      title: 'Delete Folder',
      description: `Remove folder "${folder.name}"? Files inside remain safely accessible under All Files.`,
      confirmLabel: 'Delete Folder',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteRecord('driveFolders', folder.id);
          if (activeFolderId === folder.id) setActiveFolderId('all');
          notify(`Deleted folder "${folder.name}".`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to delete folder.', 'error');
        }
      },
    });
  };

  const handleDeleteSelected = () => {
    if (!isStaff || selectedIds.length === 0) return;
    askConfirm({
      title: `Delete ${selectedIds.length} Selected Files`,
      description: 'Remove all selected files that you own (or all selected files for Admins)?',
      confirmLabel: 'Delete Selected',
      variant: 'danger',
      onConfirm: async () => {
        let deleted = 0;
        for (const id of selectedIds) {
          const item = resources.find((r) => r.id === id);
          if (item && (user.role === 'ADMINISTRATOR' || item.ownerId === user.uid)) {
            if (item.localBlobKey) await deleteBlobFromVault(item.localBlobKey);
            await deleteRecord('driveResources', id)
              .then(() => {
                deleted += 1;
              })
              .catch(() => {});
          }
        }
        setSelectedIds([]);
        await refreshVaultStats();
        notify(`Removed ${deleted} files from Hope Drive.`, 'success');
      },
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Recursive sidebar folder tree renderer
  const renderSidebarFolderNodes = (parentId: string, depth = 0): React.ReactNode => {
    const children = folderChildrenMap.get(parentId) || [];
    if (children.length === 0) return null;
    return children.map((folder) => {
      const subChildren = folderChildrenMap.get(folder.id) || [];
      const hasChildren = subChildren.length > 0;
      const isExpanded = Boolean(expandedFolders[folder.id]);
      const isActive = section === 'explorer' && activeFolderId === folder.id;
      const fileCount = permittedResources.filter((r) => r.folderId === folder.id).length;

      return (
        <div key={folder.id}>
          <div
            className={`group flex items-center justify-between gap-1 rounded-lg py-1.5 pr-2 text-xs transition ${
              isActive
                ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
            }`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedFolders((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }));
                }}
                aria-label={hasChildren ? `Toggle ${folder.name}` : undefined}
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 ${
                  hasChildren ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSection('explorer');
                  setActiveFolderId(folder.id);
                  if (hasChildren) {
                    setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                {isActive ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <span className="truncate">{folder.name}</span>
              </button>
            </div>
            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">{fileCount}</span>
          </div>
          {hasChildren && isExpanded && renderSidebarFolderNodes(folder.id, depth + 1)}
        </div>
      );
    });
  };

  const cloudPercent = Math.min(100, Math.round((analyzerStats.totalBytes / (500 * 1024 * 1024)) * 100));
  const vaultPercent = Math.min(100, Math.round((vaultStats.totalBytes / (150 * 1024 * 1024)) * 100));
  const isSplitOpen = Boolean(viewerResource && viewerPresentation === 'inline-split' && section === 'explorer');

  const inputCls =
    'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500';

  return (
    <div
      onDragOver={(e) => {
        if (!isStaff) return;
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={() => setDraggingOver(false)}
      onDrop={(e) => {
        if (!isStaff) return;
        e.preventDefault();
        setDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          void handleFilesDroppedOrPicked(e.dataTransfer.files);
        }
      }}
      className={`overflow-hidden rounded-2xl border bg-white text-slate-900 shadow-xs transition dark:bg-slate-900 dark:text-slate-100 ${
        draggingOver
          ? 'border-blue-600 ring-2 ring-blue-600/20'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Hidden quick multi-file + rich doc media inputs */}
      <input
        ref={quickDeviceInputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xlsx,.xls,.xlsm,.ods,.csv,.tsv,.ppt,.pptx,.html,.htm,.txt,.md,.json,.form.json,.ts,.tsx,.js,.py,.zip,.png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.m4v"
        onChange={(e) => {
          if (e.target.files) void handleFilesDroppedOrPicked(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={insertImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleInsertMediaIntoDoc(f, 'image');
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={insertVideoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleInsertMediaIntoDoc(f, 'video');
          e.target.value = '';
        }}
        className="hidden"
      />

      <div className="flex flex-col lg:flex-row">
        {/* ZONE 1: Left Directory Sidebar */}
        <aside
          className={`flex w-full shrink-0 flex-col justify-between border-b border-slate-200 bg-slate-50/75 p-3.5 dark:border-slate-800 dark:bg-slate-950/60 lg:border-b-0 lg:border-r ${
            isSplitOpen ? 'lg:w-48 xl:w-52' : 'lg:w-60 xl:w-64'
          }`}
        >
          <div className="space-y-5">
            {/* Explorer Brand Header */}
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                  <HardDrive className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
                    Hope Drive
                  </h2>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {isStaff
                      ? 'Faculty Workspace'
                      : isApprovedNetworkLead
                      ? 'Student Lead Publisher'
                      : 'Student Workspace'}
                  </p>
                </div>
              </div>
            </div>

            {/* Primary Navigation (Ordered: My Drive -> Networks -> Past Papers -> Vault -> Insights) */}
            <nav className="space-y-0.5" aria-label="Hope Drive sections">
              {(
                [
                  { id: 'explorer', label: 'My Drive', icon: HardDrive, count: permittedResources.length },
                  { id: 'networks', label: 'Networks', icon: Network, count: networkSubscriptions.length },
                  { id: 'past_papers', label: 'Past Papers', icon: BookOpen },
                  { id: 'vault', label: 'Vault', icon: BookmarkCheck, count: savedCopies.length + vaultStats.count },
                  { id: 'insights', label: 'Insights', icon: PieChart },
                ] as Array<{ id: ExplorerSection; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }>
              ).map((nav) => {
                const Icon = nav.icon;
                const active = section === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => {
                      setSection(nav.id);
                      if (nav.id === 'explorer' && activeFolderId !== 'all') {
                        setActiveFolderId('all');
                      }
                      if (nav.id === 'networks') {
                        setNetworkTab('discover');
                      }
                      if (nav.id === 'vault') {
                        setSelectedNetworkId('');
                        setNetworkTab('saved');
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                      active
                        ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <span>{nav.label}</span>
                    </span>
                    {typeof nav.count === 'number' && (
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {nav.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Subscribed Networks Quick-Jump */}
            <div className="space-y-1.5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Networks ({networkSubscriptions.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSection('networks');
                    setSelectedNetworkId('');
                    setNetworkTab('discover');
                  }}
                  className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                >
                  <KeyRound className="h-3 w-3" />
                  <span>Join Key</span>
                </button>
              </div>
              {networkSubscriptions.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSection('networks');
                    setSelectedNetworkId('');
                    setNetworkTab('discover');
                  }}
                  className="w-full rounded-lg border border-dashed border-slate-300 bg-white/70 px-2.5 py-2 text-left text-[11px] text-slate-500 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-300"
                >
                  Subscribe with a network key or browse school notes →
                </button>
              ) : (
                <div className="max-h-36 space-y-0.5 overflow-y-auto pr-0.5">
                  {networkSubscriptions.map((sub) => {
                    const isNetActive =
                      section === 'networks' && selectedNetworkId === sub.networkId;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setSection('networks');
                          setNetworkTab('discover');
                          setSelectedNetworkId(sub.networkId);
                        }}
                        className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          isNetActive
                            ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Network
                            className={`h-3 w-3 shrink-0 ${
                              isNetActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">{sub.networkName}</span>
                        </span>
                        {sub.pinnedOffline && (
                          <span className="shrink-0 font-mono text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                            OFFLINE
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collapsible Nested Folder Tree */}
            <div className="space-y-1.5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Folders ({visibleFolders.length})
                </span>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => {
                      setFolderParentId(
                        activeFolderId !== 'all' && visibleFolders.some((f) => f.id === activeFolderId)
                          ? activeFolderId
                          : 'root'
                      );
                      setShowFolderForm((v) => !v);
                    }}
                    title="Create new folder"
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSection('explorer');
                  setActiveFolderId('all');
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                  section === 'explorer' && activeFolderId === 'all'
                    ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">Root Directory</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                  {permittedResources.length}
                </span>
              </button>

              <div className="max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
                {visibleFolders.length === 0 ? (
                  <p className="px-2 py-2 text-[11px] text-slate-400 dark:text-slate-500">No folders yet.</p>
                ) : (
                  renderSidebarFolderNodes('root', 0)
                )}
              </div>
            </div>
          </div>

          {/* Bottom Storage Meters */}
          <div className="mt-6 space-y-3 border-t border-slate-200 pt-4 text-[11px] dark:border-slate-800">
            <div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span className="font-medium">Local Device Vault</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  {formatBytesLabel(vaultStats.totalBytes)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all"
                  style={{ width: `${Math.max(4, vaultPercent)}%` }}
                />
              </div>
              <div className="mt-1 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                {vaultStats.count} cached binaries · 150 MB quota
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span className="font-medium">Campus Cloud Catalog</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  {formatBytesLabel(analyzerStats.totalBytes)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${Math.max(4, cloudPercent)}%` }}
                />
              </div>
              <div className="mt-1 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                {permittedResources.length} files · 500 MB workspace
              </div>
            </div>
          </div>
        </aside>

        {/* ZONE 2: Main Content Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Breadcrumb & Action Bar */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSection('explorer');
                  setActiveFolderId('all');
                }}
                className="font-display font-bold text-slate-900 hover:text-blue-600 whitespace-nowrap dark:text-slate-100 dark:hover:text-blue-400"
              >
                {section === 'explorer'
                  ? 'My Drive'
                  : section === 'networks'
                  ? 'Networks'
                  : section === 'past_papers'
                  ? 'Past Papers'
                  : section === 'vault'
                  ? 'Vault & Saved Copies'
                  : 'Insights & Hope AI'}
              </button>
              {section === 'explorer' &&
                breadcrumbTrail.map((crumb) => (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => setActiveFolderId(crumb.id)}
                      className="truncate max-w-[160px] font-medium text-slate-700 hover:text-blue-600 dark:text-slate-300 dark:hover:text-blue-400"
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              {section === 'explorer' && (
                <span className="ml-1 whitespace-nowrap font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  · {filteredResources.length} items
                </span>
              )}
            </div>

            {/* Staff Actions OR Student Quick Actions + AI Builder */}
            {isStaff ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSection('explorer');
                    setShowAiBuilder((v) => !v);
                    setShowFolderForm(false);
                    setShowBlankDocModal(false);
                  }}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    showAiBuilder
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>AI Builder</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSection('networks');
                    setNetworkTab('studio');
                    setSelectedNetworkId('');
                  }}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Network className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Network Keys</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSection('explorer');
                    setFolderParentId(
                      activeFolderId !== 'all' && visibleFolders.some((f) => f.id === activeFolderId)
                        ? activeFolderId
                        : 'root'
                    );
                    setShowFolderForm((v) => !v);
                    setShowBlankDocModal(false);
                    setShowAiBuilder(false);
                  }}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  <span>New Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSection('explorer');
                    setShowBlankDocModal((v) => !v);
                    setShowFolderForm(false);
                    setShowAiBuilder(false);
                  }}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>New Document / Code</span>
                </button>
                <button
                  type="button"
                  disabled={batchUploading}
                  onClick={() => quickDeviceInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>{batchUploading ? 'Uploading...' : 'Upload Files'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickFromGoogleDrive('all')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <HardDrive className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Google Drive</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickFromGoogleDrive('sheets')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Sheets</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickFromGoogleDrive('slides')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Columns2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Slides</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSection('explorer');
                    setShowAiBuilder((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    showAiBuilder
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>AI Builder</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSection('networks');
                    setSelectedNetworkId('');
                    setNetworkTab('discover');
                  }}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Enter Network Key</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSection('vault');
                    setSelectedNetworkId('');
                    setNetworkTab('saved');
                  }}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <BookmarkCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Vault ({savedCopies.length})</span>
                </button>
              </div>
            )}
          </header>

          {/* Main Scrollable Viewport */}
          <div className="flex-1 space-y-4 bg-slate-50/40 p-4 sm:p-5 dark:bg-slate-950/40">
            {/* Hope Drive AI Resource Builder Panel (Available to Students & Staff; Lesson Plans Staff-Only) */}
            {showAiBuilder && (
              <form
                onSubmit={handleBuildAiResource}
                className="grid gap-3 rounded-xl border border-indigo-200 bg-white p-4 text-xs shadow-xs sm:grid-cols-3 dark:border-indigo-900/70 dark:bg-slate-900"
              >
                <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <span>Hope Drive AI Resource Builder</span>
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {isStaff
                        ? 'Generate structured Lesson Plans, Study Guides, or Fillable Quizzes straight into Hope Drive.'
                        : 'Generate personal Study Guides or interactive practice quizzes saved directly to your Device Vault.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAiBuilder(false)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Close
                  </button>
                </div>

                <select
                  aria-label="AI Resource Type"
                  value={builderKind}
                  onChange={(e) =>
                    setBuilderKind(e.target.value as 'study_doc' | 'fillable_form' | 'lesson_plan')
                  }
                  className={inputCls}
                >
                  <option value="study_doc">Study Guide (.md)</option>
                  <option value="fillable_form">Fillable Quiz / Form (.form.json)</option>
                  {isStaff && <option value="lesson_plan">Classroom Lesson Plan (.md)</option>}
                </select>

                <input
                  required
                  value={builderTopic}
                  onChange={(e) => setBuilderTopic(e.target.value)}
                  placeholder="Topic (e.g. Newton's Laws of Motion)"
                  className={`sm:col-span-2 ${inputCls}`}
                />

                <input
                  value={builderSubject}
                  onChange={(e) => setBuilderSubject(e.target.value)}
                  placeholder="Subject (e.g. Physics)"
                  className={inputCls}
                />

                <input
                  value={builderGrade}
                  onChange={(e) => setBuilderGrade(e.target.value)}
                  placeholder="Level (e.g. Senior 4)"
                  className={inputCls}
                />

                {builderKind === 'fillable_form' ? (
                  <select
                    aria-label="Number of questions"
                    value={builderCount}
                    onChange={(e) => setBuilderCount(Number(e.target.value))}
                    className={inputCls}
                  >
                    <option value={3}>3 Questions</option>
                    <option value={5}>5 Questions</option>
                    <option value={8}>8 Questions</option>
                    <option value={10}>10 Questions</option>
                  </select>
                ) : isStaff ? (
                  <select
                    aria-label="Target class"
                    value={builderClassId}
                    onChange={(e) => setBuilderClassId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="school_general">All School</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                    Saves to Personal Vault
                  </div>
                )}

                {isStaff && builderKind === 'fillable_form' && (
                  <>
                    <select
                      aria-label="Target class"
                      value={builderClassId}
                      onChange={(e) => setBuilderClassId(e.target.value)}
                      className={inputCls}
                    >
                      <option value="school_general">All School</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Visibility"
                      value={builderVisibility}
                      onChange={(e) => setBuilderVisibility(e.target.value as DriveResource['visibility'])}
                      className={inputCls}
                    >
                      <option value="CLASS">Class Students + Staff</option>
                      <option value="SCHOOL">Entire School</option>
                      <option value="STAFF">Staff Only</option>
                    </select>
                  </>
                )}

                <input
                  value={builderInstructions}
                  onChange={(e) => setBuilderInstructions(e.target.value)}
                  placeholder="Optional focus (e.g. include worked examples, multiple-choice focus)"
                  className={`${
                    isStaff && builderKind === 'fillable_form' ? 'sm:col-span-1' : 'sm:col-span-2'
                  } ${inputCls}`}
                />

                <div className="sm:col-span-3 flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={builderBusy}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{builderBusy ? 'Generating Resource...' : 'Generate & Open in Studio'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingSlides || !builderTopic.trim()}
                    onClick={handleExportAiSlideDeck}
                    className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    <span>{exportingSlides ? 'Creating Slides...' : 'Export Topic to Google Slides'}</span>
                  </button>
                </div>
                {lastSlideDeckUrl && (
                  <div className="sm:col-span-3 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <span>Google Slides deck created successfully.</span>
                    <a
                      href={lastSlideDeckUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold underline"
                    >
                      Open Slides
                    </a>
                  </div>
                )}
              </form>
            )}

            {/* Staff Inline Forms (Create Folder / Blank Doc / Publish Upload) */}
            {isStaff && showFolderForm && (
              <form
                onSubmit={handleCreateFolder}
                className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="sm:col-span-3 flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Create Folder
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFolderForm(false)}
                    className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    Close
                  </button>
                </div>
                <input
                  required
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="Folder name (e.g. Week 5 Optics Labs)"
                  className={inputCls}
                />
                <select
                  value={folderParentId}
                  onChange={(e) => setFolderParentId(e.target.value)}
                  className={inputCls}
                >
                  <option value="root">Parent: Root Directory</option>
                  {visibleFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      Inside: {f.name}
                    </option>
                  ))}
                </select>
                <select
                  value={folderClassId}
                  onChange={(e) => setFolderClassId(e.target.value)}
                  className={inputCls}
                >
                  <option value="school_general">All School</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  value={folderSubject}
                  onChange={(e) => setFolderSubject(e.target.value)}
                  placeholder="Subject"
                  className={inputCls}
                />
                <input
                  value={folderTerm}
                  onChange={(e) => setFolderTerm(e.target.value)}
                  placeholder="Term"
                  className={inputCls}
                />
                <select
                  value={folderVisibility}
                  onChange={(e) => setFolderVisibility(e.target.value as DriveFolder['visibility'])}
                  className={inputCls}
                >
                  <option value="CLASS">Class Students + Staff</option>
                  <option value="SCHOOL">Entire School</option>
                  <option value="STAFF">Staff Only</option>
                </select>
                <input
                  value={folderDesc}
                  onChange={(e) => setFolderDesc(e.target.value)}
                  placeholder="Folder description (optional)"
                  className={`sm:col-span-2 ${inputCls}`}
                />
                <button
                  type="submit"
                  disabled={savingFolder}
                  className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingFolder ? 'Creating...' : 'Create Folder'}
                </button>
              </form>
            )}

            {isStaff && showBlankDocModal && (
              <form
                onSubmit={handleCreateBlankFile}
                className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="sm:col-span-4 flex items-center justify-between">
                  <div>
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      New Blank Document or Code File
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Creates a live file in Hope Drive and opens the built-in editor right away.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBlankDocModal(false)}
                    className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    Close
                  </button>
                </div>
                <input
                  required
                  value={blankTitle}
                  onChange={(e) => setBlankTitle(e.target.value)}
                  placeholder="Filename (without extension)"
                  className={`sm:col-span-2 ${inputCls}`}
                />
                <select
                  value={blankExt}
                  onChange={(e) =>
                    setBlankExt(
                      e.target.value as 'md' | 'txt' | 'html' | 'py' | 'ts' | 'csv' | 'json' | 'form'
                    )
                  }
                  className={inputCls}
                >
                  <option value="md">Markdown (.md)</option>
                  <option value="txt">Plain Text (.txt)</option>
                  <option value="html">Interactive HTML (.html)</option>
                  <option value="form">Interactive Form (.form.json)</option>
                  <option value="py">Python Script (.py)</option>
                  <option value="ts">TypeScript (.ts)</option>
                  <option value="csv">Spreadsheet (.csv)</option>
                  <option value="json">JSON Dataset (.json)</option>
                </select>
                <select
                  value={blankClassId}
                  onChange={(e) => setBlankClassId(e.target.value)}
                  className={inputCls}
                >
                  <option value="school_general">All School</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={blankVisibility}
                  onChange={(e) => setBlankVisibility(e.target.value as DriveResource['visibility'])}
                  className={inputCls}
                >
                  <option value="CLASS">Class Students + Staff</option>
                  <option value="SCHOOL">Entire School</option>
                  <option value="STAFF">Staff Only</option>
                </select>
                <button
                  type="submit"
                  disabled={creatingBlank}
                  className="sm:col-span-3 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {creatingBlank ? 'Creating...' : 'Create & Open in Live Editor'}
                </button>
              </form>
            )}

            {isStaff && showResourceForm && (
              <form
                onSubmit={handleCreateResource}
                className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="sm:col-span-3 flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Publish File to Hope Drive
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowResourceForm(false)}
                    className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    Close
                  </button>
                </div>
                <input
                  required
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="File title (include .pdf, .docx, .pptx, .html)"
                  className={`sm:col-span-2 ${inputCls}`}
                />
                <select
                  value={resFileType}
                  onChange={(e) => setResFileType(e.target.value as DriveFileType)}
                  className={inputCls}
                >
                  <option value="PDF">PDF Document</option>
                  <option value="DOC">Word / Rich Doc (.docx / html)</option>
                  <option value="SLIDE">PowerPoint Slides (.pptx)</option>
                  <option value="HTML">Interactive HTML (.html)</option>
                  <option value="CODE">Code / Markdown</option>
                  <option value="CSV">Spreadsheet / CSV</option>
                  <option value="IMAGE">Image / Diagram</option>
                  <option value="VIDEO">Video (.mp4 / .webm)</option>
                  <option value="ARCHIVE">ZIP Archive</option>
                  <option value="LINK">External Web / Drive Link</option>
                </select>
                <select
                  value={resFolderId}
                  onChange={(e) => setResFolderId(e.target.value)}
                  className={inputCls}
                >
                  <option value="root">Root Directory</option>
                  {visibleFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <select
                  value={resClassId}
                  onChange={(e) => setResClassId(e.target.value)}
                  className={inputCls}
                >
                  <option value="school_general">All School</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={resVisibility}
                  onChange={(e) => setResVisibility(e.target.value as DriveResource['visibility'])}
                  className={inputCls}
                >
                  <option value="CLASS">Class Students + Staff</option>
                  <option value="SCHOOL">Entire School</option>
                  <option value="STAFF">Staff Only (Hidden from Students)</option>
                </select>
                <input
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                  placeholder="Optional URL (Google Drive, HTTPS link, or auto-populated)"
                  className={`sm:col-span-2 ${inputCls}`}
                />
                <input
                  value={resSizeLabel}
                  onChange={(e) => setResSizeLabel(e.target.value)}
                  placeholder="Size label (e.g., 1.2 MB)"
                  className={inputCls}
                />
                {(resFileType === 'DOC' || resFileType === 'SLIDE' || resFileType === 'HTML' || resFileType === 'CODE') && (
                  <div className="sm:col-span-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/70">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {resFileType === 'SLIDE' ? 'Slide Deck Media (separate slides with ---):' : 'Rich Document Media:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => insertImageInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ImageIcon className="h-3 w-3 text-fuchsia-600" />
                      <span>Insert Image</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => insertVideoInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Film className="h-3 w-3 text-purple-600" />
                      <span>Insert Video</span>
                    </button>
                    <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      <span>Page Background</span>
                      <input
                        type="color"
                        value={resPageBg}
                        onChange={(e) => setResPageBg(e.target.value)}
                        className="h-6 w-8 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
                      />
                    </label>
                  </div>
                )}
                <textarea
                  rows={3}
                  value={resSummary}
                  onChange={(e) => setResSummary(e.target.value)}
                  placeholder="File summary, lecture notes, HTML body, or embedded media markup..."
                  className={`sm:col-span-3 ${inputCls}`}
                />
                {attachedUpload && (
                  <div className="sm:col-span-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                    Ready: <strong>{attachedUpload.name}</strong> ({attachedUpload.sizeLabel})
                    {attachedUpload.localBlobKey ? ' · Stored in local binary vault' : ''}
                    {attachedUpload.driveFileId ? ' · Synced to Google Drive' : ''}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={savingResource}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{savingResource ? 'Publishing...' : 'Publish to Hope Drive'}</span>
                </button>
              </form>
            )}

            {/* SECTION 1: FILE EXPLORER */}
            {section === 'explorer' && (
              <div className="space-y-4">
                {/* Editorial Corporate Memphis Hero Strip */}
                <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 flex-1 items-start gap-4 sm:items-center">
                    <HopeDriveSmartFigure
                      mode="hero"
                      studioKind={
                        typeFilter === 'SLIDE'
                          ? 'slide'
                          : typeFilter === 'PDF'
                          ? 'pdf'
                          : typeFilter === 'CSV'
                          ? 'workbook'
                          : typeFilter === 'HTML' || typeFilter === 'CODE'
                          ? 'code'
                          : typeFilter === 'IMAGE' || typeFilter === 'VIDEO'
                          ? 'image'
                          : undefined
                      }
                      domainBrand={driveDomainBrand}
                      className={isSplitOpen ? 'hidden' : 'hidden h-28 w-44 shrink-0 sm:block'}
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 leading-snug">
                        {user.role === 'ADMINISTRATOR'
                          ? 'Administrator Workspace · Full Drive Control'
                          : user.role === 'TEACHER'
                          ? 'Teacher Studio · Publish, Edit & Share'
                          : isApprovedNetworkLead
                          ? 'Student Network Lead · Browse, Save & Curate'
                          : 'Student Study Library · Read, Annotate & Practice'}
                      </div>
                      <h3 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug">
                        Multi-Format Academic Drive &amp; Built-In Document Studio
                      </h3>
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        Preview Word docs, multi-page PDFs with zoom, multi-sheet Excel workbooks, fillable forms, HTML labs, slides, and images right inside Hope Drive.
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                        <span className="whitespace-nowrap">
                          <strong className="text-slate-900 dark:text-slate-100">{permittedResources.length}</strong> files
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">
                          <strong className="text-slate-900 dark:text-slate-100">{networkSubscriptions.length}</strong> networks
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">
                          <strong className="text-slate-900 dark:text-slate-100">{savedCopies.length}</strong> saved copies
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowAiBuilder((v) => !v)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>AI Resource Builder</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSection('networks');
                        setNetworkTab('discover');
                      }}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Network className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Browse Networks</span>
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => quickDeviceInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        <span>Upload Docs / Sheets / PDF</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Search, Type Filter & View Switch Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="relative min-w-[200px] flex-1 max-w-md">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={driveSearch}
                      onChange={(e) => setDriveSearch(e.target.value)}
                      placeholder="Filter filenames, notes, or tags..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label="Filter by file type"
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as LibraryCategory)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <option value="ALL">All File Types</option>
                      <option value="PDF">PDF Documents</option>
                      <option value="DOC">Word &amp; Text Docs</option>
                      <option value="SLIDE">PowerPoint Slides</option>
                      <option value="HTML">HTML Labs</option>
                      <option value="CODE">Code &amp; Markdown</option>
                      <option value="CSV">Spreadsheets / CSV</option>
                      <option value="IMAGE">Images</option>
                      <option value="VIDEO">Videos (.mp4 / .webm)</option>
                      <option value="ARCHIVE">ZIP Archives</option>
                      <option value="LINK">Cloud Links</option>
                    </select>

                    <select
                      aria-label="Sort files"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SortKey)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <option value="updated">Sort: Recent</option>
                      <option value="name">Sort: Name</option>
                      <option value="size">Sort: Size</option>
                      <option value="type">Sort: Type</option>
                    </select>

                    <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        aria-label="Table list view"
                        className={`rounded-md p-1.5 ${
                          viewMode === 'list'
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <ListIcon className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        aria-label="Grid view"
                        className={`rounded-md p-1.5 ${
                          viewMode === 'grid'
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setViewerPresentation((prev) => (prev === 'modal' ? 'inline-split' : 'modal'))
                      }
                      title="Switch between Normal full-screen reader and side-by-side Split Screen"
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        viewerPresentation === 'inline-split'
                          ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {viewerPresentation === 'inline-split' ? (
                        <>
                          <Maximize2 className="h-3.5 w-3.5" />
                          <span>Normal View</span>
                        </>
                      ) : (
                        <>
                          <Columns2 className="h-3.5 w-3.5" />
                          <span>Split Screen</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Subfolder Strip */}
                {activeChildFolders.length > 0 && (
                  <div
                    className={`grid gap-2.5 ${
                      isSplitOpen ? 'grid-cols-1 sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'
                    }`}
                  >
                    {activeChildFolders.map((folder) => {
                      const countInFolder = permittedResources.filter((r) => r.folderId === folder.id).length;
                      const childSubCount = (folderChildrenMap.get(folder.id) || []).length;
                      return (
                        <div
                          key={folder.id}
                          onClick={() => {
                            setActiveFolderId(folder.id);
                            setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                          }}
                          className="group cursor-pointer rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                              <div className="min-w-0">
                                <div className="truncate font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                                  {folder.name}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                  {folder.subject} · {folder.visibility}
                                </div>
                              </div>
                            </div>
                            {isStaff && (user.role === 'ADMINISTRATOR' || folder.ownerId === user.uid) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteFolder(folder);
                                }}
                                aria-label={`Delete folder ${folder.name}`}
                                className="rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="mt-2.5 flex items-center justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>
                              {countInFolder} files{childSubCount > 0 ? ` · ${childSubCount} subfolders` : ''}
                            </span>
                            <span>{folder.term}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* File Table / Grid (+ Optional Side-by-Side Split-Screen Studio Preview) */}
                <div
                  className={
                    isSplitOpen
                      ? 'grid gap-4 lg:grid-cols-12 items-start'
                      : ''
                  }
                >
                  <div className={isSplitOpen ? 'lg:col-span-5 xl:col-span-4 min-w-0 space-y-3' : 'space-y-3'}>
                {displayedResources.length === 0 ? (
                  <IllustratedEmptyState
                    scene="drive_empty"
                    domainBrand={driveDomainBrand}
                    title="No files in this directory"
                    description={
                      isStaff
                        ? 'Drag and drop Word, Excel, PDF, PowerPoint slides, HTML, or image files here, click Upload Files, or create a new document/form above.'
                        : 'Your teachers have not published files into this folder yet, or try exploring subscribed notes in Networks.'
                    }
                  />
                ) : viewMode === 'list' && !isSplitOpen ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                          <th className="w-9 px-3 py-2.5">
                            <button
                              type="button"
                              aria-label="Select all visible files"
                              onClick={() => {
                                if (selectedIds.length === displayedResources.length) {
                                  setSelectedIds([]);
                                } else {
                                  setSelectedIds(displayedResources.map((r) => r.id));
                                }
                              }}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              {selectedIds.length === displayedResources.length && displayedResources.length > 0 ? (
                                <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                              ) : (
                                <Square className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </th>
                          <th className="px-3 py-2.5">Name</th>
                          <th className="px-3 py-2.5">Type</th>
                          <th className="px-3 py-2.5">Scope</th>
                          <th className="px-3 py-2.5 text-right">Size</th>
                          <th className="px-3 py-2.5">Updated</th>
                          <th className="px-3 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {displayedResources.map((item) => {
                          const isChecked = selectedIds.includes(item.id);
                          const typeMeta = FILE_TYPE_LABELS[item.fileType] || FILE_TYPE_LABELS.DOC;
                          const Icon = getFileIcon(item.fileType);
                          const canMutate =
                            isStaff && (user.role === 'ADMINISTRATOR' || item.ownerId === user.uid);
                          const editableType =
                            item.fileType === 'CODE' ||
                            item.fileType === 'HTML' ||
                            item.fileType === 'CSV' ||
                            (item.fileType === 'DOC' && !item.title.toLowerCase().endsWith('.docx'));

                          return (
                            <tr
                              key={item.id}
                              className={`h-11 transition ${
                                isChecked
                                  ? 'bg-blue-50/60 dark:bg-blue-950/30'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                              }`}
                            >
                              <td className="px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() => toggleSelect(item.id)}
                                  aria-label={`Select ${item.title}`}
                                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  {isChecked ? (
                                    <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                  ) : (
                                    <Square className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </td>
                              <td className="max-w-xs px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() => openBuiltinViewer(item, 'preview')}
                                  className="flex min-w-0 items-center gap-2 text-left font-medium text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                                >
                                  {item.fileType === 'IMAGE' &&
                                  item.url &&
                                  (item.url.startsWith('data:image/') || item.url.startsWith('http')) ? (
                                    <img
                                      src={item.url}
                                      alt={item.title}
                                      className="h-7 w-7 shrink-0 rounded border border-slate-200 bg-slate-50 object-cover dark:border-slate-700 dark:bg-slate-800"
                                    />
                                  ) : (
                                    <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                                  )}
                                  <span className="truncate">{item.title}</span>
                                </button>
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1.5 font-semibold ${typeMeta.textColor}`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${typeMeta.dotColor}`} />
                                  {typeMeta.label}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {item.className || 'All School'} · {item.visibility}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {item.sizeLabel}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {formatShortDate(item.updatedAt || item.createdAt)}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openBuiltinViewer(item, 'preview')}
                                    title="Preview & AI Study"
                                    className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                  >
                                    Open
                                  </button>
                                  {canMutate && editableType && (
                                    <button
                                      type="button"
                                      onClick={() => openBuiltinViewer(item, 'edit')}
                                      title="Edit in Live Editor"
                                      className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                                    >
                                      Edit
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleDownloadResource(item)}
                                    title="Download file"
                                    className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </button>
                                  {canMutate && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleShareToClassChat(item)}
                                        title="Share to Class Chat"
                                        className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                                      >
                                        <Send className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleVisibility(item)}
                                        title={`Visibility: ${item.visibility}`}
                                        className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                                      >
                                        {item.visibility === 'STAFF' ? (
                                          <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                        ) : (
                                          <Unlock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteResource(item)}
                                        title="Delete file"
                                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div
                    className={`grid gap-3 ${
                      isSplitOpen ? 'grid-cols-1' : 'sm:grid-cols-2 xl:grid-cols-3'
                    }`}
                  >
                    {displayedResources.map((item) => {
                      const isChecked = selectedIds.includes(item.id);
                      const typeMeta = FILE_TYPE_LABELS[item.fileType] || FILE_TYPE_LABELS.DOC;
                      const canMutate =
                        isStaff && (user.role === 'ADMINISTRATOR' || item.ownerId === user.uid);
                      const isActiveInSplit = viewerResource?.id === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`min-w-0 rounded-xl border bg-white p-4 transition dark:bg-slate-900 ${
                            isActiveInSplit
                              ? 'border-blue-600 ring-2 ring-blue-600/20'
                              : isChecked
                              ? 'border-blue-500 ring-1 ring-blue-500/20'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openBuiltinViewer(item, 'preview')}
                              className="min-w-0 flex-1 text-left"
                            >
                              {item.fileType === 'IMAGE' &&
                                item.url &&
                                (item.url.startsWith('data:image/') || item.url.startsWith('http')) && (
                                  <img
                                    src={item.url}
                                    alt={item.title}
                                    className="mb-2.5 h-28 w-full rounded-lg border border-slate-200 bg-slate-50 object-cover dark:border-slate-700 dark:bg-slate-800"
                                  />
                                )}
                              <div className={`flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold ${typeMeta.textColor}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${typeMeta.dotColor}`} />
                                <span>{typeMeta.label}</span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-500 dark:text-slate-400 tabular-nums">{item.sizeLabel}</span>
                              </div>
                              <div className="mt-1 truncate font-display text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400">
                                {item.title}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSelect(item.id)}
                              aria-label={`Select ${item.title}`}
                              className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              {isChecked ? (
                                <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                              ) : (
                                <Square className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                          <div className="mt-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {item.className || 'All School'} · {item.visibility} · {item.ownerName}
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => openBuiltinViewer(item, 'preview')}
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                            >
                              <Eye className="h-3 w-3" />
                              <span>Open</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadResource(item)}
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Download className="h-3 w-3" />
                              <span>Download</span>
                            </button>
                            {canMutate && (
                              <button
                                type="button"
                                onClick={() => handleDeleteResource(item)}
                                className="ml-auto rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {filteredResources.length > displayedResources.length && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 60)}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Load More ({filteredResources.length - displayedResources.length} remaining)
                    </button>
                  </div>
                )}
                  </div>

                  {isSplitOpen && viewerResource && (
                    <div className="lg:col-span-7 xl:col-span-8 lg:sticky lg:top-4 min-w-0">
                      <HopeDriveStudioViewer
                        resource={viewerResource}
                        initialMode={viewerInitialMode}
                        presentation="inline-split"
                        onTogglePresentation={() => setViewerPresentation('modal')}
                        user={user}
                        isStaff={isStaff}
                        canEditInCatalog={viewerCanEditInCatalog}
                        aiConsentEnabled={aiConsentEnabled}
                        onClose={() => setViewerResource(null)}
                        onDownload={handleDownloadResource}
                        onSaveToGoogleDrive={handleSaveCopyToGoogleDrive}
                        exportingToGDrive={exportingToGDrive}
                        onShareToChat={
                          isStaff && resources.some((r) => r.id === viewerResource.id)
                            ? (resItem) => void handleShareToClassChat(resItem)
                            : undefined
                        }
                        onSaveTextEdit={handleSaveTextEditForStudio}
                        onExtractZipEntry={handleExtractZipEntry}
                        notify={notify}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SECTION 2 & 4: NETWORKS & VAULT */}
            {(section === 'networks' || section === 'vault') && (
              <div className="space-y-4">
                {section === 'vault' && (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
                        <BookmarkCheck className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                          Offline Device Vault &amp; Personal Saved Copies
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {vaultStats.count} cached binary file(s) ({formatBytesLabel(vaultStats.totalBytes)} used) · {savedCopies.length} personal network copy/copies
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshVaultStats()}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Refresh Vault</span>
                    </button>
                  </div>
                )}

                <NetworkManagerPanel
                  user={user}
                  isStaff={isStaff}
                  isApprovedNetworkLead={isApprovedNetworkLead}
                  schools={schools}
                  allUsers={allUsers}
                  permissions={permissions}
                  folders={visibleFolders}
                  resources={permittedResources}
                  networks={networks}
                  subscriptions={networkSubscriptions}
                  savedCopies={savedCopies}
                  networkLeads={networkLeads}
                  selectedNetworkId={selectedNetworkId}
                  onSelectNetworkId={(id) => {
                    setSelectedNetworkId(id);
                    if (id && section !== 'networks') {
                      setSection('networks');
                      setNetworkTab('discover');
                    }
                  }}
                  activeSubTab={section === 'vault' ? 'saved' : networkTab}
                  onChangeSubTab={(tab) => {
                    setNetworkTab(tab);
                    setSection(tab === 'saved' ? 'vault' : 'networks');
                  }}
                  onOpenViewer={(res, mode) => openBuiltinViewer(res, mode)}
                  onVaultChanged={() => void refreshVaultStats()}
                  notify={notify}
                  askConfirm={askConfirm}
                />
              </div>
            )}

            {/* SECTION 3: PAST PAPERS HUB */}
            {section === 'past_papers' && (
              <HopePastPapersPanel
                user={user}
                isStaff={isStaff}
                classes={classes}
                campusResources={permittedResources}
                notify={notify}
                askConfirm={askConfirm}
                onOpenViewer={async (res) => {
                  openBuiltinViewer(res, 'preview');
                }}
              />
            )}

            {/* SECTION 5: INSIGHTS (STORAGE ANALYZER + SHA-256 DUPLICATES + HOPE AI LAB) */}
            {section === 'insights' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      Hope Drive Insights &amp; AI Lab
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Inspect workspace footprint, exact SHA-256 duplicates, semantic search, and Smart Tidy tools.
                    </p>
                  </div>
                  <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setInsightsTab('analyzer')}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-semibold transition ${
                        insightsTab === 'analyzer'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                      }`}
                    >
                      <PieChart className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Storage &amp; Duplicates</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsightsTab('hope_ai')}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-semibold transition ${
                        insightsTab === 'hope_ai'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Hope AI Lab</span>
                    </button>
                  </div>
                </div>

            {insightsTab === 'analyzer' && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Cloud Catalog Footprint</div>
                    <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBytesLabel(analyzerStats.totalBytes)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Local Device Vault</div>
                    <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBytesLabel(vaultStats.totalBytes)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Permitted Files</div>
                    <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {permittedResources.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Exact SHA-256 Duplicate Sets</div>
                    <div className="mt-1 font-mono text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      {analyzerStats.exactDuplicates.length}
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-12">
                  {/* Category Breakdown */}
                  <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                    <ClassicProportionPieChart
                      title="Storage Distribution by Category (%)"
                      slices={analyzerStats.rows.map(([ft, stats]) => {
                        const meta = FILE_TYPE_LABELS[ft] || FILE_TYPE_LABELS.DOC;
                        return {
                          label: meta.label,
                          value: stats.bytes,
                        };
                      })}
                      combineSmallBelowPct={1.5}
                      emptyText="No files indexed in Hope Drive yet."
                      height={270}
                    />
                    {analyzerStats.rows.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
                        {analyzerStats.rows.map(([ft, stats]) => {
                          const meta = FILE_TYPE_LABELS[ft] || FILE_TYPE_LABELS.DOC;
                          return (
                            <span key={ft} className="inline-flex items-center gap-1 whitespace-nowrap font-mono tabular-nums">
                              <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                              <strong className="text-slate-800 dark:text-slate-200">{meta.label}</strong>: {stats.count} ({formatBytesLabel(stats.bytes)})
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Largest Files */}
                  <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">Largest Files</h3>
                    <div className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                      {analyzerStats.largestFiles.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-2 py-2">
                          <button
                            type="button"
                            onClick={() => openBuiltinViewer(f, 'preview')}
                            className="truncate font-medium text-slate-800 hover:text-blue-700 hover:underline dark:text-slate-200 dark:hover:text-blue-400"
                          >
                            {f.title}
                          </button>
                          <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {f.sizeLabel}
                          </span>
                        </div>
                      ))}
                      {analyzerStats.largestFiles.length === 0 && (
                        <p className="py-2 text-xs text-slate-400 dark:text-slate-500">No files yet.</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Exact SHA-256 Duplicate Detector */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        Exact Binary Duplicate Detector (SHA-256)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Compares cryptographic content hashes across all uploaded Hope Drive resources.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={dupBusy}
                      onClick={handleRunDuplicateScan}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{dupBusy ? 'Scanning Catalog...' : 'Also Check Near-Duplicates (AI)'}</span>
                    </button>
                  </div>

                  {dupBusy && (
                    <div className="mt-3 space-y-1.5 rounded-lg border border-blue-200/80 bg-blue-50/60 px-3 py-2 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-200">
                      <span>Comparing file hashes and titles across Hope Drive...</span>
                      <div className="scan-sweep-bar h-1.5 w-full bg-blue-100 dark:bg-slate-800" />
                    </div>
                  )}

                  {analyzerStats.exactDuplicates.length === 0 ? (
                    <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-400">
                      No exact binary duplicates found across hashed files.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {analyzerStats.exactDuplicates.map((grp) => (
                        <div key={grp.hash} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/30">
                          <div className="font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                            SHA-256 {grp.hash.slice(0, 16)}… · {grp.items.length} matching copies
                          </div>
                          <div className="mt-2 divide-y divide-amber-200/70 dark:divide-amber-900/50">
                            {grp.items.map((copy, idx) => (
                              <div key={copy.id} className="flex items-center justify-between gap-2 py-1.5">
                                <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                                  {copy.title} · {copy.sizeLabel}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {idx === 0 ? 'Primary' : 'Duplicate'}
                                  </span>
                                  {idx > 0 && isStaff && (user.role === 'ADMINISTRATOR' || copy.ownerId === user.uid) && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteResource(copy)}
                                      className="rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/60"
                                    >
                                      Remove Copy
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {dupNotice && (
                    <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                      {dupNotice}
                    </p>
                  )}

                  {dupGroups.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">AI Near-Duplicate Suggestions</div>
                      {dupGroups.map((g, i) => (
                        <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/60">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{g.label}</div>
                            <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">{g.reason}</div>
                            <div className="mt-1 font-mono text-[11px] text-amber-700 dark:text-amber-400 tabular-nums">
                              {g.duplicateIds.length} related file(s)
                            </div>
                          </div>
                          {isStaff && g.duplicateIds.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleCleanDuplicateGroup(g)}
                              className="shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
                            >
                              Keep Primary &amp; Remove Copies
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* HOPE AI LAB SUB-TAB */}
            {insightsTab === 'hope_ai' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        Privacy-First Hope AI Indexing
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Choose whether Hope AI reads file note excerpts during semantic search and Smart Tidy.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAiConsentEnabled((v) => !v)}
                    className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
                      aiConsentEnabled ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-600 hover:bg-slate-700'
                    }`}
                  >
                    {aiConsentEnabled ? 'Indexing Consent: Enabled' : 'Metadata-Only Mode'}
                  </button>
                </div>

                {/* Semantic Natural-Language Search */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    <Search className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>Semantic Natural-Language File Search</span>
                  </h3>
                  <form onSubmit={handleSemanticSearch} className="mt-3 flex flex-wrap gap-2">
                    <input
                      value={semanticQuery}
                      onChange={(e) => setSemanticQuery(e.target.value)}
                      placeholder='Try: "Find physics lab slides" or "Show interactive HTML files"'
                      className={`min-w-[240px] flex-1 ${inputCls}`}
                    />
                    <button
                      type="submit"
                      disabled={semanticBusy}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{semanticBusy ? 'Searching...' : 'Semantic Search'}</span>
                    </button>
                  </form>

                  {semanticBusy && (
                    <div className="mt-3 space-y-1.5 rounded-lg border border-blue-200/80 bg-blue-50/60 px-3 py-2 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-200">
                      <span>Scanning Drive catalog conceptually...</span>
                      <div className="scan-sweep-bar h-1.5 w-full bg-blue-100 dark:bg-slate-800" />
                    </div>
                  )}

                  {semanticNotice && (
                    <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                      {semanticNotice}
                    </p>
                  )}

                  {semanticMatches.length > 0 && (
                    <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {semanticMatches.map((m) => {
                        const matched = permittedResources.find((r) => r.id === m.id);
                        if (!matched) return null;
                        return (
                          <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{matched.title}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.reason}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openBuiltinViewer(matched, 'preview')}
                              className="whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                            >
                              Open
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Staff-Only Smart Tidy & Batch AI Rename */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Wand2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <span>Smart Tidy &amp; Batch AI Rename</span>
                    </h3>
                    {!isStaff && (
                      <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400">Staff Only</span>
                    )}
                  </div>

                  {!isStaff ? (
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                      Students can run Semantic Search, use the AI Resource Builder, inspect storage analytics, open all document viewers, and study with Hope AI Copilot inside any file. Folder organization and batch renaming are reserved for Teachers and Administrators.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={tidyBusy}
                          onClick={handleRunSmartTidy}
                          className="whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                        >
                          {tidyBusy ? 'Clustering...' : 'Run Smart Tidy'}
                        </button>
                        <button
                          type="button"
                          disabled={renameBusy}
                          onClick={handleRunBatchRename}
                          className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          {renameBusy ? 'Analyzing Names...' : 'Suggest Batch Renames'}
                        </button>
                      </div>

                      {(tidyBusy || renameBusy) && (
                        <div className="space-y-1.5 rounded-lg border border-indigo-200/80 bg-indigo-50/60 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-indigo-200">
                          <span>{tidyBusy ? 'Organizing files into smart folders...' : 'Analyzing academic filenames...'}</span>
                          <div className="scan-sweep-bar h-1.5 w-full bg-indigo-100 dark:bg-slate-800" />
                        </div>
                      )}

                      {tidyNotice && (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                          {tidyNotice}
                        </p>
                      )}

                      {tidyClusters.map((c) => (
                        <div key={c.folderName} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/60">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {c.folderName} ({c.itemIds.length} files)
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleApplyTidyCluster(c)}
                              className="whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              Apply Folder
                            </button>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">{c.reason}</p>
                        </div>
                      ))}

                      {renameNotice && (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                          {renameNotice}
                        </p>
                      )}

                      {renameSuggestions.length > 0 && (
                        <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {renameSuggestions.length} Rename Suggestions
                            </span>
                            <button
                              type="button"
                              onClick={handleApplyAllRenames}
                              className="whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              Apply All
                            </button>
                          </div>
                          {renameSuggestions.map((s) => (
                            <div key={s.id} className="text-[11px] text-slate-700 dark:text-slate-300">
                              <span className="line-through text-slate-400">{s.currentTitle}</span> →{' '}
                              <strong className="text-indigo-700 dark:text-indigo-300">{s.suggestedTitle}</strong>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
              </div>
            )}

            {/* Multi-Select Bottom Action Bar */}
            {selectedIds.length > 0 && (
              <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {selectedIds.length} item(s) selected
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportSelectedZip}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    <span>Download as ZIP</span>
                  </button>
                  {isStaff && (
                    <>
                      <div className="flex items-center gap-1">
                        <select
                          aria-label="Move selected files to folder"
                          value={batchMoveFolderId}
                          onChange={(e) => setBatchMoveFolderId(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <option value="root">Root Directory</option>
                          {visibleFolders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleBatchMoveSelected()}
                          className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          Move
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleDeleteSelected}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete Selected</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-Screen Built-In Multi-Format Studio Viewer (Normal Mode, or fallback from non-Explorer tabs) */}
      {viewerResource && (viewerPresentation !== 'inline-split' || section !== 'explorer') && (
        <HopeDriveStudioViewer
          resource={viewerResource}
          initialMode={viewerInitialMode}
          presentation="modal"
          onTogglePresentation={() => {
            setSection('explorer');
            setViewerPresentation('inline-split');
          }}
          user={user}
          isStaff={isStaff}
          canEditInCatalog={viewerCanEditInCatalog}
          aiConsentEnabled={aiConsentEnabled}
          onClose={() => setViewerResource(null)}
          onDownload={handleDownloadResource}
          onSaveToGoogleDrive={handleSaveCopyToGoogleDrive}
          exportingToGDrive={exportingToGDrive}
          onShareToChat={
            isStaff && resources.some((r) => r.id === viewerResource.id)
              ? (resItem) => void handleShareToClassChat(resItem)
              : undefined
          }
          onSaveTextEdit={handleSaveTextEditForStudio}
          onExtractZipEntry={handleExtractZipEntry}
          notify={notify}
        />
      )}
    </div>
  );
};
