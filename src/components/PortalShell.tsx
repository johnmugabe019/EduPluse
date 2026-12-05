import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Command,
  ExternalLink,
  FileCheck2,
  FileText,
  FlaskConical,
  Globe,
  GraduationCap,
  HardDrive,
  HeartHandshake,
  HelpCircle,
  Home,
  LayoutDashboard,
  Lightbulb,
  ListTodo,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  PanelRight,
  Plus,
  Printer,
  QrCode,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Sun,
  User as UserIcon,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { collection, doc, getDoc, onSnapshot, query, QueryConstraint, serverTimestamp, setDoc, where } from 'firebase/firestore';
import {
  auth,
  connectWorkspaceScopes,
  db,
  getConnectedWorkspaceGroups,
  isAuthorizedTestEmail,
  linkSchoolProvider,
  logoutSchoolSession,
  purgeSessionSensitiveStorage,
  WorkspaceScopeGroup,
} from '../lib/firebase';
import {
  BrandLogo,
  CampusAccentPalette,
  EDUPULSE_LOGO_SRC,
  extractLogoAccentPalette,
  isHomeAccountUser,
  resolveSchoolLogo,
  useHomeLogoPreference,
} from '../lib/branding';
import {
  bindBellAudioUnlockListeners,
  startRepeatingBellAlarm,
  stopRepeatingBellAlarm,
  triggerMobileBellVibration,
} from '../lib/bellAudio';
import {
  createRecord,
  normalizeDomainFromEmail,
  resolveEmailPrivilegeId,
  subscribeCollection,
  updateRecord,
} from '../lib/firestoreService';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  evaluateAccessPolicy,
  isConfidentialOptionalEmail,
  isStudentDomainLocked,
  requiresHomeSchoolLinkGate,
} from '../lib/policyEngine';
import { ROLE_PALETTES, ToastKind } from '../lib/roleTheme';
import { GOOGLE_ADMIN_APP_ACCESS_URL } from '../lib/workspace';
import {
  AcademicYear,
  AIPrivilegeRule,
  AIStudioCreation,
  Announcement,
  ArcadeScore,
  Assessment,
  Assignment,
  AttendanceAuditLog,
  AttendanceRecord,
  AttendanceSession,
  AttendanceSessionSecret,
  AuditLogEntry,
  BellRingtoneId,
  BorrowingRecord,
  CalendarNote,
  CalendarReminder,
  ClassChatMessage,
  ClassLeaderboardEntry,
  Club,
  CounselorMarker,
  DriveFileType,
  DriveFolder,
  DriveNetwork,
  DriveNetworkLead,
  DriveNetworkSubscription,
  DriveResource,
  DriveSavedCopy,
  Enrollment,
  Gradebook,
  GradeRecord,
  GraderPromotion,
  InnovationProject,
  LabEquipment,
  LabReservation,
  LibraryBook,
  NotificationItem,
  NotificationPrefs,
  PortalTab,
  PrivateCampusJoinRequest,
  PrivateNote,
  School,
  SchoolClass,
  SchoolConnectionRequest,
  SchoolEvent,
  SchoolSecret,
  StudentTodo,
  StudyPlan,
  Subject,
  Submission,
  Term,
  TimetableSlot,
  TranscriptRecord,
  UserPrivate,
  UserProfile,
  UserRole,
  WellbeingEntry,
  WellbeingRequest,
  WorkflowRun,
} from '../types/academic';
import { ConfirmDialogState, ConfirmModal } from './ConfirmModal';
import { ModuleErrorBoundary } from './ErrorBoundary';
import { HomeAccountGateModal } from './HomeAccountGateModal';
import { MemphisIllustration } from './MemphisIllustration';
import { OfflineIndicator, PWAInstallButton } from './PWAComponents';
import { PostSignInWelcomeModal } from './PortalStatusOverlays';
import { PrintableReportModal } from './PrintableReportModal';
import { PrivateNotesPadDrawer } from './PrivateNotesPadDrawer';
import { LegalDocumentContent } from './PublicPages';
import { AIStudioView } from './modules/AIStudioView';
import {
  AssignmentsView,
  ClassesAndLearningView,
  OverviewDashboard,
} from './modules/AcademicModules';
import { AdminGovernanceView } from './modules/AdminGovernanceView';
import { AssessmentStudioView } from './modules/AssessmentStudioView';
import { CalendarView } from './modules/CalendarView';
import { ClassChatView } from './modules/ClassChatView';
import { EduDriveView } from './modules/EduDriveView';
import { GlobalSchoolsView } from './modules/GlobalSchoolsView';
import { HomePortalView } from './modules/HomePortalView';
import { InnovationHubView } from './modules/InnovationHubView';
import { LibraryAndLabView } from './modules/LibraryAndLabView';
import { MultiFunctionHubView } from './modules/MultiFunctionHubView';
import { NoticeBotAndComms } from './modules/NoticeBotAndComms';
import { SmartAttendView } from './modules/SmartAttendView';
import { StudentWellView } from './modules/StudentWellView';
import { StudyFlowAndWordLab } from './modules/StudyFlowAndWordLab';
import { StudentTodoView, TimetableView } from './modules/TimetableAndTodoViews';
import { TrustCenterView } from './modules/TrustCenterView';

interface NavItem {
  id: PortalTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const ROLE_NAV: Record<UserRole, NavItem[]> = {
  STUDENT: [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'home_hub', label: 'Home Hub', icon: Home },
    { id: 'actions', label: 'Multi-Function Hub', icon: Zap },
    { id: 'learning', label: 'My Learning', icon: GraduationCap },
    { id: 'timetable', label: 'Timetable', icon: Clock },
    { id: 'todos', label: 'To-Do List', icon: ListTodo },
    { id: 'assignments', label: 'Assignments', icon: FileCheck2 },
    { id: 'assessments', label: 'Quizzes & Grades', icon: Award },
    { id: 'edu_drive', label: 'Hope Drive', icon: HardDrive },
    { id: 'ai_studio', label: 'AI Studio & Tutor', icon: Sparkles },
    { id: 'studyflow', label: 'StudyFlow & Arcade', icon: ClipboardList },
    { id: 'library', label: 'Library & Labs', icon: BookOpen },
    { id: 'class_chat', label: 'Class Chat', icon: MessageSquare },
    { id: 'schoolconnect', label: 'SchoolConnect', icon: Megaphone },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays },
    { id: 'attendance', label: 'SmartAttend QR', icon: QrCode },
    { id: 'studentwell', label: 'StudentWell', icon: HeartHandshake },
    { id: 'innovation', label: 'Innovation Hub', icon: Lightbulb },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck },
  ],
  TEACHER: [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'actions', label: 'Multi-Function Hub', icon: Zap },
    { id: 'classes', label: 'Classes & Rosters', icon: Users },
    { id: 'timetable', label: 'Timetable', icon: Clock },
    { id: 'assignments', label: 'Assignments', icon: FileCheck2 },
    { id: 'gradebook', label: 'Assessment Studio', icon: Award },
    { id: 'edu_drive', label: 'Hope Drive', icon: HardDrive },
    { id: 'ai_studio', label: 'AI Studio & Assistant', icon: Sparkles },
    { id: 'library', label: 'Library & Labs', icon: FlaskConical },
    { id: 'class_chat', label: 'Class Chat', icon: MessageSquare },
    { id: 'schoolconnect', label: 'Notice Bot & Gmail', icon: Megaphone },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays },
    { id: 'attendance', label: 'SmartAttend QR', icon: QrCode },
    { id: 'studentwell', label: 'StudentWell Policy', icon: HeartHandshake },
    { id: 'innovation', label: 'Innovation Review', icon: Lightbulb },
    { id: 'global_schools', label: 'Global Schools', icon: Globe },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck },
  ],
  ADMINISTRATOR: [
    { id: 'overview', label: 'Executive Overview', icon: LayoutDashboard },
    { id: 'actions', label: 'Multi-Function Hub', icon: Zap },
    { id: 'academics', label: 'Academic Setup', icon: GraduationCap },
    { id: 'classes', label: 'Classes & Rosters', icon: BookOpen },
    { id: 'timetable', label: 'Timetable', icon: Clock },
    { id: 'assignments', label: 'Assignments', icon: FileCheck2 },
    { id: 'gradebook', label: 'Assessment Studio', icon: Award },
    { id: 'edu_drive', label: 'Hope Drive', icon: HardDrive },
    { id: 'ai_studio', label: 'Multimodal AI Studio', icon: Sparkles },
    { id: 'library', label: 'Library & Labs', icon: FlaskConical },
    { id: 'class_chat', label: 'Class & Staff Chat', icon: MessageSquare },
    { id: 'schoolconnect', label: 'Notice Bot & Comms', icon: Megaphone },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays },
    { id: 'attendance', label: 'School Attendance', icon: QrCode },
    { id: 'studentwell', label: 'Counselor Triage', icon: HeartHandshake },
    { id: 'innovation', label: 'Innovation Hub', icon: Lightbulb },
    { id: 'users', label: 'Users & Schools', icon: Users },
    { id: 'global_schools', label: 'Global Schools', icon: Globe },
    { id: 'reports', label: 'Analytics & AI Brief', icon: BarChart3 },
    { id: 'audit', label: 'Audit & Governance', icon: Shield },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck },
  ],
};

const FILE_BADGE_COLORS: Record<DriveFileType, string> = {
  PDF: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  DOC: 'bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/30',
  CSV: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
  SLIDE: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
  HTML: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30',
  CODE: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30',
  IMAGE: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300 border-fuchsia-500/30',
  VIDEO: 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/30',
  ARCHIVE: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  LINK: 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30',
};

export const PortalShell: React.FC<{
  user: UserProfile;
  dark: boolean;
  onToggleDark: () => void;
}> = ({ user, dark, onToggleDark }) => {
  const palette = ROLE_PALETTES[user.role];
  const navItems = ROLE_NAV[user.role];
  const isTeacherStudio = user.role === 'TEACHER';
  const { shortcutLabel } = usePWAInstall();

  const [activeTab, setActiveTab] = useState<PortalTab>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandIdx, setCommandIdx] = useState(0);
  const [railFilter, setRailFilter] = useState('');
  const [selectedTeacherClassId, setSelectedTeacherClassId] = useState<string>('');
  const [showRightInspector, setShowRightInspector] = useState<boolean>(true);
  const [inspectorSections, setInspectorSections] = useState({
    setup: false,
    privacy: false,
    files: true,
  });
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUrgentBanner, setShowUrgentBanner] = useState(true);
  const [textScale, setTextScale] = useState<'sm' | 'base' | 'lg'>('base');
  const [reduceMotion, setReduceMotion] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [linkedProviderIds, setLinkedProviderIds] = useState<string[]>(
    () => auth.currentUser?.providerData.map((p) => p.providerId) || []
  );
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  // Toast & Confirmation Modal
  const [toasts, setToasts] = useState<Array<{ id: number; message: string; kind: ToastKind }>>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const notify = (message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // Live Clock
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Accessibility classes
  useEffect(() => {
    document.documentElement.classList.toggle('calm', reduceMotion);
  }, [reduceMotion]);

  // Real-time Firestore Data State
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [gradebooks, setGradebooks] = useState<Gradebook[]>([]);
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [classLeaderboardEntries, setClassLeaderboardEntries] = useState<ClassLeaderboardEntry[]>([]);
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(`edupulse_welcomed_${user.uid}`) !== '1';
    } catch {
      return true;
    }
  });
  const [attendanceSessions, setAttendanceSessions] = useState<AttendanceSession[]>([]);
  const [attendanceSessionSecrets, setAttendanceSessionSecrets] = useState<AttendanceSessionSecret[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [attendanceAuditLogs, setAttendanceAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [borrowings, setBorrowings] = useState<BorrowingRecord[]>([]);
  const [labEquipment, setLabEquipment] = useState<LabEquipment[]>([]);
  const [labReservations, setLabReservations] = useState<LabReservation[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlan[]>([]);
  const [aiCreations, setAiCreations] = useState<AIStudioCreation[]>([]);
  const [wellbeingEntries, setWellbeingEntries] = useState<WellbeingEntry[]>([]);
  const [wellbeingRequests, setWellbeingRequests] = useState<WellbeingRequest[]>([]);
  const [isCounselor, setIsCounselor] = useState(user.role === 'ADMINISTRATOR');
  const [clubs, setClubs] = useState<Club[]>([]);
  const [projects, setProjects] = useState<InnovationProject[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [calendarNotes, setCalendarNotes] = useState<CalendarNote[]>([]);
  const [calendarReminders, setCalendarReminders] = useState<CalendarReminder[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const firingReminderIdsRef = useRef<Set<string>>(new Set());
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [driveFolders, setDriveFolders] = useState<DriveFolder[]>([]);
  const [driveResources, setDriveResources] = useState<DriveResource[]>([]);
  const [discoverableNetworks, setDiscoverableNetworks] = useState<DriveNetwork[]>([]);
  const [ownedNetworks, setOwnedNetworks] = useState<DriveNetwork[]>([]);
  const [subscribedPrivateNetworks, setSubscribedPrivateNetworks] = useState<DriveNetwork[]>([]);
  const [driveNetworkSubscriptions, setDriveNetworkSubscriptions] = useState<DriveNetworkSubscription[]>([]);
  const [driveSavedCopies, setDriveSavedCopies] = useState<DriveSavedCopy[]>([]);
  const [driveNetworkLeads, setDriveNetworkLeads] = useState<DriveNetworkLead[]>([]);
  const [isApprovedNetworkLead, setIsApprovedNetworkLead] = useState(false);
  const [classMessages, setClassMessages] = useState<ClassChatMessage[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRun[]>([]);
  const [arcadeScores, setArcadeScores] = useState<ArcadeScore[]>([]);
  const [connectionRequests, setConnectionRequests] = useState<SchoolConnectionRequest[]>([]);
  const [privateCampusRequests, setPrivateCampusRequests] = useState<PrivateCampusJoinRequest[]>([]);
  const [aiPrivileges, setAiPrivileges] = useState<AIPrivilegeRule[]>([]);
  const [myAiPrivilege, setMyAiPrivilege] = useState<AIPrivilegeRule | null>(null);
  const [schoolSecrets, setSchoolSecrets] = useState<SchoolSecret[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState(user.schoolId || '');
  const [savingSchool, setSavingSchool] = useState(false);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([user]);
  const [counselors, setCounselors] = useState<CounselorMarker[]>([]);
  const [privateNotes, setPrivateNotes] = useState<PrivateNote[]>([]);
  const [timetables, setTimetables] = useState<TimetableSlot[]>([]);
  const [studentTodos, setStudentTodos] = useState<StudentTodo[]>([]);
  const [gradersPromotions, setGradersPromotions] = useState<GraderPromotion[]>([]);
  const [transcriptRecords, setTranscriptRecords] = useState<TranscriptRecord[]>([]);
  const [showPrivatePad, setShowPrivatePad] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [isAuthorizedTestUser, setIsAuthorizedTestUser] = useState(false);
  const [confidentialOptional, setConfidentialOptional] = useState(false);
  const [optionalGateDismissed, setOptionalGateDismissed] = useState(false);
  const [campusAccentPalette, setCampusAccentPalette] = useState<CampusAccentPalette | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<{
    ringtone: BellRingtoneId;
    volumePct: number;
    repeatUntilDismissed: boolean;
  }>({
    ringtone: 'brass_school_bell',
    volumePct: 140,
    repeatUntilDismissed: true,
  });
  const [activeRingingReminder, setActiveRingingReminder] = useState<{
    id: string;
    title: string;
    targetDate: string;
    notes?: string;
    ringtone: BellRingtoneId;
    volumePct: number;
  } | null>(null);
  const [idleCountdownSec, setIdleCountdownSec] = useState<number | null>(null);

  const driveNetworks = useMemo(() => {
    const map = new Map<string, DriveNetwork>();
    [...discoverableNetworks, ...ownedNetworks, ...subscribedPrivateNetworks].forEach((n) => {
      map.set(n.id, n);
    });
    return Array.from(map.values());
  }, [discoverableNetworks, ownedNetworks, subscribedPrivateNetworks]);

  const effectivePermissions = useMemo(
    () => evaluateAccessPolicy(user, schools),
    [user, schools]
  );

  const studentDomainLocked = useMemo(
    () => isStudentDomainLocked(user, effectivePermissions),
    [user, effectivePermissions]
  );

  const gateBlocked = useMemo(() => {
    if (confidentialOptional && optionalGateDismissed) return false;
    return requiresHomeSchoolLinkGate(user, isAuthorizedTestUser);
  }, [confidentialOptional, optionalGateDismissed, user, isAuthorizedTestUser]);

  useEffect(() => {
    let cancelled = false;
    isAuthorizedTestEmail(user.email)
      .then((ok) => {
        if (!cancelled) setIsAuthorizedTestUser(ok);
      })
      .catch(() => {
        if (!cancelled) setIsAuthorizedTestUser(false);
      });
    isConfidentialOptionalEmail(user.email)
      .then((ok) => {
        if (!cancelled) setConfidentialOptional(ok);
      })
      .catch(() => {
        if (!cancelled) setConfidentialOptional(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.email]);

  useEffect(() => {
    bindBellAudioUnlockListeners();
    return () => stopRepeatingBellAlarm();
  }, []);

  useEffect(() => {
    const p: NotificationPrefs | undefined = user.notifPrefs;
    if (!p) return;
    setNotifPrefs({
      ringtone: p.bellRingtone || 'brass_school_bell',
      volumePct: typeof p.bellVolumePct === 'number' ? p.bellVolumePct : 140,
      repeatUntilDismissed: p.bellRepeat ?? true,
    });
  }, [user.notifPrefs]);

  // 30-Minute Inactivity Timeout with 2-Minute Warning Banner & Storage Purge
  useEffect(() => {
    let lastActivityMs = Date.now();
    const markActive = () => {
      lastActivityMs = Date.now();
      setIdleCountdownSec((prev) => (prev !== null ? null : prev));
    };
    const eventsList = ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'scroll'];
    eventsList.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityMs;
      const limitMs = 30 * 60_000;
      const warnMs = 28 * 60_000;
      if (elapsed >= limitMs) {
        purgeSessionSensitiveStorage();
        void logoutSchoolSession();
      } else if (elapsed >= warnMs) {
        setIdleCountdownSec(Math.max(1, Math.ceil((limitMs - elapsed) / 1000)));
      }
    }, 5_000);

    return () => {
      eventsList.forEach((evt) => window.removeEventListener(evt, markActive));
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (user.role === 'STUDENT' && activeTab === 'global_schools') {
      setActiveTab('overview');
    }
  }, [user.role, activeTab]);

  // Private Profile state
  const [privateProfile, setPrivateProfile] = useState<UserPrivate>({
    uid: user.uid,
    email: user.email,
    phone: '',
    guardianName: '',
    guardianPhone: '',
    address: '',
    emergencyNotes: '',
  });
  const [savingPrivate, setSavingPrivate] = useState(false);

  useEffect(() => {
    setSelectedSchoolId(user.schoolId || '');
  }, [user.schoolId]);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    unsubs.push(subscribeCollection<School>('schools', [where('status', 'in', ['ACTIVE', 'PARTNER', 'ARCHIVED'])], setSchools));
    if (gateBlocked) {
      return () => {
        unsubs.forEach((u) => u());
      };
    }
    const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
    const effectiveDomain = normalizeDomainFromEmail(user.orgDomain || user.email);

    const subscribeMergedCollection = <T extends { id: string }>(
      collectionName: string,
      querySets: QueryConstraint[][],
      onData: (items: T[]) => void
    ) => {
      const bucketMap = new Map<number, T[]>();
      const emitMerged = () => {
        const merged = new Map<string, T>();
        querySets.forEach((_, idx) => {
          (bucketMap.get(idx) || []).forEach((item) => {
            merged.set(item.id, item);
          });
        });
        onData(Array.from(merged.values()));
      };
      querySets.forEach((constraints, idx) => {
        unsubs.push(
          onSnapshot(
            query(collection(db, collectionName), ...constraints),
            (snap) => {
              bucketMap.set(
                idx,
                snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }))
              );
              emitMerged();
            },
            (err) => {
              console.warn(`[EduPulse] Scoped subscription (${collectionName}#${idx}):`, err.message);
            }
          )
        );
      });
    };

    unsubs.push(
      subscribeCollection<PrivateNote>('privateNotes', [where('uid', '==', user.uid)], setPrivateNotes)
    );
    unsubs.push(
      subscribeCollection<TimetableSlot>(
        'timetables',
        isStaff ? [] : [where('publishedToCalendar', 'in', [true, false])],
        setTimetables
      )
    );
    unsubs.push(
      subscribeCollection<StudentTodo>('studentTodos', [where('uid', '==', user.uid)], setStudentTodos)
    );
    unsubs.push(
      subscribeCollection<ArcadeScore>(
        'arcadeScores',
        [where('gameKey', 'in', ['word_lab', 'math_sprint', 'flashcards', 'memory_match'])],
        setArcadeScores
      )
    );

    if (user.role === 'ADMINISTRATOR') {
      unsubs.push(subscribeCollection<SchoolClass>('classes', [], setClasses));
      unsubs.push(subscribeCollection<Gradebook>('gradebooks', [], setGradebooks));
      unsubs.push(subscribeCollection<ClassLeaderboardEntry>('classLeaderboardEntries', [], setClassLeaderboardEntries));
    } else {
      const classQueries: QueryConstraint[][] = [
        [where('allowedDomains', 'array-contains', effectiveDomain)],
        [where('invitedStudentIds', 'array-contains', user.uid)],
        [where('visibilityScope', '==', 'PUBLIC')],
      ];
      if (user.role === 'TEACHER') {
        classQueries.push([where('teacherId', '==', user.uid)]);
      }
      subscribeMergedCollection<SchoolClass>('classes', classQueries, setClasses);

      const gradebookQueries: QueryConstraint[][] = [
        [where('allowedDomains', 'array-contains', effectiveDomain)],
        [where('invitedStudentIds', 'array-contains', user.uid)],
      ];
      if (user.role === 'TEACHER') {
        gradebookQueries.push([where('teacherId', '==', user.uid)]);
      }
      subscribeMergedCollection<Gradebook>('gradebooks', gradebookQueries, setGradebooks);

      if (user.role === 'TEACHER') {
        subscribeMergedCollection<ClassLeaderboardEntry>(
          'classLeaderboardEntries',
          [
            [where('updatedBy', '==', user.uid)],
            [where('allowedDomains', 'array-contains', effectiveDomain)],
          ],
          setClassLeaderboardEntries
        );
      } else {
        subscribeMergedCollection<ClassLeaderboardEntry>(
          'classLeaderboardEntries',
          [
            [where('studentId', '==', user.uid)],
            [where('allowedDomains', 'array-contains', effectiveDomain)],
            [where('invitedStudentIds', 'array-contains', user.uid)],
          ],
          setClassLeaderboardEntries
        );
      }
    }

    unsubs.push(subscribeCollection<Subject>('subjects', [where('code', '!=', '')], setSubjects));
    unsubs.push(subscribeCollection<AcademicYear>('academicYears', [where('isCurrent', 'in', [true, false])], setAcademicYears));
    unsubs.push(subscribeCollection<Term>('terms', [where('status', 'in', ['UPCOMING', 'ACTIVE', 'COMPLETED'])], setTerms));
    unsubs.push(subscribeCollection<LibraryBook>('books', [where('resourceType', 'in', ['PHYSICAL_BOOK', 'DIGITAL_TEXTBOOK', 'PDF_GUIDE'])], setBooks));
    unsubs.push(subscribeCollection<LabEquipment>('labEquipment', [where('category', 'in', ['Biology', 'Chemistry', 'Physics', 'Electronics'])], setLabEquipment));
    unsubs.push(subscribeCollection<Club>('clubs', [where('status', 'in', ['Recruiting', 'Active', 'Archived'])], setClubs));
    unsubs.push(subscribeCollection<SchoolEvent>('events', [where('category', 'in', ['Academics', 'Sports', 'Clubs', 'School Holiday', 'Urgent'])], setEvents));
    if (isStaff) {
      unsubs.push(subscribeCollection<AttendanceSession>('attendanceSessions', [where('status', 'in', ['OPEN', 'CLOSED'])], setAttendanceSessions));
      unsubs.push(subscribeCollection<AttendanceSessionSecret>('attendanceSessionSecrets', [], setAttendanceSessionSecrets));
    } else {
      subscribeMergedCollection<AttendanceSession>(
        'attendanceSessions',
        [
          [where('allowedDomains', 'array-contains', effectiveDomain)],
          [where('invitedStudentIds', 'array-contains', user.uid)],
        ],
        setAttendanceSessions
      );
      setAttendanceSessionSecrets([]);
    }

    unsubs.push(
      subscribeCollection<CalendarNote>(
        'calendarNotes',
        [where('ownerId', '==', user.uid)],
        setCalendarNotes
      )
    );
    unsubs.push(
      subscribeCollection<CalendarReminder>(
        'calendarReminders',
        [where('ownerId', '==', user.uid)],
        setCalendarReminders
      )
    );
    unsubs.push(
      subscribeCollection<AIStudioCreation>(
        'aiStudioCreations',
        [where('ownerId', '==', user.uid)],
        setAiCreations
      )
    );
    unsubs.push(
      subscribeCollection<NotificationItem>(
        'notifications',
        [where('recipientId', '==', user.uid)],
        setNotifications
      )
    );
    unsubs.push(
      subscribeCollection<DriveNetworkSubscription>(
        'driveNetworkSubscriptions',
        [where('subscriberId', '==', user.uid)],
        setDriveNetworkSubscriptions
      )
    );
    unsubs.push(
      subscribeCollection<DriveSavedCopy>(
        'driveSavedCopies',
        [where('ownerId', '==', user.uid)],
        setDriveSavedCopies
      )
    );

    if (user.role === 'STUDENT') {
      unsubs.push(
        subscribeCollection<Enrollment>(
          'enrollments',
          [where('studentId', '==', user.uid)],
          setEnrollments
        )
      );
      unsubs.push(
        subscribeCollection<Assignment>(
          'assignments',
          [where('published', '==', true)],
          setAssignments
        )
      );
      unsubs.push(
        subscribeCollection<Assessment>(
          'assessments',
          [where('published', '==', true)],
          setAssessments
        )
      );
      unsubs.push(
        subscribeCollection<Submission>(
          'submissions',
          [where('studentId', '==', user.uid)],
          setSubmissions
        )
      );
      unsubs.push(
        subscribeCollection<GradeRecord>(
          'grades',
          [where('studentId', '==', user.uid)],
          setGrades
        )
      );
      unsubs.push(
        subscribeCollection<GraderPromotion>(
          'gradersPromotions',
          [where('studentId', '==', user.uid)],
          setGradersPromotions
        )
      );
      unsubs.push(
        subscribeCollection<TranscriptRecord>(
          'transcriptRecords',
          [where('studentId', '==', user.uid)],
          setTranscriptRecords
        )
      );
      unsubs.push(
        subscribeCollection<AttendanceRecord>(
          'attendanceRecords',
          [where('studentId', '==', user.uid)],
          setAttendanceRecords
        )
      );
      unsubs.push(
        subscribeCollection<BorrowingRecord>(
          'borrowingRecords',
          [where('studentId', '==', user.uid)],
          setBorrowings
        )
      );
      unsubs.push(
        subscribeCollection<LabReservation>(
          'labReservations',
          [where('requesterId', '==', user.uid)],
          setLabReservations
        )
      );
      unsubs.push(
        subscribeCollection<StudyPlan>(
          'studyPlans',
          [where('studentId', '==', user.uid)],
          setStudyPlans
        )
      );
      unsubs.push(
        subscribeCollection<WellbeingEntry>(
          'wellbeingEntries',
          [where('studentId', '==', user.uid)],
          setWellbeingEntries
        )
      );
      unsubs.push(
        subscribeCollection<WellbeingRequest>(
          'wellbeingRequests',
          [where('studentId', '==', user.uid)],
          setWellbeingRequests
        )
      );
      unsubs.push(
        subscribeCollection<Announcement>(
          'announcements',
          [where('audience', 'in', ['everyone', 'students', 'class'])],
          setAnnouncements
        )
      );
      unsubs.push(
        subscribeCollection<InnovationProject>(
          'innovationProjects',
          [where('status', 'in', ['SUBMITTED', 'APPROVED', 'FEATURED'])],
          setProjects
        )
      );
      unsubs.push(
        subscribeCollection<DriveFolder>(
          'driveFolders',
          [where('visibility', 'in', ['CLASS', 'SCHOOL'])],
          setDriveFolders
        )
      );
      unsubs.push(
        subscribeCollection<DriveResource>(
          'driveResources',
          [where('visibility', 'in', ['CLASS', 'SCHOOL'])],
          setDriveResources
        )
      );
      unsubs.push(
        subscribeCollection<ClassChatMessage>(
          'classMessages',
          [where('channelId', '!=', 'staff_lounge')],
          setClassMessages
        )
      );
      unsubs.push(
        subscribeCollection<DriveNetwork>(
          'driveNetworks',
          [where('discoveryMode', '==', 'DISCOVERABLE')],
          setDiscoverableNetworks
        )
      );
      unsubs.push(
        subscribeCollection<DriveNetwork>(
          'driveNetworks',
          [where('ownerId', '==', user.uid)],
          setOwnedNetworks
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, 'driveNetworkLeads', user.uid),
          (snap) => {
            setIsApprovedNetworkLead(snap.exists());
            setDriveNetworkLeads(snap.exists() ? [{ ...(snap.data() as DriveNetworkLead), id: snap.id }] : []);
          },
          () => {}
        )
      );
      unsubs.push(
        subscribeCollection<WorkflowRun>(
          'workflowRuns',
          [where('actorId', '==', user.uid)],
          setWorkflowRuns
        )
      );
    }

    if (isStaff) {
      const scopeCampusId = user.role === 'TEACHER' ? user.schoolId || '' : '';
      const belongsToCampus = (item: { schoolId?: string; creatorId?: string; ownerId?: string }) => {
        if (!scopeCampusId) return true;
        if (item.schoolId) return item.schoolId === scopeCampusId;
        return item.creatorId === user.uid || item.ownerId === user.uid || true;
      };

      unsubs.push(
        subscribeCollection<UserProfile>('users', [], (items) => {
          const filtered = scopeCampusId
            ? items.filter((u) => !u.schoolId || u.schoolId === scopeCampusId || u.uid === user.uid)
            : items;
          setAllUsers(
            user.role === 'ADMINISTRATOR'
              ? filtered
              : filtered.map((u) => ({ ...u, studentNumber: undefined }))
          );
        })
      );
      unsubs.push(
        subscribeCollection<Enrollment>('enrollments', [], (items) =>
          setEnrollments(items.filter((e) => !scopeCampusId || !e.schoolId || e.schoolId === scopeCampusId))
        )
      );
      unsubs.push(
        subscribeCollection<Assignment>('assignments', [], (items) =>
          setAssignments(items.filter(belongsToCampus))
        )
      );
      unsubs.push(
        subscribeCollection<Assessment>('assessments', [], (items) =>
          setAssessments(items.filter(belongsToCampus))
        )
      );
      unsubs.push(
        subscribeCollection<Submission>('submissions', [], (items) =>
          setSubmissions(items.filter((s) => !scopeCampusId || !s.schoolId || s.schoolId === scopeCampusId))
        )
      );
      if (user.role === 'ADMINISTRATOR') {
        unsubs.push(
          subscribeCollection<GradeRecord>('grades', [], (items) =>
            setGrades(items.filter((g) => !scopeCampusId || !g.schoolId || g.schoolId === scopeCampusId))
          )
        );
      } else {
        subscribeMergedCollection<GradeRecord>(
          'grades',
          [
            [where('recordedBy', '==', user.uid)],
            [where('orgDomain', '==', effectiveDomain)],
          ],
          (items) =>
            setGrades(items.filter((g) => !scopeCampusId || !g.schoolId || g.schoolId === scopeCampusId))
        );
      }
      unsubs.push(
        subscribeCollection<GraderPromotion>('gradersPromotions', [], (items) =>
          setGradersPromotions(items.filter((p) => !scopeCampusId || !p.schoolId || p.schoolId === scopeCampusId))
        )
      );
      unsubs.push(
        subscribeCollection<TranscriptRecord>('transcriptRecords', [], (items) =>
          setTranscriptRecords(items.filter((t) => !scopeCampusId || !t.schoolId || t.schoolId === scopeCampusId))
        )
      );
      unsubs.push(
        subscribeCollection<AttendanceRecord>('attendanceRecords', [], (items) =>
          setAttendanceRecords(items.filter((a) => !scopeCampusId || !a.schoolId || a.schoolId === scopeCampusId))
        )
      );
      unsubs.push(subscribeCollection<AttendanceAuditLog>('attendanceAuditLogs', [], setAttendanceAuditLogs));
      unsubs.push(subscribeCollection<BorrowingRecord>('borrowingRecords', [], setBorrowings));
      unsubs.push(subscribeCollection<LabReservation>('labReservations', [], setLabReservations));
      unsubs.push(subscribeCollection<Announcement>('announcements', [], setAnnouncements));
      unsubs.push(subscribeCollection<InnovationProject>('innovationProjects', [], setProjects));
      unsubs.push(
        subscribeCollection<DriveFolder>('driveFolders', [], (items) =>
          setDriveFolders(items.filter(belongsToCampus))
        )
      );
      unsubs.push(
        subscribeCollection<DriveResource>('driveResources', [], (items) =>
          setDriveResources(items.filter(belongsToCampus))
        )
      );
      unsubs.push(subscribeCollection<DriveNetwork>('driveNetworks', [], setDiscoverableNetworks));
      unsubs.push(subscribeCollection<DriveNetworkLead>('driveNetworkLeads', [], setDriveNetworkLeads));
      setOwnedNetworks([]);
      setIsApprovedNetworkLead(true);
      unsubs.push(subscribeCollection<ClassChatMessage>('classMessages', [], setClassMessages));
      unsubs.push(subscribeCollection<WorkflowRun>('workflowRuns', [], setWorkflowRuns));
    }

    if (user.role === 'ADMINISTRATOR') {
      setIsCounselor(true);
      unsubs.push(subscribeCollection<WellbeingRequest>('wellbeingRequests', [], setWellbeingRequests));
      unsubs.push(subscribeCollection<AuditLogEntry>('auditLogs', [], setAuditLogs));
      unsubs.push(subscribeCollection<CounselorMarker>('counselors', [], setCounselors));
      unsubs.push(subscribeCollection<SchoolConnectionRequest>('schoolConnectionRequests', [], setConnectionRequests));
      unsubs.push(subscribeCollection<PrivateCampusJoinRequest>('privateCampusJoinRequests', [], setPrivateCampusRequests));
      unsubs.push(subscribeCollection<AIPrivilegeRule>('aiPrivileges', [], setAiPrivileges));
      unsubs.push(subscribeCollection<SchoolSecret>('schoolSecrets', [], setSchoolSecrets));
    } else {
      unsubs.push(
        subscribeCollection<SchoolConnectionRequest>(
          'schoolConnectionRequests',
          [where('requesterUid', '==', user.uid)],
          setConnectionRequests
        )
      );
      unsubs.push(
        subscribeCollection<PrivateCampusJoinRequest>(
          'privateCampusJoinRequests',
          [where('applicantUid', '==', user.uid)],
          setPrivateCampusRequests
        )
      );
    }
    let privCancelled = false;
    let counselorCancelled = false;
    let privUnsub: (() => void) | null = null;
    let counselorUnsub: (() => void) | null = null;

    if (user.role === 'TEACHER') {
      getDoc(doc(db, 'counselors', user.uid))
        .then((snap) => {
          if (counselorCancelled) return;
          if (snap.exists()) {
            setIsCounselor(true);
            counselorUnsub = subscribeCollection<WellbeingRequest>('wellbeingRequests', [], setWellbeingRequests);
          }
        })
        .catch(() => {});
    }

    if (user.email) {
      resolveEmailPrivilegeId(user.email)
        .then((privId) => {
          if (privCancelled || !privId) return;
          privUnsub = onSnapshot(
            doc(db, 'aiPrivileges', privId),
            (snap) => {
              setMyAiPrivilege(
                snap.exists() ? ({ id: snap.id, ...snap.data() } as AIPrivilegeRule) : null
              );
            },
            () => {}
          );
        })
        .catch(() => {});
    }

    getDoc(doc(db, 'userPrivate', user.uid))
      .then((snap) => {
        if (snap.exists()) {
          setPrivateProfile(snap.data() as UserPrivate);
        }
      })
      .catch(() => {});

    return () => {
      privCancelled = true;
      counselorCancelled = true;
      if (privUnsub) privUnsub();
      if (counselorUnsub) counselorUnsub();
      unsubs.forEach((u) => u());
    };
  }, [user, gateBlocked]);

  // Reset welcome dialog check whenever signed-in user changes
  useEffect(() => {
    try {
      setShowWelcomeModal(window.sessionStorage.getItem(`edupulse_welcomed_${user.uid}`) !== '1');
    } catch {
      setShowWelcomeModal(true);
    }
  }, [user.uid]);

  // Hydrate any enrolled classes or gradebooks for invited join-code students outside same domain
  useEffect(() => {
    if (!user || user.role !== 'STUDENT' || gateBlocked) return;
    const knownClassIds = new Set(classes.map((c) => c.id));
    const missingClassIds = enrollments
      .filter((e) => e.studentId === user.uid && e.status === 'ACTIVE' && e.classId && !knownClassIds.has(e.classId))
      .map((e) => e.classId);

    const knownGradebookIds = new Set(gradebooks.map((g) => g.id));
    const missingGradebookIds = Array.from(
      new Set(
        grades
          .filter((g) => g.studentId === user.uid && g.gradebookId && !knownGradebookIds.has(g.gradebookId))
          .map((g) => g.gradebookId as string)
      )
    );

    if (missingClassIds.length === 0 && missingGradebookIds.length === 0) return;

    let cancelled = false;
    if (missingClassIds.length > 0) {
      Promise.all(
        missingClassIds.map((cid) =>
          getDoc(doc(db, 'classes', cid))
            .then((snap) => (snap.exists() ? ({ ...(snap.data() as SchoolClass), id: snap.id }) : null))
            .catch(() => null)
        )
      ).then((loaded) => {
        if (cancelled) return;
        const valid = loaded.filter((c): c is SchoolClass => Boolean(c));
        if (valid.length > 0) {
          setClasses((prev) => {
            const map = new Map(prev.map((p) => [p.id, p]));
            valid.forEach((v) => map.set(v.id, v));
            return Array.from(map.values());
          });
        }
      });
    }

    if (missingGradebookIds.length > 0) {
      Promise.all(
        missingGradebookIds.map((gid) =>
          getDoc(doc(db, 'gradebooks', gid))
            .then((snap) => (snap.exists() ? ({ ...(snap.data() as Gradebook), id: snap.id }) : null))
            .catch(() => null)
        )
      ).then((loaded) => {
        if (cancelled) return;
        const valid = loaded.filter((g): g is Gradebook => Boolean(g));
        if (valid.length > 0) {
          setGradebooks((prev) => {
            const map = new Map(prev.map((p) => [p.id, p]));
            valid.forEach((v) => map.set(v.id, v));
            return Array.from(map.values());
          });
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [user, gateBlocked, enrollments, classes, grades, gradebooks]);

  // Resolve any KEY_ONLY Hope Drive networks the user has subscribed to
  useEffect(() => {
    if (!user || driveNetworkSubscriptions.length === 0) {
      setSubscribedPrivateNetworks([]);
      return;
    }
    const knownIds = new Set([...discoverableNetworks, ...ownedNetworks].map((n) => n.id));
    const missingIds = driveNetworkSubscriptions
      .map((s) => s.networkId)
      .filter((id) => id && !knownIds.has(id));
    if (missingIds.length === 0) return;

    let cancelled = false;
    Promise.all(
      missingIds.map((nid) =>
        getDoc(doc(db, 'driveNetworks', nid))
          .then((snap) => (snap.exists() ? ({ ...(snap.data() as DriveNetwork), id: snap.id }) : null))
          .catch(() => null)
      )
    ).then((loaded) => {
      if (cancelled) return;
      const valid = loaded.filter((n): n is DriveNetwork => Boolean(n));
      if (valid.length > 0) {
        setSubscribedPrivateNetworks((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]));
          valid.forEach((v) => map.set(v.id, v));
          return Array.from(map.values());
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, driveNetworkSubscriptions, discoverableNetworks, ownedNetworks]);

  // Global Real-Time Calendar Notification Reminder Engine (active across all portal tabs)
  useEffect(() => {
    const evaluateDueReminders = async () => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      for (const rem of calendarReminders) {
        if (rem.status !== 'SCHEDULED' && rem.status !== 'SNOOZED') continue;
        if (firingReminderIdsRef.current.has(rem.id)) continue;
        const dueMs = new Date(rem.triggerAtIso).getTime();
        if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;

        firingReminderIdsRef.current.add(rem.id);
        try {
          const ringtone: BellRingtoneId = rem.ringtone || notifPrefs.ringtone || 'brass_school_bell';
          const volumePct = typeof rem.volumePct === 'number' ? rem.volumePct : notifPrefs.volumePct || 140;
          const repeatUntilDismissed =
            rem.repeatUntilDismissed ?? notifPrefs.repeatUntilDismissed ?? true;

          if (rem.soundEnabled !== false) {
            startRepeatingBellAlarm({ ringtone, volumePct, repeatUntilDismissed });
            setActiveRingingReminder({
              id: rem.id,
              title: rem.title,
              targetDate: rem.targetDate,
              notes: rem.notes,
              ringtone,
              volumePct,
            });
          } else {
            triggerMobileBellVibration(false);
          }
          notify(`Reminder: ${rem.title}`, 'info');

          if (
            rem.channelBrowser &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification(`EduPulse Bell Reminder · ${rem.title}`, {
                body: rem.notes || `Scheduled for ${rem.targetDate}`,
                icon: '/edupulse-logo.png',
                requireInteraction: repeatUntilDismissed,
              });
            } catch {
              // Ignore restricted notification contexts
            }
          }

          if (rem.channelInApp) {
            await createRecord('notifications', {
              recipientId: user.uid,
              type: 'CALENDAR',
              title: `Calendar Reminder: ${rem.title}`.slice(0, 140),
              body: (rem.notes || `Scheduled for ${rem.targetDate}`).slice(0, 500),
              read: false,
              linkTab: 'calendar',
            }).catch(() => {});
          }

          if (rem.recurrence === 'DAILY' || rem.recurrence === 'WEEKLY') {
            const stepMs = (rem.recurrence === 'DAILY' ? 1 : 7) * 86400_000;
            let nextMs = dueMs + stepMs;
            while (nextMs <= nowMs) {
              nextMs += stepMs;
            }
            const nextIso = new Date(nextMs).toISOString();
            await updateRecord('calendarReminders', rem.id, {
              status: 'SCHEDULED',
              triggerAtIso: nextIso,
              targetDate: nextIso.slice(0, 10),
              triggeredAt: nowIso,
            }).catch(() => {});
          } else {
            await updateRecord('calendarReminders', rem.id, {
              status: 'TRIGGERED',
              triggeredAt: nowIso,
            }).catch(() => {});
          }
        } finally {
          window.setTimeout(() => {
            firingReminderIdsRef.current.delete(rem.id);
          }, 5000);
        }
      }
    };

    void evaluateDueReminders();
    const timer = window.setInterval(() => {
      void evaluateDueReminders();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [calendarReminders, notifPrefs, user.uid]);

  const urgentAnnouncement = useMemo(
    () => announcements.find((a) => a.priority === 'Urgent'),
    [announcements]
  );

  const unreadNotifs = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Global Search Results (Permission-scoped in memory from live role-filtered collections)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{ label: string; category: string; tab: PortalTab }> = [];

    classes
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((c) => results.push({ label: c.name, category: 'Class', tab: user.role === 'STUDENT' ? 'learning' : 'classes' }));

    assignments
      .filter((a) => a.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((a) => results.push({ label: a.title, category: 'Assignment', tab: 'assignments' }));

    books
      .filter((b) => b.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((b) => results.push({ label: b.title, category: 'Library', tab: 'library' }));

    events
      .filter((e) => e.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((e) => results.push({ label: e.title, category: 'Event', tab: 'calendar' }));

    clubs
      .filter((cl) => cl.name.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((cl) => results.push({ label: cl.name, category: 'Club', tab: 'innovation' }));

    assessments
      .filter((as) => as.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((as) =>
        results.push({
          label: as.title,
          category: 'Assessment',
          tab: user.role === 'STUDENT' ? 'assessments' : 'gradebook',
        })
      );

    driveResources
      .filter((dr) => dr.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((dr) => results.push({ label: dr.title, category: `Hope Drive · ${dr.fileType}`, tab: 'edu_drive' }));

    return results.slice(0, 8);
  }, [searchQuery, classes, assignments, books, events, clubs, assessments, driveResources, user.role]);

  // Command Palette Search Items (Modules + Live Workspace Records)
  const commandItems = useMemo(() => {
    const baseModules: Array<{ label: string; category: string; tab: PortalTab }> = [
      ...navItems.map((n) => ({ label: n.label, category: 'Module', tab: n.id })),
      { label: 'My Profile & Workspace OAuth', category: 'Account', tab: 'profile' },
      { label: 'Accessibility & Display Settings', category: 'Preferences', tab: 'settings' },
      { label: 'Legal, Privacy & Support', category: 'Compliance', tab: 'legal' },
    ];
    const q = commandQuery.trim().toLowerCase();
    const recordMatches: Array<{ label: string; category: string; tab: PortalTab }> = [];
    if (q.length >= 1) {
      classes
        .filter((c) => c.name.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((c) => recordMatches.push({ label: c.name, category: 'Class', tab: user.role === 'STUDENT' ? 'learning' : 'classes' }));
      assignments
        .filter((a) => a.title.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((a) => recordMatches.push({ label: a.title, category: 'Assignment', tab: 'assignments' }));
      assessments
        .filter((as) => as.title.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((as) => recordMatches.push({ label: as.title, category: 'Assessment', tab: user.role === 'STUDENT' ? 'assessments' : 'gradebook' }));
      driveResources
        .filter((dr) => dr.title.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((dr) => recordMatches.push({ label: dr.title, category: `Hope Drive · ${dr.fileType}`, tab: 'edu_drive' }));
      books
        .filter((b) => b.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((b) => recordMatches.push({ label: b.title, category: 'Library', tab: 'library' }));
      events
        .filter((ev) => ev.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((ev) => recordMatches.push({ label: ev.title, category: 'Event', tab: 'calendar' }));
    }
    const filteredModules = q
      ? baseModules.filter(
          (m) => m.label.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
        )
      : baseModules;
    return [...filteredModules, ...recordMatches].slice(0, 12);
  }, [commandQuery, navItems, classes, assignments, assessments, driveResources, books, events, user.role]);

  const isHomeAccount = isHomeAccountUser(user);
  const campusTinted = !isHomeAccount && Boolean(campusAccentPalette);

  // Global Keyboard Navigation: Cmd/Ctrl + K Command Palette & Escape closing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((open) => !open);
        setCommandQuery('');
        setCommandIdx(0);
      } else if (e.key === 'Escape') {
        if (showCommandPalette) {
          setShowCommandPalette(false);
        } else if (showNotifications) {
          setShowNotifications(false);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCommandPalette, showNotifications, mobileMenuOpen]);

  // Teacher Three-Pane Inspector Derived Data
  const activeTeacherClass = useMemo(
    () => classes.find((c) => c.id === selectedTeacherClassId) || null,
    [classes, selectedTeacherClassId]
  );

  const inspectorRoster = useMemo(() => {
    const relevantEnrollments = selectedTeacherClassId
      ? enrollments.filter((e) => e.classId === selectedTeacherClassId)
      : enrollments;
    const seen = new Set<string>();
    return relevantEnrollments
      .filter((e) => {
        if (seen.has(e.studentId)) return false;
        seen.add(e.studentId);
        return true;
      })
      .slice(0, 8);
  }, [enrollments, selectedTeacherClassId]);

  const inspectorPendingSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.status !== 'GRADED' &&
          (!selectedTeacherClassId || s.classId === selectedTeacherClassId)
      ),
    [submissions, selectedTeacherClassId]
  );

  const inspectorSharedFiles = useMemo(() => {
    const matched = selectedTeacherClassId
      ? driveResources.filter((r) => r.classId === selectedTeacherClassId || r.visibility === 'SCHOOL')
      : driveResources;
    return matched.slice(0, 6);
  }, [driveResources, selectedTeacherClassId]);

  const filteredRailClasses = useMemo(() => {
    const q = railFilter.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.subjectName || '').toLowerCase().includes(q) ||
        c.gradeLevel.toLowerCase().includes(q)
    );
  }, [classes, railFilter]);

  const activeNavLabel =
    navItems.find((n) => n.id === activeTab)?.label ||
    (activeTab === 'home_hub'
      ? 'Home Hub'
      : activeTab === 'timetable'
      ? 'Weekly Timetable'
      : activeTab === 'todos'
      ? 'To-Do List'
      : activeTab === 'profile'
      ? 'My Profile'
      : activeTab === 'settings'
      ? 'Accessibility & Settings'
      : activeTab === 'legal'
      ? 'Legal & Support'
      : 'EduPulse');

  const handleSavePrivateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrivate(true);
    try {
      await setDoc(doc(db, 'userPrivate', user.uid), {
        uid: user.uid,
        email: user.email,
        phone: privateProfile.phone || '',
        guardianName: privateProfile.guardianName || '',
        guardianPhone: privateProfile.guardianPhone || '',
        address: privateProfile.address || '',
        emergencyNotes: privateProfile.emergencyNotes || '',
        updatedAt: serverTimestamp(),
      });
      notify('Private contact profile saved securely.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save private profile.', 'error');
    } finally {
      setSavingPrivate(false);
    }
  };

  const [homeLogoPref, setHomeLogoPref] = useHomeLogoPreference(user.uid);

  const activeSchoolBrand = useMemo(
    () =>
      resolveSchoolLogo({
        schoolId: activeTeacherClass?.schoolId || user.schoolId,
        schoolName: activeTeacherClass?.schoolName || user.schoolName,
        schools,
      }),
    [activeTeacherClass, user.schoolId, user.schoolName, schools]
  );

  const activePortalTheme = user.role.toLowerCase();

  useEffect(() => {
    let cancelled = false;
    if (isHomeAccount) {
      setCampusAccentPalette(null);
      return;
    }
    const presetHex = effectivePermissions.matchedSchool?.brandAccentColor;
    extractLogoAccentPalette(
      activeSchoolBrand.src,
      effectivePermissions.matchedSchool?.name || user.schoolName,
      presetHex
    )
      .then((pal) => {
        if (!cancelled) setCampusAccentPalette(pal);
      })
      .catch(() => {
        if (!cancelled) setCampusAccentPalette(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isHomeAccount,
    activeSchoolBrand.src,
    effectivePermissions.matchedSchool?.name,
    effectivePermissions.matchedSchool?.brandAccentColor,
    user.schoolName,
  ]);

  if (gateBlocked) {
    return (
      <HomeAccountGateModal
        user={user}
        onSkipOptional={() => setOptionalGateDismissed(true)}
        onVerified={() => notify('School account linked! Campus resources unlocked.', 'success')}
        onSignOut={() => logoutSchoolSession()}
        notify={notify}
      />
    );
  }

  return (
    <div
      data-portal-theme={activePortalTheme}
      data-campus-tinted={campusTinted ? 'true' : 'false'}
      style={
        campusTinted && campusAccentPalette
          ? ({
              '--campus-accent': campusAccentPalette.accent,
              '--campus-accent-hover': campusAccentPalette.hover,
              '--campus-accent-soft': campusAccentPalette.soft,
              '--campus-accent-text': campusAccentPalette.text,
              '--campus-accent-border': campusAccentPalette.border,
            } as React.CSSProperties)
          : undefined
      }
      className={`flex min-h-screen bg-[#F8FAFC] text-slate-900 dark:bg-[#0B1220] dark:text-slate-100 ${
        reduceMotion ? 'calm' : ''
      } ${textScale === 'lg' ? 'text-[15px]' : textScale === 'sm' ? 'text-[13px]' : ''}`}
    >
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Workspace Outer Frame */}
      <div className="flex min-w-0 flex-1">
        {/* Collapsible Vertical Left Sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200 bg-white transition-all duration-200 dark:border-slate-800 dark:bg-[#111B2E] lg:sticky lg:top-0 lg:h-screen ${
            sidebarCollapsed ? 'w-20' : isTeacherStudio ? 'w-72' : 'w-64'
          } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
        >
          {/* Brand Header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="flex items-center gap-2.5 overflow-hidden text-left"
            >
              <BrandLogo
                src={EDUPULSE_LOGO_SRC}
                alt="EduPulse"
                fallbackSrc={EDUPULSE_LOGO_SRC}
                className="h-9 w-12 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain shadow-xs dark:border-slate-700"
              />
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {isHomeAccount
                      ? isTeacherStudio
                        ? 'EduPulse Studio'
                        : 'EduPulse Home'
                      : user.role === 'STUDENT'
                      ? effectivePermissions.matchedSchool?.name || user.schoolName || 'EduPulse'
                      : isTeacherStudio
                      ? 'EduPulse Studio'
                      : 'EduPulse'}
                  </div>
                  <div className={`truncate text-[11px] font-semibold ${palette.primaryText}`}>
                    {palette.label}
                  </div>
                </div>
              )}
            </button>
            <div className="flex items-center gap-1">
              {isTeacherStudio && !sidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => setActiveTab('gradebook')}
                  title="New Assessment"
                  className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                aria-label="Toggle sidebar"
                className="hidden rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:block"
              >
                {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Teacher Rail Search + Cohort Context List */}
          {isTeacherStudio && !sidebarCollapsed && (
            <div className="border-b border-slate-100 px-3 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  value={railFilter}
                  onChange={(e) => setRailFilter(e.target.value)}
                  placeholder="Filter cohorts or channels..."
                  className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none dark:text-slate-100"
                />
              </div>
              <div className="mt-3 flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <span>Active Cohorts</span>
                <span className="font-mono tabular-nums">{classes.length}</span>
              </div>
              <div className="mt-1.5 max-h-44 space-y-1 overflow-y-auto pr-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedTeacherClassId('')}
                  className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                    selectedTeacherClassId === ''
                      ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-200 dark:bg-teal-950/50 dark:text-teal-100 dark:ring-teal-800'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-[10px] font-bold text-white">
                      ALL
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold">All Campus Cohorts</div>
                      <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {submissions.filter((s) => s.status !== 'GRADED').length} submissions waiting
                      </div>
                    </div>
                  </div>
                </button>

                {filteredRailClasses.map((cls, idx) => {
                  const active = selectedTeacherClassId === cls.id;
                  const classPending = submissions.filter(
                    (s) => s.classId === cls.id && s.status !== 'GRADED'
                  ).length;
                  const classStudents = enrollments.filter((e) => e.classId === cls.id).length;
                  const badgeTones = [
                    'bg-blue-700',
                    'bg-emerald-700',
                    'bg-amber-700',
                    'bg-teal-700',
                  ];
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => setSelectedTeacherClassId(cls.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        active
                          ? 'bg-slate-100 text-slate-900 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            badgeTones[idx % badgeTones.length]
                          } text-[10px] font-bold text-white`}
                        >
                          {cls.gradeLevel}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{cls.name}</div>
                          <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                            {classStudents} students · {cls.room}
                          </div>
                        </div>
                      </div>
                      {classPending > 0 && (
                        <span className="ml-1 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-rose-600 px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                          {classPending}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Navigation */}
          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
            {isTeacherStudio && !sidebarCollapsed && (
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Workspaces
              </div>
            )}
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? palette.activeNav
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {/* Bottom Utility Links */}
          <div className="space-y-1 border-t border-slate-100 px-3 py-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setActiveTab('profile');
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium ${
                activeTab === 'profile'
                  ? palette.activeNav
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <UserIcon className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>My Profile</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium ${
                activeTab === 'settings'
                  ? palette.activeNav
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Settings & Accessibility</span>}
            </button>
            <button
              type="button"
              onClick={() => logoutSchoolSession()}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        {/* Main Content Wrapper */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar (3 zones) */}
          <header className="safe-top sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-md dark:border-slate-800 dark:bg-[#111B2E]/90 sm:px-6">
            {/* Left: Mobile Trigger & Active Class/Breadcrumb */}
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2.5">
                {!isHomeAccount && (
                  <BrandLogo
                    src={activeSchoolBrand.src}
                    alt={activeSchoolBrand.alt}
                    fallbackSrc={EDUPULSE_LOGO_SRC}
                    schoolName={activeSchoolBrand.schoolName}
                    schoolCode={effectivePermissions.matchedSchool?.code}
                    className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 object-contain shadow-xs dark:border-slate-700"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 truncate text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {activeTeacherClass ? activeTeacherClass.name : user.schoolName || 'EduPulse Inter-School'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">/</span>
                    <span className="truncate font-semibold text-slate-900 dark:text-white">
                      {activeNavLabel}
                    </span>
                  </div>
                  {!isHomeAccount && effectivePermissions.orgDomain && (
                    <div className="truncate font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Verified Domain · {effectivePermissions.orgDomain}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Center: Global Search + Quick Jump */}
            <div className="relative hidden max-w-md flex-1 items-center gap-2 md:flex">
              <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-1.5 transition focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950/80 dark:focus-within:border-blue-400 dark:focus-within:bg-slate-950">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search classes, assessments, Hope Drive..."
                  className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none dark:text-white"
                />
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search">
                    <X className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setCommandQuery('');
                  setCommandIdx(0);
                  setShowCommandPalette(true);
                }}
                title={`Open Command Palette (${shortcutLabel})`}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Command className="h-3 w-3" />
                <span>{shortcutLabel}</span>
              </button>
              {searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-11 z-40 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  {searchResults.map((r, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setActiveTab(r.tab);
                        setSearchQuery('');
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="font-medium text-slate-900 dark:text-white">{r.label}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">{r.category}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Actions & User Identity */}
            <div className="flex shrink-0 items-center gap-2">
              <PWAInstallButton compact />
              <span className="hidden font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400 sm:inline">
                {clockText}
              </span>

              <button
                type="button"
                onClick={() => setShowPrivatePad(true)}
                aria-label="Open Private Notes Pad"
                title="Private Notes Pad (Personal & Saved)"
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70"
              >
                <StickyNote className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Notes</span>
                {privateNotes.length > 0 && (
                  <span className="rounded bg-amber-200/80 px-1 font-mono text-[10px] font-bold text-amber-900 tabular-nums dark:bg-amber-900/60 dark:text-amber-100">
                    {privateNotes.length}
                  </span>
                )}
              </button>

              {isTeacherStudio && (
                <button
                  type="button"
                  onClick={() => setShowRightInspector((v) => !v)}
                  aria-label="Toggle right inspector"
                  title="Toggle Class Inspector & Shared Files"
                  className={`hidden rounded-xl border p-2 transition xl:inline-flex ${
                    showRightInspector
                      ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <PanelRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleDark}
                aria-label="Toggle dark mode"
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowNotifications((s) => !s)}
                  aria-label="Notifications"
                  className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifs > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white tabular-nums">
                      {unreadNotifs}
                    </span>
                  )}
                </button>

                {showNotifications && (
                  <div className="absolute right-0 top-12 z-40 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setShowNotifications(false)}
                        className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                      >
                        Close
                      </button>
                    </div>
                    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto text-xs">
                      {notifications.length === 0 ? (
                        <p className="py-4 text-center text-slate-500 dark:text-slate-400">You are all caught up.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => void updateRecord('notifications', n.id, { read: true }).catch(() => {})}
                            className={`block w-full rounded-xl border p-2.5 text-left ${
                              n.read
                                ? 'border-slate-200/70 opacity-60 dark:border-slate-800'
                                : 'border-blue-200 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/30'
                            }`}
                          >
                            <div className="font-semibold text-slate-900 dark:text-white">{n.title}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{n.body}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-slate-800"
              >
                {user.photoURL && !avatarFailed ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-6 w-6 rounded-lg object-cover"
                  />
                ) : (
                  <div
                    className={`flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold text-white ${palette.primaryBg}`}
                  >
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="hidden text-xs sm:block">
                  <div className="font-semibold leading-none text-slate-900 dark:text-white">
                    {user.displayName.split(' ')[0]}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    {palette.badgeText}
                  </div>
                </div>
              </button>
            </div>
          </header>

          {/* Active Ringing Calendar Bell Alarm Banner */}
          {activeRingingReminder && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-300 bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md sm:px-6"
            >
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 shrink-0 animate-bounce" />
                <span>
                  BELL ALARM ({activeRingingReminder.volumePct}%): {activeRingingReminder.title}
                  {activeRingingReminder.notes ? ` — ${activeRingingReminder.notes}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    stopRepeatingBellAlarm();
                    const snoozeIso = new Date(Date.now() + 5 * 60_000).toISOString();
                    await updateRecord('calendarReminders', activeRingingReminder.id, {
                      status: 'SNOOZED',
                      triggerAtIso: snoozeIso,
                      targetDate: snoozeIso.slice(0, 10),
                    }).catch(() => {});
                    setActiveRingingReminder(null);
                    notify('Snoozed bell reminder for 5 minutes.', 'info');
                  }}
                  className="rounded-lg bg-white/20 px-3 py-1 text-[11px] font-bold hover:bg-white/30"
                >
                  Snooze 5m
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopRepeatingBellAlarm();
                    setActiveRingingReminder(null);
                  }}
                  className="rounded-lg bg-slate-950/35 px-3 py-1 text-[11px] font-bold hover:bg-slate-950/55"
                >
                  Stop Bell
                </button>
              </div>
            </div>
          )}

          {/* Idle Inactivity Session Countdown Banner */}
          {idleCountdownSec !== null && (
            <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/50 dark:text-amber-200 sm:px-6">
              <span>
                For your campus security, you will be signed out in{' '}
                <strong className="font-mono tabular-nums">{idleCountdownSec}s</strong> due to inactivity.
              </span>
              <button
                type="button"
                onClick={() => setIdleCountdownSec(null)}
                className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                Stay Signed In
              </button>
            </div>
          )}

          {/* Urgent Notice Banner */}
          {showUrgentBanner && urgentAnnouncement && (
            <div className="flex items-center justify-between gap-3 border-b border-rose-200/40 bg-rose-600/90 px-4 py-2 text-xs font-medium text-white sm:px-6">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  <strong>URGENT:</strong> {urgentAnnouncement.title} — {urgentAnnouncement.message.slice(0, 120)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowUrgentBanner(false)}
                className="rounded-md px-2 py-0.5 text-[11px] font-semibold hover:bg-white/15"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Active Module Viewport */}
          <main
            className={`mx-auto w-full flex-1 pb-24 lg:pb-8 ${
              activeTab === 'edu_drive'
                ? 'max-w-full px-3 py-4 sm:px-5 sm:py-5'
                : 'max-w-7xl p-4 sm:p-6'
            }`}
          >
            {/* My School Banner (Students & Home Hub) */}
            {(user.role === 'STUDENT' || user.homeAccountMode) && (
              <section
                aria-label="Assigned school workspace"
                className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <BrandLogo
                    src={activeSchoolBrand.src}
                    alt={activeSchoolBrand.alt}
                    schoolName={effectivePermissions.matchedSchool?.name || user.schoolName || 'EduPulse Campus'}
                    schoolCode={effectivePermissions.matchedSchool?.code}
                    className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                        {effectivePermissions.matchedSchool?.name ||
                          user.schoolName ||
                          'Verified School Workspace'}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Lock className="h-3 w-3" />
                        <span>
                          {studentDomainLocked
                            ? 'Campus Verified'
                            : user.schoolAccountVerified
                            ? 'School Linked'
                            : 'Active School'}
                        </span>
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono text-slate-700 dark:text-slate-200">
                        {effectivePermissions.matchedSchool?.domain ||
                          effectivePermissions.orgDomain ||
                          user.linkedSchoolEmail?.split('@')[1] ||
                          'campus.edu'}
                      </span>
                      {effectivePermissions.matchedSchool?.city && (
                        <span>
                          · {effectivePermissions.matchedSchool.city}
                          {effectivePermissions.matchedSchool.country
                            ? `, ${effectivePermissions.matchedSchool.country}`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('home_hub')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Home className="h-3.5 w-3.5" />
                    <span>Home Hub</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReportModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Report Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('trust_center')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>School Policies</span>
                  </button>
                </div>
              </section>
            )}

            {isTeacherStudio && activeTab === 'overview' && (
              <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('gradebook')}
                  className="glass-card flex items-center justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-blue-300 dark:hover:border-blue-700"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                      Assessment Studio
                    </div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {assessments.length} Tests · {inspectorPendingSubmissions.length} To Grade
                    </div>
                  </div>
                  <Award className="h-6 w-6 shrink-0 text-blue-600 dark:text-blue-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('edu_drive')}
                  className="glass-card flex items-center justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-sky-300 dark:hover:border-sky-700"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                      Hope Drive
                    </div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {driveFolders.length} Folders · {driveResources.length} Files
                    </div>
                  </div>
                  <HardDrive className="h-6 w-6 shrink-0 text-sky-600 dark:text-sky-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('class_chat')}
                  className="glass-card flex items-center justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-teal-300 dark:hover:border-teal-700"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                      Live Class Chat
                    </div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {classMessages.length} Channel Notes
                    </div>
                  </div>
                  <MessageSquare className="h-6 w-6 shrink-0 text-teal-600 dark:text-teal-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('attendance')}
                  className="glass-card flex items-center justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-300 dark:hover:border-emerald-700"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      SmartAttend QR
                    </div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {attendanceSessions.filter((s) => s.status === 'OPEN').length} Open Sessions
                    </div>
                  </div>
                  <QrCode className="h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400" />
                </button>
              </div>
            )}

            <ModuleErrorBoundary moduleName={activeNavLabel} onReset={() => setActiveTab('overview')}>
            {activeTab === 'overview' && (
              <OverviewDashboard
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                schools={schools}
                classes={classes}
                assignments={assignments}
                submissions={submissions}
                assessments={assessments}
                grades={grades}
                attendanceRecords={attendanceRecords}
                announcements={announcements}
                events={events}
                allUsers={allUsers}
                onNavigateTab={setActiveTab}
              />
            )}

            {activeTab === 'actions' && (
              <MultiFunctionHubView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                permissions={effectivePermissions}
                schools={schools}
                classes={classes}
                enrollments={enrollments}
                assignments={assignments}
                submissions={submissions}
                assessments={assessments}
                attendanceSessions={attendanceSessions}
                attendanceRecords={attendanceRecords}
                driveFolders={driveFolders}
                studyPlans={studyPlans}
                workflowRuns={workflowRuns}
                onNavigateTab={setActiveTab}
              />
            )}

            {(activeTab === 'learning' || activeTab === 'classes' || activeTab === 'students') && (
              <ClassesAndLearningView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                subjects={subjects}
                enrollments={enrollments}
                assignments={assignments}
                assessments={assessments}
                submissions={submissions}
                grades={grades}
                gradebooks={gradebooks}
                leaderboardEntries={classLeaderboardEntries}
                allUsers={allUsers}
                schools={schools}
                onNavigateTab={setActiveTab}
              />
            )}

            {activeTab === 'assignments' && (
              <AssignmentsView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                assignments={assignments}
                submissions={submissions}
                enrollments={enrollments}
                assessments={assessments}
                grades={grades}
                allUsers={allUsers}
              />
            )}

            {(activeTab === 'assessments' || activeTab === 'gradebook') && (
              <AssessmentStudioView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                schools={schools}
                classes={classes}
                gradebooks={gradebooks}
                assessments={assessments}
                grades={grades}
                submissions={submissions}
                enrollments={enrollments}
                allUsers={allUsers}
                promotions={gradersPromotions}
                transcripts={transcriptRecords}
                onOpenReportModal={() => setShowReportModal(true)}
                selectedClassId={isTeacherStudio ? selectedTeacherClassId : ''}
              />
            )}

            {activeTab === 'edu_drive' && (
              <EduDriveView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                schools={schools}
                allUsers={allUsers}
                permissions={effectivePermissions}
                folders={driveFolders}
                resources={driveResources}
                networks={driveNetworks}
                networkSubscriptions={driveNetworkSubscriptions}
                savedCopies={driveSavedCopies}
                networkLeads={driveNetworkLeads}
                isApprovedNetworkLead={isApprovedNetworkLead}
                selectedClassId={isTeacherStudio ? selectedTeacherClassId : ''}
                onOpenChat={() => setActiveTab('class_chat')}
              />
            )}

            {activeTab === 'class_chat' && (
              <ClassChatView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                messages={classMessages}
                resources={driveResources}
                selectedClassId={isTeacherStudio ? selectedTeacherClassId : ''}
                onSelectClassId={isTeacherStudio ? setSelectedTeacherClassId : undefined}
              />
            )}

          {activeTab === 'home_hub' && (
            <HomePortalView
              user={user}
              userPrivate={privateProfile}
              palette={palette}
              permissions={effectivePermissions}
              schools={schools}
              classes={classes}
              grades={grades}
              attendanceRecords={attendanceRecords}
              privateNotes={privateNotes}
              savedCopies={driveSavedCopies}
              calendarNotes={calendarNotes}
              studentTodos={studentTodos}
              onNavigateTab={setActiveTab}
              onOpenPrivatePad={() => setShowPrivatePad(true)}
              onOpenReportModal={() => setShowReportModal(true)}
              notify={notify}
            />
          )}

          {activeTab === 'timetable' && (
            <TimetableView
              user={user}
              palette={palette}
              schools={schools}
              classes={classes}
              timetables={timetables}
              notify={notify}
            />
          )}

          {activeTab === 'todos' && (
            <StudentTodoView
              user={user}
              palette={palette}
              todos={studentTodos}
              onOpenPrivatePad={() => setShowPrivatePad(true)}
              notify={notify}
            />
          )}

          {activeTab === 'global_schools' && user.role !== 'STUDENT' && (
            <GlobalSchoolsView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              schools={schools}
              permissions={effectivePermissions}
              connectionRequests={connectionRequests}
              privateCampusRequests={privateCampusRequests}
            />
          )}

          {activeTab === 'trust_center' && (
            <TrustCenterView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              schools={schools}
              permissions={effectivePermissions}
              aiPrivilege={myAiPrivilege}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'ai_studio' &&
            (effectivePermissions.canUseAiStudio ? (
              <AIStudioView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                creations={aiCreations}
                classes={classes}
                driveResources={driveResources}
                aiPrivilege={myAiPrivilege}
                permissions={effectivePermissions}
              />
            ) : (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="font-display text-base font-bold">
                  AI Studio Disabled by Partner School Policy
                </div>
                <p className="mt-1.5">
                  {effectivePermissions.policySummary}. Your matched school policy currently disables Gemini AI Studio generation.
                </p>
              </div>
            ))}

          {activeTab === 'studyflow' && (
            <StudyFlowAndWordLab
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              studyPlans={studyPlans}
              arcadeScores={arcadeScores}
              permissions={effectivePermissions}
            />
          )}

          {activeTab === 'library' && (
            <LibraryAndLabView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              books={books}
              borrowings={borrowings}
              equipment={labEquipment}
              reservations={labReservations}
            />
          )}

          {activeTab === 'attendance' && (
            <SmartAttendView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              schools={schools}
              classes={classes}
              subjects={subjects}
              enrollments={enrollments}
              sessions={attendanceSessions}
              sessionSecrets={attendanceSessionSecrets}
              records={attendanceRecords}
              auditLogs={attendanceAuditLogs}
              allUsers={allUsers}
            />
          )}

          {activeTab === 'studentwell' && (
            <StudentWellView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              entries={wellbeingEntries}
              requests={wellbeingRequests}
              isCounselor={isCounselor}
            />
          )}

          {activeTab === 'innovation' && (
            <InnovationHubView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              clubs={clubs}
              projects={projects}
            />
          )}

          {activeTab === 'schoolconnect' && (
            <NoticeBotAndComms
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              announcements={announcements}
              events={events}
              classes={classes}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              events={events}
              assignments={assignments}
              assessments={assessments}
              submissions={submissions}
              announcements={announcements}
              notes={calendarNotes}
              reminders={calendarReminders}
              timetables={timetables}
              onOpenTimetable={() => setActiveTab('timetable')}
            />
          )}

          {(activeTab === 'users' ||
            activeTab === 'academics' ||
            activeTab === 'reports' ||
            activeTab === 'audit') && (
            <AdminGovernanceView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              section={activeTab}
              allUsers={allUsers}
              counselors={counselors}
              schools={schools}
              academicYears={academicYears}
              terms={terms}
              subjects={subjects}
              classes={classes}
              assignments={assignments}
              submissions={submissions}
              attendanceRecords={attendanceRecords}
              books={books}
              projects={projects}
              auditLogs={auditLogs}
              connectionRequests={connectionRequests}
              privateCampusRequests={privateCampusRequests}
              schoolSecrets={schoolSecrets}
              aiPrivileges={aiPrivileges}
            />
          )}

          {activeTab === 'profile' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {user.photoURL && !avatarFailed ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName}
                        onError={() => setAvatarFailed(true)}
                        className="h-12 w-12 rounded-2xl object-cover shadow-xs"
                      />
                    ) : (
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-2xl text-base font-bold text-white ${palette.primaryBg}`}
                      >
                        {user.displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Inter-School Identity
                      </h2>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{palette.label}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <MemphisIllustration
                      scene="welcome"
                      className="hidden h-16 w-24 shrink-0 sm:block"
                      imgClassName="h-full w-full object-cover"
                    />
                  </div>
                </div>
                <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  <div>
                    <strong>Name:</strong> {user.displayName}
                  </div>
                  <div>
                    <strong>Verified Email:</strong> <span className="font-mono">{user.email}</span>
                  </div>
                  <div>
                    <strong>Role:</strong> {user.role} · <strong>Status:</strong> {user.status}
                  </div>
                  <div>
                    <strong>Sign-In Provider:</strong>{' '}
                    {effectivePermissions.authProvider === 'microsoft.com' ? 'Microsoft Entra ID' : 'Google Account'}
                  </div>
                  {user.studentNumber && user.role === 'ADMINISTRATOR' && (
                    <div>
                      <strong>Student ID:</strong> <span className="font-mono">{user.studentNumber}</span>
                    </div>
                  )}
                </div>

                {/* Partner School Information Card */}
                <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-3">
                    <BrandLogo
                      src={activeSchoolBrand.src}
                      alt={activeSchoolBrand.alt}
                      schoolName={effectivePermissions.matchedSchool?.name || user.schoolName}
                      schoolCode={effectivePermissions.matchedSchool?.code}
                      className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-bold text-slate-900 dark:text-white">
                        {effectivePermissions.matchedSchool?.name || user.schoolName || 'EduPulse Inter-School Network'}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {effectivePermissions.matchedSchool?.city || 'Verified Campus'}
                        {effectivePermissions.matchedSchool?.country ? `, ${effectivePermissions.matchedSchool.country}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 dark:text-slate-300">
                      {user.policyAcknowledgedSchoolId === effectivePermissions.matchedSchool?.id
                        ? 'School policy acknowledged'
                        : 'Review & acknowledge school policy'}
                    </span>
                    {user.role !== 'STUDENT' ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab('global_schools')}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Find / Connect School
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveTab('trust_center')}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        View School Policies
                      </button>
                    )}
                  </div>
                </div>

                {schools.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Building2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Partner School Affiliation</span>
                    </div>
                    {user.role === 'STUDENT' && studentDomainLocked ? (
                      <div className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Locked to verified school domain ({effectivePermissions.orgDomain || user.schoolName}). Contact your school administrator to request a transfer.
                        </span>
                      </div>
                    ) : user.role !== 'STUDENT' ? (
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <select
                          value={selectedSchoolId}
                          onChange={(e) => setSelectedSchoolId(e.target.value)}
                          className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="">Select partner school...</option>
                          {schools
                            .filter(
                              (s) =>
                                s.status !== 'ARCHIVED' &&
                                (user.role === 'ADMINISTRATOR' ||
                                  s.visibilityMode !== 'UNLISTED_INVITE_ONLY' ||
                                  user.schoolId === s.id ||
                                  user.policyMatchedSchoolId === s.id)
                            )
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.code})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={savingSchool || !selectedSchoolId}
                          onClick={async () => {
                            const target = schools.find((s) => s.id === selectedSchoolId);
                            if (!target) return;
                            setSavingSchool(true);
                            try {
                              await updateRecord('users', user.uid, {
                                schoolId: target.id,
                                schoolName: target.name,
                              });
                              notify(`Partner school updated to ${target.name}.`, 'success');
                            } catch (err: unknown) {
                              notify(err instanceof Error ? err.message : 'Unable to update school.', 'error');
                            } finally {
                              setSavingSchool(false);
                            }
                          }}
                          className={`rounded-xl px-3 py-1.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                        >
                          {savingSchool ? 'Saving...' : 'Update School'}
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}

                {isHomeAccount && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">Home Account Display Logo</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Choose between your Profile Photo or the EduPulse Logo
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!user.photoURL}
                        onClick={() => setHomeLogoPref('profile')}
                        className={`rounded-lg px-2.5 py-1 font-semibold transition disabled:opacity-40 ${
                          homeLogoPref === 'profile' && user.photoURL
                            ? `${palette.primaryBg} text-white`
                            : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        My Profile Logo
                      </button>
                      <button
                        type="button"
                        onClick={() => setHomeLogoPref('edupulse')}
                        className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                          homeLogoPref === 'edupulse' || !user.photoURL
                            ? `${palette.primaryBg} text-white`
                            : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        EduPulse Logo
                      </button>
                    </div>
                  </div>
                )}

                {/* Linked Sign-In Providers */}
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Linked Sign-In Methods
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      Active: {linkedProviderIds.length > 0 ? linkedProviderIds.join(' · ') : 'Verified Session'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {!linkedProviderIds.includes('google.com') && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await linkSchoolProvider('google');
                            setLinkedProviderIds(
                              auth.currentUser?.providerData.map((p) => p.providerId) || []
                            );
                            notify('Google account linked to your campus profile.', 'success');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Google link failed.', 'error');
                          }
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Link Google Account
                      </button>
                    )}
                    {!linkedProviderIds.includes('microsoft.com') && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await linkSchoolProvider('microsoft');
                            setLinkedProviderIds(
                              auth.currentUser?.providerData.map((p) => p.providerId) || []
                            );
                            notify('Microsoft account linked to your campus profile.', 'success');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Microsoft link failed.', 'error');
                          }
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Link Microsoft Account
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Google Workspace Connections
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Sign-in uses identity only. Connect Tier 1 Core Workspace tools without restricted Gmail/Chat scopes, or enable Tier 2 if allowed by your school policy.
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        { key: 'picker_drive', label: 'Tier 1: Picker & Drive', tier: 1 },
                        { key: 'calendar', label: 'Tier 1: Google Calendar', tier: 1 },
                        { key: 'docs_forms', label: 'Tier 1: Docs & Forms', tier: 1 },
                        { key: 'tasks', label: 'Tier 1: Google Tasks', tier: 1 },
                        { key: 'classroom', label: 'Tier 1: Google Classroom', tier: 1 },
                        { key: 'calendar_gmail', label: 'Tier 2: Gmail Comms', tier: 2 },
                        { key: 'chat', label: 'Tier 2: Google Chat Spaces', tier: 2 },
                      ] as Array<{ key: Exclude<WorkspaceScopeGroup, 'all'>; label: string; tier: 1 | 2 }>
                    ).map((svc) => {
                      const granted = getConnectedWorkspaceGroups();
                      const connected =
                        granted.includes('all') ||
                        granted.includes(svc.key) ||
                        (svc.tier === 1 && granted.includes('tier1'));
                      const allowed =
                        svc.tier === 1
                          ? effectivePermissions.canConnectWorkspaceTier1
                          : effectivePermissions.canConnectWorkspaceTier2;
                      return (
                        <button
                          key={svc.key}
                          type="button"
                          disabled={!allowed}
                          onClick={async () => {
                            try {
                              await connectWorkspaceScopes(svc.key);
                              notify(`Connected ${svc.label} cleanly.`, 'success');
                            } catch (err: unknown) {
                              notify(
                                err instanceof Error ? err.message : `${svc.label} connection cancelled.`,
                                'error'
                              );
                            }
                          }}
                          className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition disabled:opacity-50 ${
                            connected
                              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="truncate pr-1">{svc.label}</span>
                          {connected ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : !allowed ? (
                            <span className="text-[10px] text-rose-500">Policy Locked</span>
                          ) : (
                            <span>Connect</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!effectivePermissions.canConnectWorkspaceTier1}
                      onClick={async () => {
                        try {
                          await connectWorkspaceScopes('tier1');
                          notify('Connected Tier 1 Core Workspace suite cleanly.', 'success');
                        } catch (err: unknown) {
                          notify(err instanceof Error ? err.message : 'Tier 1 connect cancelled.', 'error');
                        }
                      }}
                      className={`flex-1 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                    >
                      Connect Tier 1 Core Bundle
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('trust_center')}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Open Trust Center
                    </button>
                  </div>
                  {user.role === 'ADMINISTRATOR' && (
                    <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                      <a
                        href={GOOGLE_ADMIN_APP_ACCESS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Workspace Admin App Control</span>
                      </a>
                    </div>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleSavePrivateProfile}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
              >
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Private Emergency & Guardian Contacts
                </h2>
                <p className="text-slate-500">
                  Isolated in protected records accessible only to you and EduPulse Network Administrators.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    value={privateProfile.phone || ''}
                    onChange={(e) => setPrivateProfile({ ...privateProfile, phone: e.target.value })}
                    placeholder="Personal phone"
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={privateProfile.guardianName || ''}
                    onChange={(e) => setPrivateProfile({ ...privateProfile, guardianName: e.target.value })}
                    placeholder="Parent / Guardian name"
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={privateProfile.guardianPhone || ''}
                    onChange={(e) => setPrivateProfile({ ...privateProfile, guardianPhone: e.target.value })}
                    placeholder="Guardian phone"
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={privateProfile.address || ''}
                    onChange={(e) => setPrivateProfile({ ...privateProfile, address: e.target.value })}
                    placeholder="Home address / sector"
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <textarea
                  rows={2}
                  value={privateProfile.emergencyNotes || ''}
                  onChange={(e) => setPrivateProfile({ ...privateProfile, emergencyNotes: e.target.value })}
                  placeholder="Optional medical or emergency contact notes..."
                  className="w-full rounded-xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={savingPrivate}
                  className={`rounded-xl px-5 py-2.5 font-semibold text-white ${palette.primaryBg}`}
                >
                  {savingPrivate ? 'Saving...' : 'Save Private Contact Details'}
                </button>
              </form>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Accessibility & Display Preferences
                </h2>
                <div className="flex items-center justify-between">
                  <span>Color Theme</span>
                  <button
                    type="button"
                    onClick={onToggleDark}
                    className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    {dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span>Text Size</span>
                  <div className="flex gap-1.5">
                    {(['sm', 'base', 'lg'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setTextScale(sz)}
                        className={`rounded-lg px-3 py-1 font-semibold uppercase ${
                          textScale === sz ? `${palette.primaryBg} text-white` : 'border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between">
                  <span>Reduce Motion (Calm Accessibility Mode)</span>
                  <input
                    type="checkbox"
                    checked={reduceMotion}
                    onChange={(e) => setReduceMotion(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between">
                  <span>Show Urgent Campus Banner</span>
                  <input
                    type="checkbox"
                    checked={showUrgentBanner}
                    onChange={(e) => setShowUrgentBanner(e.target.checked)}
                  />
                </label>
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-2">
                  <HelpCircle className={`h-4 w-4 ${palette.primaryText}`} />
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    Campus Policies & Support
                  </h2>
                </div>
                <LegalDocumentContent section="help" />
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('legal')}
                    className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Read Privacy Policy, Terms & Acceptable Use Policy
                  </button>
                </div>
              </div>

            </div>
          )}

          {activeTab === 'legal' && (
            <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                EduPulse — Privacy, Terms & Acceptable Use
              </h2>
              <LegalDocumentContent section="privacy" />
              <hr className="border-slate-200 dark:border-slate-800" />
              <LegalDocumentContent section="terms" />
              <hr className="border-slate-200 dark:border-slate-800" />
              <LegalDocumentContent section="aup" />
            </div>
          )}
            </ModuleErrorBoundary>
          </main>
        </div>

        {/* Pane 3: Teacher Right Inspector Drawer (hidden in Hope Drive for full split-screen & reader room) */}
        {isTeacherStudio && showRightInspector && activeTab !== 'edu_drive' && (
          <aside
            aria-label="Class inspector and shared files"
            className="hidden w-72 shrink-0 flex-col border-l border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-[#111B2E] dark:text-slate-100 xl:sticky xl:top-0 xl:flex xl:h-screen 2xl:w-80"
          >
            {/* Active Cohort / Faculty Avatar Header */}
            <div className="flex flex-col items-center border-b border-slate-100 px-5 py-6 text-center dark:border-slate-800">
              <BrandLogo
                src={user.photoURL && !avatarFailed ? user.photoURL : activeSchoolBrand.src}
                fallbackSrc={activeSchoolBrand.src}
                schoolName={effectivePermissions.matchedSchool?.name || user.schoolName}
                schoolCode={effectivePermissions.matchedSchool?.code}
                alt={activeTeacherClass ? activeTeacherClass.name : user.displayName}
                className={`h-16 w-16 rounded-2xl border border-slate-200 shadow-xs dark:border-slate-700 ${
                  user.photoURL && !avatarFailed ? 'object-cover' : 'bg-white object-contain p-1.5'
                }`}
              />
              <h3 className="mt-3 font-display text-sm font-bold text-slate-900 dark:text-white">
                {activeTeacherClass ? activeTeacherClass.name : user.displayName}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {activeTeacherClass
                  ? `${inspectorRoster.length} Enrolled · ${activeTeacherClass.room}`
                  : `${user.department || 'Academic Faculty'} · Active Studio`}
              </p>
            </div>

            {/* Expandable Inspector Accordions */}
            <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4 text-xs">
              {/* Accordion 1: Grading Queue & Roster */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() =>
                    setInspectorSections((s) => ({ ...s, setup: !s.setup }))
                  }
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span>Grading Queue & Roster</span>
                  {inspectorSections.setup ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {inspectorSections.setup && (
                  <div className="space-y-2 border-t border-slate-200 px-3.5 py-3 dark:border-slate-800">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Pending Submissions</span>
                      <span className="font-mono font-bold text-amber-600 tabular-nums dark:text-amber-300">
                        {inspectorPendingSubmissions.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('gradebook')}
                      className="w-full whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                    >
                      Open Auto-Grading Queue
                    </button>
                    <div className="space-y-1.5 pt-1">
                      {inspectorRoster.length === 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">No enrolled students matched yet.</p>
                      ) : (
                        inspectorRoster.slice(0, 5).map((en) => (
                          <div
                            key={en.id}
                            className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                          >
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">{en.studentName}</span>
                            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">{en.status}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Accordion 2: Workspace Controls */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() =>
                    setInspectorSections((s) => ({ ...s, privacy: !s.privacy }))
                  }
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span>Workspace Controls</span>
                  {inspectorSections.privacy ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {inspectorSections.privacy && (
                  <div className="space-y-2 border-t border-slate-200 px-3.5 py-3 text-[11px] dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Color Mode</span>
                      <button
                        type="button"
                        onClick={onToggleDark}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                      >
                        {dark ? 'Dark' : 'Light'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Urgent Notice Bar</span>
                      <button
                        type="button"
                        onClick={() => setShowUrgentBanner((v) => !v)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                      >
                        {showUrgentBanner ? 'Visible' : 'Hidden'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('settings')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Open Accessibility & Legal
                    </button>
                  </div>
                )}
              </div>

              {/* Accordion 3: Shared Class Files (PDF / DOC / CSV) */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() =>
                    setInspectorSections((s) => ({ ...s, files: !s.files }))
                  }
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span>Shared Files</span>
                  {inspectorSections.files ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {inspectorSections.files && (
                  <div className="space-y-2 border-t border-slate-200 px-3 py-3 dark:border-slate-800">
                    {inspectorSharedFiles.length === 0 ? (
                      <div className="space-y-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                        <p>No shared Hope Drive files yet.</p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('edu_drive')}
                          className="rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-700"
                        >
                          Open Hope Drive
                        </button>
                      </div>
                    ) : (
                      inspectorSharedFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[9px] font-bold ${
                                FILE_BADGE_COLORS[file.fileType] || FILE_BADGE_COLORS.PDF
                              }`}
                            >
                              {file.fileType}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                                {file.title}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                                {file.sizeLabel} · {file.visibility}
                              </div>
                            </div>
                          </div>
                          {file.url ? (
                            <a
                              href={file.url}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open ${file.title}`}
                              className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveTab('edu_drive')}
                              aria-label={`View ${file.title}`}
                              className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('edu_drive')}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Open Hope Drive
                    </button>
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Keyboard Command Palette Modal (Cmd/Ctrl + K) */}
      {showCommandPalette && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick navigation command palette"
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-xs"
          onClick={() => setShowCommandPalette(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                value={commandQuery}
                onChange={(e) => {
                  setCommandQuery(e.target.value);
                  setCommandIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setCommandIdx((idx) =>
                      commandItems.length === 0 ? 0 : (idx + 1) % commandItems.length
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setCommandIdx((idx) =>
                      commandItems.length === 0
                        ? 0
                        : (idx - 1 + commandItems.length) % commandItems.length
                    );
                  } else if (e.key === 'Enter' && commandItems[commandIdx]) {
                    e.preventDefault();
                    setActiveTab(commandItems[commandIdx].tab);
                    setShowCommandPalette(false);
                  }
                }}
                placeholder="Jump to module, class, assessment, or Hope Drive file..."
                className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowCommandPalette(false)}
                className="rounded-lg border border-slate-200 px-2 py-0.5 font-mono text-[10px] text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 space-y-1 overflow-y-auto p-2">
              {commandItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No matching modules or records found.
                </p>
              ) : (
                commandItems.map((item, idx) => (
                  <button
                    key={`${item.tab}-${item.label}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.tab);
                      setShowCommandPalette(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                      idx === commandIdx
                        ? `${palette.activeNav}`
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate font-semibold">{item.label}</span>
                    <span className="ml-2 shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.category}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`max-w-sm rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
              t.kind === 'error'
                ? 'border-rose-300 bg-rose-600 text-white'
                : t.kind === 'success'
                ? 'border-emerald-300 bg-emerald-600 text-white'
                : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>

      <ConfirmModal
        dialog={
          confirmDialog
            ? {
                ...confirmDialog,
                onConfirm: async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                    setConfirmDialog(null);
                  } catch (err: unknown) {
                    notify(err instanceof Error ? err.message : 'Action could not be completed.', 'error');
                  } finally {
                    setConfirmBusy(false);
                  }
                },
              }
            : null
        }
        busy={confirmBusy}
        onClose={() => !confirmBusy && setConfirmDialog(null)}
      />

      {/* Mobile Quick-Access Bottom Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-md dark:border-slate-800 dark:bg-[#111B2E]/95 lg:hidden"
      >
        {[
          navItems[0],
          navItems.find((n) => n.id === 'gradebook' || n.id === 'assignments') || navItems[1],
          navItems.find((n) => n.id === 'edu_drive') || navItems[2],
          navItems.find((n) => n.id === 'class_chat') || navItems[3],
        ]
          .filter(Boolean)
          .map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold ${
                  active ? palette.primaryText : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <item.icon className="h-4 w-4" />
                <span className="max-w-[68px] truncate">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>

      <PrivateNotesPadDrawer
        open={showPrivatePad}
        onClose={() => setShowPrivatePad(false)}
        user={user}
        palette={palette}
        notes={privateNotes}
        notify={notify}
      />

      <PrintableReportModal
        open={showReportModal}
        onClose={() => setShowReportModal(false)}
        user={user}
        palette={palette}
        schools={schools}
        classes={classes}
        enrollments={enrollments}
        grades={grades}
        submissions={submissions}
        attendanceRecords={attendanceRecords}
        allUsers={allUsers}
        transcripts={transcriptRecords}
      />

      <PostSignInWelcomeModal
        user={user}
        open={showWelcomeModal && !gateBlocked}
        classCount={
          user.role === 'STUDENT'
            ? enrollments.filter((e) => e.studentId === user.uid && e.status === 'ACTIVE').length || classes.length
            : classes.length
        }
        onContinue={() => {
          try {
            window.sessionStorage.setItem(`edupulse_welcomed_${user.uid}`, '1');
          } catch {
            // Ignore restricted storage contexts
          }
          setShowWelcomeModal(false);
        }}
      />

      <OfflineIndicator />
    </div>
  );
};
