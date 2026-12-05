import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileUp,
  FolderOpen,
  GraduationCap,
  KeyRound,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  UploadCloud,
  Users,
} from 'lucide-react';
import { addDoc, arrayUnion, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { callServerAI, connectWorkspaceScopes, db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  createClassJoinInvite,
  createDomainClassWithInvite,
  createRecord,
  logAuditEvent,
  normalizeDomainFromEmail,
  recordOfficialGrade,
  redeemClassJoinCode,
  syncClassLeaderboardSnapshot,
  syncGoogleClassroomCourseAndRoster,
  updateRecord,
} from '../../lib/firestoreService';
import { trackAsyncActivity } from '../../lib/portalActivityBus';
import { MyLearningLeaderboardPanel } from './MyLearningLeaderboardPanel';
import { NamedGradebooksPanel } from './NamedGradebooksPanel';
import { ClassicProportionPieChart, ProportionPieSlice } from '../ClassicProportionPieChart';
import {
  BrandLogo,
  EDUPULSE_LOGO_SRC,
  isHomeAccountUser,
  resolveAccountBrandLogo,
  useHomeLogoPreference,
} from '../../lib/branding';
import { exportToCsv, printReportPdf } from '../../lib/exportUtils';
import { AttachedUploadItem } from '../../lib/fileUpload';
import { todayIso } from '../../lib/holidays';
import {
  ClassroomCourse,
  ClassroomCourseWork,
  ClassroomStudent,
  createClassroomAnnouncement,
  createClassroomCourseWork,
  createGoogleFormQuiz,
  getGoogleForm,
  GoogleFormResponseItem,
  GoogleFormSummary,
  listClassroomCourses,
  listClassroomCourseWork,
  listClassroomStudents,
  listGoogleFormResponses,
  openGoogleDrivePicker,
} from '../../lib/workspace';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  Announcement,
  Assessment,
  Assignment,
  AttendanceRecord,
  ClassLeaderboardEntry,
  Enrollment,
  Gradebook,
  GradeRecord,
  PortalTab,
  School,
  SchoolClass,
  SchoolEvent,
  Subject,
  Submission,
  UserProfile,
} from '../../types/academic';
import { DualFileUploadPicker } from '../DualFileUploadPicker';
import {
  CampusEditorialArtwork,
  DomainCharacterBrand,
  IllustratedEmptyState,
  MemphisIllustration,
} from '../MemphisIllustration';
import { isPersonalDomain } from '../../lib/policyEngine';

interface EarlyWarningReport {
  cohortHealthScore: number;
  summary: string;
  atRiskStudents: Array<{
    studentName: string;
    riskLevel: string;
    reasons: string[];
    recommendedAction: string;
  }>;
  classInterventions: string[];
}

export const OverviewDashboard: React.FC<
  ModuleContextProps & {
    schools?: School[];
    classes: SchoolClass[];
    assignments: Assignment[];
    submissions: Submission[];
    assessments?: Assessment[];
    grades: GradeRecord[];
    attendanceRecords: AttendanceRecord[];
    announcements: Announcement[];
    events: SchoolEvent[];
    allUsers?: UserProfile[];
    onNavigateTab: (tab: PortalTab) => void;
  }
> = ({
  user,
  palette,
  notify,
  schools = [],
  classes,
  assignments,
  submissions,
  assessments = [],
  grades,
  attendanceRecords,
  announcements,
  events,
  allUsers = [],
  onNavigateTab,
}) => {
  const isStudent = user.role === 'STUDENT';
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const isAdmin = user.role === 'ADMINISTRATOR';

  const [ewBusy, setEwBusy] = useState(false);
  const [ewReport, setEwReport] = useState<EarlyWarningReport | null>(null);
  const [ewError, setEwError] = useState<string | null>(null);
  const [homeLogoPref, setHomeLogoPref] = useHomeLogoPreference(user.uid);
  const isHomeAccount = isHomeAccountUser(user);

  const attendancePct = useMemo(() => {
    if (attendanceRecords.length === 0) return 100;
    const present = attendanceRecords.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    return Math.round((present / attendanceRecords.length) * 100);
  }, [attendanceRecords]);

  const gradeAverage = useMemo(() => {
    if (grades.length === 0) return null;
    const total = grades.reduce((acc, g) => acc + (g.score / Math.max(1, g.maxScore)) * 100, 0);
    return Math.round(total / grades.length);
  }, [grades]);

  const pendingAssignments = useMemo(() => {
    const subIds = new Set(submissions.filter((s) => !isStudent || s.studentId === user.uid).map((s) => s.assignmentId));
    return assignments.filter((a) => a.published && !subIds.has(a.id));
  }, [assignments, submissions, isStudent, user.uid]);

  const ungradedSubmissionsCount = useMemo(
    () => submissions.filter((s) => s.status !== 'GRADED').length,
    [submissions]
  );

  const studentDirectoryCount = useMemo(
    () => allUsers.filter((u) => u.role === 'STUDENT').length,
    [allUsers]
  );

  const pieChartModel = useMemo<{
    title: string;
    subtitle: string;
    slices: ProportionPieSlice[];
    combineBelow: number;
  }>(() => {
    if (grades.length > 0) {
      const grouped = new Map<string, { totalPct: number; count: number }>();
      grades.forEach((g) => {
        const key = (g.assessmentTitle || 'Assessment').trim();
        const entry = grouped.get(key) || { totalPct: 0, count: 0 };
        entry.totalPct += (g.score / Math.max(1, g.maxScore)) * 100;
        entry.count += 1;
        grouped.set(key, entry);
      });
      if (grouped.size >= 2) {
        return {
          title: 'Assessment Performance Share (%)',
          subtitle: 'Proportional score contribution across graded assessments',
          slices: Array.from(grouped.entries()).map(([label, stat]) => ({
            label,
            value: Number((stat.totalPct / stat.count).toFixed(2)),
          })),
          combineBelow: 2.0,
        };
      }
      const tiers = [
        { label: 'Mastery (90%+)', value: 0, color: '#9EBD77' },
        { label: 'Proficient (80-89%)', value: 0, color: '#8BA4C0' },
        { label: 'Developing (70-79%)', value: 0, color: '#D6C67D' },
        { label: 'Needs Support (<70%)', value: 0, color: '#E0A27A' },
      ];
      grades.forEach((g) => {
        const pct = (g.score / Math.max(1, g.maxScore)) * 100;
        if (pct >= 90) tiers[0].value += 1;
        else if (pct >= 80) tiers[1].value += 1;
        else if (pct >= 70) tiers[2].value += 1;
        else tiers[3].value += 1;
      });
      return {
        title: 'Assessment Mastery Tiers (%)',
        subtitle: `Grade distribution across ${grades.length} recorded grade(s)`,
        slices: tiers.filter((t) => t.value > 0),
        combineBelow: 0,
      };
    }

    if (attendanceRecords.length > 0) {
      const attCounts = { PRESENT: 0, LATE: 0, EXCUSED: 0, ABSENT: 0 };
      attendanceRecords.forEach((r) => {
        attCounts[r.status] = (attCounts[r.status] || 0) + 1;
      });
      return {
        title: 'Campus Attendance & Engagement (%)',
        subtitle: `Engagement breakdown across ${attendanceRecords.length} attendance record(s)`,
        slices: [
          { label: 'Present', value: attCounts.PRESENT, color: '#9EBD77' },
          { label: 'Late', value: attCounts.LATE, color: '#D6C67D' },
          { label: 'Excused', value: attCounts.EXCUSED, color: '#8BA4C0' },
          { label: 'Absent', value: attCounts.ABSENT, color: '#E0A27A' },
        ].filter((s) => s.value > 0),
        combineBelow: 0,
      };
    }

    return {
      title: 'Class Engagement Share (%)',
      subtitle: 'Active campus courses weighted by timetable coverage',
      slices: classes.slice(0, 8).map((c) => ({
        label: c.name,
        value: Math.max(1, Number(c.syncedStudentsCount || 1)),
      })),
      combineBelow: 2.0,
    };
  }, [grades, classes, attendanceRecords]);

  const handleRunEarlyWarning = async () => {
    if (!isStaff) return;
    setEwBusy(true);
    setEwError(null);
    try {
      const studentUsers = allUsers.filter((u) => u.role === 'STUDENT').slice(0, 35);
      const studentsMetrics = studentUsers.map((st) => {
        const stAtt = attendanceRecords.filter((r) => r.studentId === st.uid);
        const stAttRate =
          stAtt.length > 0
            ? Math.round(
                (stAtt.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length / stAtt.length) * 100
              )
            : 100;
        const stGrades = grades.filter((g) => g.studentId === st.uid);
        const stAvg =
          stGrades.length > 0
            ? Math.round(stGrades.reduce((acc, g) => acc + (g.score / Math.max(1, g.maxScore)) * 100, 0) / stGrades.length)
            : null;
        const stSubs = submissions.filter((s) => s.studentId === st.uid).length;
        return {
          studentName: st.displayName,
          attendanceRatePct: stAttRate,
          attendanceCount: stAtt.length,
          gradeAvgPct: stAvg,
          submissionsCount: stSubs,
          publishedAssignmentsCount: assignments.filter((a) => a.published).length,
        };
      });

      const classesMetrics = classes.slice(0, 15).map((c) => {
        const cGrades = grades.filter((g) => g.classId === c.id);
        const cAvg =
          cGrades.length > 0
            ? Math.round(cGrades.reduce((acc, g) => acc + (g.score / Math.max(1, g.maxScore)) * 100, 0) / cGrades.length)
            : null;
        const cAtt = attendanceRecords.filter((r) => r.classId === c.id);
        const cAttPct =
          cAtt.length > 0
            ? Math.round(
                (cAtt.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length / cAtt.length) * 100
              )
            : null;
        return {
          className: c.name,
          subject: c.subjectName || '',
          averageScorePct: cAvg,
          attendancePct: cAttPct,
        };
      });

      const res = await callServerAI<{ insights: EarlyWarningReport }>('/api/ai/early-warning', {
        scopeLabel: isAdmin ? `Campus Network (${schools.length || 1} schools)` : user.schoolName || 'Teaching Cohort',
        studentsMetrics,
        classesMetrics,
      });
      setEwReport(res.insights);
      notify('Early-warning cohort insights refreshed.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to generate early-warning insights.';
      setEwError(msg);
      notify(msg, 'error');
    } finally {
      setEwBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="glass-card flex flex-col justify-between gap-5 p-6 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-4 sm:items-center">
          {(() => {
            const brand = resolveAccountBrandLogo(user, schools, homeLogoPref);
            const canToggleHomeLogo = isHomeAccount && Boolean(user.photoURL);
            return (
              <BrandLogo
                src={brand.src}
                alt={brand.alt}
                fallbackSrc={EDUPULSE_LOGO_SRC}
                schoolName={isHomeAccount ? 'EduPulse' : user.schoolName || 'EduPulse'}
                title={
                  canToggleHomeLogo
                    ? `Click to switch between your Profile Logo and the EduPulse Logo`
                    : brand.alt
                }
                onClick={
                  canToggleHomeLogo
                    ? () => {
                        const next = homeLogoPref === 'profile' ? 'edupulse' : 'profile';
                        setHomeLogoPref(next);
                        notify(
                          next === 'profile'
                            ? 'Switched Home Account badge to your Profile Logo.'
                            : 'Switched Home Account badge to the EduPulse Logo.',
                          'info'
                        );
                      }
                    : undefined
                }
                className={`hidden h-14 shrink-0 rounded-xl border border-slate-200 bg-white sm:block dark:border-slate-700 ${
                  brand.isProfilePhoto ? 'w-14 object-cover' : 'w-16 object-contain p-1.5'
                } ${canToggleHomeLogo ? 'cursor-pointer transition hover:ring-2 hover:ring-blue-500/40' : ''}`}
              />
            );
          })()}
          {(() => {
            const matchedSchool = schools.find((s) => s.id === user.schoolId);
            const emailDom = user.orgDomain || (user.email.includes('@') ? user.email.split('@')[1] : '');
            const isCustomDomain = !isHomeAccount && Boolean(emailDom) && !isPersonalDomain(emailDom);
            const domainBrand: DomainCharacterBrand | undefined = isCustomDomain
              ? {
                  schoolName: matchedSchool?.name || user.schoolName || 'Verified Campus',
                  domain: matchedSchool?.domain || emailDom,
                  code: matchedSchool?.code,
                  accentColor: matchedSchool?.brandAccentColor,
                  isCustomDomain: true,
                }
              : undefined;
            return (
              <CampusEditorialArtwork
                variant="welcome"
                role={user.role}
                domainBrand={domainBrand}
                className="hidden h-24 w-44 shrink-0 lg:block"
              />
            );
          })()}
          <div className="min-w-0 flex-1">
            <div className={`truncate text-xs font-semibold uppercase tracking-wider ${palette.primaryText}`}>
              {palette.label} · {user.email}
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Welcome back, {user.displayName}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {isStudent
                ? `${user.schoolName || 'EduPulse Network'} · Student ID: ${user.studentNumber || 'Active'} · ${classes.length} courses · SmartAttend & Hope Drive ready`
                : user.role === 'TEACHER'
                ? `${user.schoolName || 'EduPulse Network'} · ${classes.length} active classes · ${ungradedSubmissionsCount} submissions to grade · ${assessments.length} assessments`
                : `EduPulse Inter-School Governance · ${schools.length || 1} partner campuses · ${studentDirectoryCount || classes.length} active learners · Live oversight`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={() => printReportPdf(`EduPulse-Academic-Summary-${todayIso()}`)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Summary</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('calendar')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>School Calendar</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('ai_studio')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-xs ${palette.primaryBg} ${palette.primaryHover}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Launch AI Studio</span>
          </button>
        </div>
      </div>

      {/* Role-Tailored KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-card p-5 transition hover:border-slate-300 dark:hover:border-slate-700">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{isAdmin ? 'Campus Attendance' : 'Attendance Rate'}</span>
            <CheckCircle2 className={`h-4 w-4 ${palette.primaryText}`} />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {attendancePct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {attendanceRecords.length} logged SmartAttend records
          </div>
        </div>

        <div className="glass-card p-5 transition hover:border-slate-300 dark:hover:border-slate-700">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>
              {isStudent
                ? 'Pending Tasks'
                : isAdmin
                ? 'Partner Schools & Staff'
                : 'Submissions To Grade'}
            </span>
            <ClipboardList className={`h-4 w-4 ${palette.primaryText}`} />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {isStudent
              ? pendingAssignments.length
              : isAdmin
              ? schools.length || 1
              : ungradedSubmissionsCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {isStudent
              ? `${submissions.filter((s) => s.studentId === user.uid).length} submitted work items`
              : isAdmin
              ? `${allUsers.length} registered directory accounts`
              : `${assignments.length} assignments · ${submissions.length} submissions`}
          </div>
        </div>

        <div className="glass-card p-5 transition hover:border-slate-300 dark:hover:border-slate-700">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{isStudent ? 'My Score Average' : 'Cohort Score Average'}</span>
            <Award className={`h-4 w-4 ${palette.primaryText}`} />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {gradeAverage !== null ? `${gradeAverage}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {grades.length} recorded grades · {assessments.length} assessments
          </div>
        </div>

        <div className="glass-card p-5 transition hover:border-slate-300 dark:hover:border-slate-700">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Campus Events &amp; Notices</span>
            <CalendarDays className={`h-4 w-4 ${palette.primaryText}`} />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {events.length + announcements.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {events.length} calendar events · {announcements.length} notices
          </div>
        </div>
      </div>

      {/* Charts + Deadlines */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="glass-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {pieChartModel.title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {pieChartModel.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab(isStudent ? 'learning' : 'gradebook')}
              className={`whitespace-nowrap shrink-0 text-xs font-semibold hover:underline ${palette.primaryText}`}
            >
              View Details
            </button>
          </div>
          <div className="mt-3 w-full">
            <ClassicProportionPieChart
              title={grades.length > 0 ? 'Performance Breakdown' : 'Engagement Breakdown'}
              slices={pieChartModel.slices}
              combineSmallBelowPct={pieChartModel.combineBelow}
              emptyText="No classes or graded assessments recorded yet."
              height={290}
            />
          </div>
        </div>

        <div className="glass-card p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Upcoming Assignment Deadlines
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('assignments')}
              className={`whitespace-nowrap shrink-0 text-xs font-semibold hover:underline ${palette.primaryText}`}
            >
              All Tasks
            </button>
          </div>
          <div className="mt-4 divide-y divide-slate-200/70 dark:divide-slate-800">
            {assignments.slice(0, 4).map((asg) => {
              const submitted = submissions.some(
                (s) => s.assignmentId === asg.id && (!isStudent || s.studentId === user.uid)
              );
              return (
                <button
                  key={asg.id}
                  type="button"
                  onClick={() => onNavigateTab('assignments')}
                  className="flex w-full items-center justify-between py-2.5 text-left text-xs transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 pr-3">
                    <div className="truncate font-semibold text-slate-900 dark:text-white">{asg.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {asg.className || 'Class'} · Due {asg.dueDate}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                      submitted
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {submitted ? (isStudent ? 'Submitted' : 'Active') : `${asg.maxScore} pts`}
                  </span>
                </button>
              );
            })}
            {assignments.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No assignments posted yet.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Staff-Only AI Early-Warning Cohort Insights */}
      {isStaff && (
        <section className="glass-card p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                <ShieldAlert className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  AI Early-Warning Cohort Insights
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Educator &amp; admin risk scan across attendance rates, missing work, and assessment mastery
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={ewBusy}
              onClick={handleRunEarlyWarning}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Sparkles className={`h-3.5 w-3.5 ${ewBusy ? 'animate-spin' : ''}`} />
              <span>{ewBusy ? 'Scanning Cohort...' : ewReport ? 'Refresh Risk Scan' : 'Run Early-Warning Scan'}</span>
            </button>
          </div>

          {ewError && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
              {ewError}
            </div>
          )}

          {ewReport ? (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="min-w-0 flex-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {ewReport.summary}
                </div>
                <div className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-center dark:border-slate-700 dark:bg-slate-900">
                  <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                    Cohort Health
                  </div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {ewReport.cohortHealthScore}/100
                  </div>
                </div>
              </div>

              {ewReport.atRiskStudents.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  {ewReport.atRiskStudents.map((item, idx) => {
                    const level = (item.riskLevel || 'LOW').toUpperCase();
                    const badgeCls =
                      level === 'HIGH'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : level === 'MEDIUM'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
                    return (
                      <div
                        key={`${item.studentName}-${idx}`}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{item.studentName}</span>
                          <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}>
                            {level} RISK
                          </span>
                        </div>
                        {item.reasons.length > 0 && (
                          <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600 dark:text-slate-300">
                            {item.reasons.slice(0, 3).map((r, rIdx) => (
                              <li key={rIdx}>{r}</li>
                            ))}
                          </ul>
                        )}
                        <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                          Action: {item.recommendedAction}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {ewReport.classInterventions.length > 0 && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Recommended Class Interventions</span>
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-600 dark:text-slate-300">
                    {ewReport.classInterventions.map((act, idx) => (
                      <li key={idx}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Click <strong>Run Early-Warning Scan</strong> to analyze live SmartAttend attendance, pending tasks, and grade averages for proactive student support.
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export const ClassesAndLearningView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    subjects: Subject[];
    enrollments: Enrollment[];
    assignments?: Assignment[];
    assessments?: Assessment[];
    submissions?: Submission[];
    grades?: GradeRecord[];
    gradebooks?: Gradebook[];
    leaderboardEntries?: ClassLeaderboardEntry[];
    allUsers: UserProfile[];
    schools?: School[];
    onNavigateTab?: (tab: PortalTab) => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  classes,
  subjects,
  enrollments,
  assignments = [],
  assessments = [],
  submissions = [],
  grades = [],
  gradebooks = [],
  leaderboardEntries = [],
  allUsers,
  schools = [],
  onNavigateTab,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const userDomain = useMemo(() => normalizeDomainFromEmail(user.orgDomain || user.email), [user.orgDomain, user.email]);
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('S2');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id || '');
  const [classSchoolId, setClassSchoolId] = useState(user.schoolId || schools[0]?.id || '');
  const [room, setRoom] = useState('Room 101');
  const [schedule, setSchedule] = useState('Mon / Wed · 09:00 AM');
  const [visibilityScope, setVisibilityScope] = useState<'DOMAIN_ONLY' | 'DOMAIN_AND_JOIN_CODE'>(
    'DOMAIN_AND_JOIN_CODE'
  );
  const [saving, setSaving] = useState(false);
  const [latestInvite, setLatestInvite] = useState<{ className: string; code: string } | null>(null);
  const [copiedInviteKey, setCopiedInviteKey] = useState<string | null>(null);
  const [generatingInviteClassId, setGeneratingInviteClassId] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joiningClass, setJoiningClass] = useState(false);
  const [classroomHeroError, setClassroomHeroError] = useState(false);

  // Enroll student state
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');

  // Google Classroom Sync state
  const [gCourses, setGCourses] = useState<ClassroomCourse[]>([]);
  const [gClassroomLoading, setGClassroomLoading] = useState(false);
  const [syncingCourseId, setSyncingCourseId] = useState<string | null>(null);
  const [syncingAllCourses, setSyncingAllCourses] = useState(false);
  const [gClassroomError, setGClassroomError] = useState<string | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [courseRoster, setCourseRoster] = useState<ClassroomStudent[]>([]);
  const [classroomAnnouncementText, setClassroomAnnouncementText] = useState('');

  const studentUsers = useMemo(() => allUsers.filter((u) => u.role === 'STUDENT'), [allUsers]);

  const handleLoadClassroomCourses = async () => {
    setGClassroomLoading(true);
    setGClassroomError(null);
    try {
      const list = await listClassroomCourses();
      setGCourses(list);
      if (list.length > 0 && !selectedCourseId) {
        setSelectedCourseId(list[0].id);
      }
      notify(`Loaded ${list.length} Google Classroom courses.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load Google Classroom.';
      setGClassroomError(
        msg === 'WORKSPACE_AUTH_REQUIRED'
          ? 'Google Classroom permission not connected yet. Click Connect Google Classroom below.'
          : msg
      );
    } finally {
      setGClassroomLoading(false);
    }
  };

  const handleImportCourseToCampus = async (course: ClassroomCourse) => {
    setSyncingCourseId(course.id);
    try {
      await trackAsyncActivity(`Syncing "${course.name}" from Google Classroom...`, async () => {
        let roster: ClassroomStudent[] = [];
        if (selectedCourseId === course.id && courseRoster.length > 0) {
          roster = courseRoster;
        } else {
          try {
            roster = await listClassroomStudents(course.id);
            setSelectedCourseId(course.id);
            setCourseRoster(roster);
          } catch {
            roster = [];
          }
        }

        const result = await syncGoogleClassroomCourseAndRoster(
          user,
          course,
          roster,
          schools,
          subjects,
          allUsers
        );
        notify(
          `Synced "${course.name}" & ${result.syncedStudentsCount} student roster record(s) into EduPulse & SmartAttend!`,
          'success'
        );
      });
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to sync Classroom course.', 'error');
    } finally {
      setSyncingCourseId(null);
    }
  };

  const handleSyncAllClassroomCourses = async () => {
    setSyncingAllCourses(true);
    setGClassroomError(null);
    try {
      await trackAsyncActivity('Syncing Google Classroom courses & rosters...', async () => {
        const coursesToSync = gCourses.length > 0 ? gCourses : await listClassroomCourses();
        if (gCourses.length === 0) setGCourses(coursesToSync);
        let totalCourses = 0;
        let totalStudents = 0;
        for (const course of coursesToSync) {
          let roster: ClassroomStudent[] = [];
          try {
            roster = await listClassroomStudents(course.id);
          } catch {
            roster = [];
          }
          const synced = await syncGoogleClassroomCourseAndRoster(
            user,
            course,
            roster,
            schools,
            subjects,
            allUsers
          );
          totalCourses += 1;
          totalStudents += synced.syncedStudentsCount;
        }
        notify(
          `Synced ${totalCourses} Google Classroom class(es) and ${totalStudents} student attendance roster record(s)!`,
          'success'
        );
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to sync Google Classroom courses.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        setGClassroomError(
          'Google Classroom permission not connected yet. Click Connect Google Classroom below.'
        );
      } else {
        notify(msg, 'error');
      }
    } finally {
      setSyncingAllCourses(false);
    }
  };

  const handleInspectRoster = async (courseId: string) => {
    setSelectedCourseId(courseId);
    setGClassroomLoading(true);
    try {
      const roster = await listClassroomStudents(courseId);
      setCourseRoster(roster);
      notify(`Fetched ${roster.length} enrolled students from Classroom.`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to fetch Classroom roster.', 'error');
    } finally {
      setGClassroomLoading(false);
    }
  };

  const handlePostClassroomAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId || !classroomAnnouncementText.trim()) return;
    const courseName = gCourses.find((c) => c.id === selectedCourseId)?.name || 'Classroom Course';
    askConfirm({
      title: 'Post to Google Classroom Stream',
      description: `Publish this announcement directly to Google Classroom course "${courseName}"?`,
      confirmLabel: 'Post Announcement',
      onConfirm: async () => {
        try {
          await createClassroomAnnouncement(selectedCourseId, classroomAnnouncementText.trim());
          setClassroomAnnouncementText('');
          notify(`Posted announcement to "${courseName}".`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Failed to post Classroom announcement.', 'error');
        }
      },
    });
  };

  const handleCopyInviteCode = async (code: string, key: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedInviteKey(key);
      window.setTimeout(() => setCopiedInviteKey((cur) => (cur === key ? null : cur)), 2000);
      notify('Class invite code copied to clipboard.', 'success');
    } catch {
      notify('Unable to copy automatically — please copy the code shown.', 'info');
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !subjectId) {
      notify('Class name and subject are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const subj = subjects.find((s) => s.id === subjectId);
      const chosenSchool = schools.find((s) => s.id === (classSchoolId || user.schoolId));
      const createdName = name.trim();
      const result = await createDomainClassWithInvite(user, {
        name: createdName,
        gradeLevel,
        subjectId,
        subjectName: subj?.name || 'Subject',
        school: chosenSchool,
        room: room.trim(),
        schedule: schedule.trim(),
        visibilityScope,
        generateInviteCode: visibilityScope === 'DOMAIN_AND_JOIN_CODE',
      });
      setName('');
      if (result.inviteCode) {
        setLatestInvite({ className: createdName, code: result.inviteCode });
        notify(`Class "${createdName}" created for @${userDomain} with invite code ${result.inviteCode}.`, 'success');
      } else {
        notify(`Domain-private class "${createdName}" created for @${userDomain}.`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create class.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleIssueInviteForClass = async (schoolClass: SchoolClass) => {
    setGeneratingInviteClassId(schoolClass.id);
    try {
      const res = await createClassJoinInvite(user, schoolClass);
      setLatestInvite({ className: schoolClass.name, code: res.inviteCode });
      notify(`Invite code ${res.inviteCode} ready for "${schoolClass.name}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate class invite code.', 'error');
    } finally {
      setGeneratingInviteClassId(null);
    }
  };

  const handleRedeemJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) return;
    setJoiningClass(true);
    try {
      await trackAsyncActivity('Verifying invite code & joining class...', async () => {
        const res = await redeemClassJoinCode(
          user,
          joinCodeInput,
          gradebooks.map((g) => g.id)
        );
        setJoinCodeInput('');
        notify(`Enrolled in "${res.className}"!`, 'success');
      });
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to join class with that code.', 'error');
    } finally {
      setJoiningClass(false);
    }
  };

  const handleEnrollStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !selectedStudentId) return;
    const cls = classes.find((c) => c.id === selectedClassId);
    const st = studentUsers.find((s) => s.uid === selectedStudentId);
    if (!cls || !st) return;

    try {
      await createRecord(
        'enrollments',
        {
          classId: cls.id,
          className: cls.name,
          ...(cls.schoolId ? { schoolId: cls.schoolId } : {}),
          ...(cls.orgDomain ? { orgDomain: cls.orgDomain } : {}),
          studentId: st.uid,
          studentName: st.displayName,
          studentEmail: st.email,
          status: 'ACTIVE',
          enrolledBy: user.uid,
        },
        `${cls.id}_${st.uid}`
      );
      await updateDoc(doc(db, 'classes', cls.id), {
        invitedStudentIds: arrayUnion(st.uid),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      const matchingBooks = gradebooks.filter((gb) => gb.classId === cls.id);
      if (matchingBooks.length > 0) {
        await Promise.all(
          matchingBooks.map((gb) =>
            updateDoc(doc(db, 'gradebooks', gb.id), {
              invitedStudentIds: arrayUnion(st.uid),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      }
      notify(`Enrolled ${st.displayName} into ${cls.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to enroll student.', 'error');
    }
  };

  const myEnrolledClassCount = useMemo(() => {
    const enrolledIds = new Set(
      enrollments.filter((e) => e.studentId === user.uid && e.status === 'ACTIVE').map((e) => e.classId)
    );
    return classes.filter((c) => enrolledIds.has(c.id)).length || classes.length;
  }, [classes, enrollments, user.uid]);

  const myRecordedMarksCount = useMemo(
    () => grades.filter((g) => g.studentId === user.uid).length,
    [grades, user.uid]
  );

  return (
    <div className="space-y-6">
      {user.role === 'STUDENT' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="grid items-stretch lg:grid-cols-12">
            <div className="flex flex-col justify-between p-6 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>@{userDomain} Workspace</span>
                  <span aria-hidden="true">·</span>
                  <span>Student Learning &amp; Verified Marks</span>
                </div>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
                  My Learning &amp; Class Rankings
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-slate-600 dark:text-slate-300">
                  Track your classmates leaderboard rank, join private teacher classes with an invite code, and review
                  your recorded gradebook percentages.
                </p>

                <div className="mt-4 grid grid-cols-3 gap-4 border-y border-slate-200/80 py-3 dark:border-slate-800">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active Classes</div>
                    <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {myEnrolledClassCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">My Recorded Marks</div>
                    <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-teal-600 dark:text-teal-400">
                      {myRecordedMarksCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Connected Gradebooks</div>
                    <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {gradebooks.length}
                    </div>
                  </div>
                </div>
              </div>

              <form onSubmit={handleRedeemJoinCode} className="mt-4 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter private class invite code (e.g. CLS-ABCD12)"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={joiningClass || !joinCodeInput.trim()}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{joiningClass ? 'Joining...' : 'Join Class'}</span>
                </button>
              </form>
            </div>

            <div className="relative min-h-[190px] bg-slate-100 lg:col-span-5 dark:bg-slate-950">
              {!classroomHeroError ? (
                <img
                  src="/src/assets/images/alegria_student_learning_1796477272172.jpg"
                  alt="Students collaborating in Alegria Corporate Memphis flat art inside EduPulse My Learning"
                  referrerPolicy="no-referrer"
                  onError={() => setClassroomHeroError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center bg-gradient-to-br from-teal-600/20 to-slate-900/20 p-6 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
                  EduPulse Student Learning Workspace
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <MemphisIllustration
                scene="classes_roster"
                className="hidden h-16 w-28 shrink-0 sm:block"
                imgClassName="h-full w-full object-cover"
              />
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Classes, Rosters &amp; Domain Access
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono tabular-nums">{classes.length}</span> classes ·{' '}
                  <span className="font-mono tabular-nums">{enrollments.length}</span> roster enrollments ·{' '}
                  <span className="font-mono tabular-nums">{grades.length}</span> recorded marks · Locked to @
                  {userDomain}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Domain-Scoped Visibility</span>
            </div>
          </div>

          {latestInvite && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300/70 bg-teal-50/70 px-4 py-3 text-xs dark:border-teal-500/30 dark:bg-teal-950/30">
              <div>
                <span className="font-semibold text-teal-900 dark:text-teal-200">
                  Invite code for {latestInvite.className}:
                </span>{' '}
                <code className="ml-1 rounded bg-white px-2 py-0.5 font-mono font-bold text-teal-700 dark:bg-slate-900 dark:text-teal-300">
                  {latestInvite.code}
                </code>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyInviteCode(latestInvite.code, 'latest')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
              >
                {copiedInviteKey === 'latest' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedInviteKey === 'latest' ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <MyLearningLeaderboardPanel
        user={user}
        palette={palette}
        notify={notify}
        classes={classes}
        enrollments={enrollments}
        assignments={assignments}
        assessments={assessments}
        submissions={submissions}
        grades={grades}
        leaderboardEntries={leaderboardEntries}
        allUsers={allUsers}
      />

      {user.role === 'STUDENT' && (
        <NamedGradebooksPanel
          user={user}
          palette={palette}
          notify={notify}
          askConfirm={askConfirm}
          classes={classes}
          gradebooks={gradebooks}
          grades={grades}
          enrollments={enrollments}
          allUsers={allUsers}
          assessments={assessments}
          compactStudentMode
        />
      )}

      {isStaff && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleCreateClass}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Create Domain-Private Class
              </h3>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Scoped to @{userDomain}
              </span>
            </div>
            <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Class Name (e.g. S3 Chemistry B)"
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {subjects.length === 0 && <option value="">Seed subjects in Admin first</option>}
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              <input
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                placeholder="Grade Level (S1-S6)"
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="Room"
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                placeholder="Schedule"
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                value={visibilityScope}
                onChange={(e) =>
                  setVisibilityScope(e.target.value as 'DOMAIN_ONLY' | 'DOMAIN_AND_JOIN_CODE')
                }
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="DOMAIN_AND_JOIN_CODE">Same Domain + Invite Join Code</option>
                <option value="DOMAIN_ONLY">Same Domain Users Only</option>
              </select>
              {schools.length > 0 && (
                <select
                  value={classSchoolId}
                  onChange={(e) => setClassSchoolId(e.target.value)}
                  className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">All Campus Schools on @{userDomain}</option>
                  {schools
                    .filter((s) => s.status === 'ACTIVE')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
            <button
              type="submit"
              disabled={saving || subjects.length === 0}
              className={`mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{saving ? 'Creating...' : 'Create Private Class'}</span>
            </button>
          </form>

          <form
            onSubmit={handleEnrollStudent}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Enroll Student in Class Roster
            </h3>
            <div className="mt-3 space-y-3 text-xs">
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select class...</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.gradeLevel})
                  </option>
                ))}
              </select>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select student account...</option>
                {studentUsers.map((st) => (
                  <option key={st.uid} value={st.uid}>
                    {st.displayName} ({st.email})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!selectedClassId || !selectedStudentId}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Add to Roster</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Classes Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {classes.map((c) => {
          const enrolledCount = enrollments.filter((e) => e.classId === c.id && e.status === 'ACTIVE').length;
          const isGoogleSynced = c.externalSource === 'GOOGLE_CLASSROOM';
          const domainLabel = c.orgDomain || userDomain;
          return (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span>{c.gradeLevel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{c.subjectName || 'Course'}</span>
                      <span aria-hidden="true">·</span>
                      <span>@{domainLabel}</span>
                      {isGoogleSynced && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-blue-600 dark:text-blue-400">Google Classroom</span>
                        </>
                      )}
                    </div>
                    <h4 className="mt-1 truncate font-display text-base font-bold text-slate-900 dark:text-white">
                      {c.name}
                    </h4>
                  </div>
                  <BookOpen className={`h-4 w-4 shrink-0 ${palette.primaryText}`} />
                </div>
                <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                  <div>School: {c.schoolName || 'EduPulse Campus Network'}</div>
                  <div>Teacher: {c.teacherName}</div>
                  <div>Room: {c.room || 'Campus'}</div>
                  <div>Schedule: {c.schedule || 'Standard Timetable'}</div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500">
                    {enrolledCount} enrolled students
                    {c.inviteCodePreview ? ` · Code ${c.inviteCodePreview}` : ''}
                  </div>
                </div>
              </div>
              {isStaff && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('attendance')}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>SmartAttend ({enrolledCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleIssueInviteForClass(c)}
                    disabled={generatingInviteClassId === c.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <KeyRound className="h-3 w-3" />
                    <span>{generatingInviteClassId === c.id ? 'Issuing...' : 'Issue Invite Code'}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {classes.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
            {user.role === 'STUDENT'
              ? `No classes found for @${userDomain} yet. Ask your teacher for a class invite code above.`
              : `No domain classes created yet for @${userDomain}. Create your first private class above.`}
          </div>
        )}
      </div>

      {/* Google Classroom Two-Way Course Sync */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Google Classroom Sync (Courses, Student Rosters &amp; Attendance)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sync Google Classroom courses along with their full student rosters directly into EduPulse &amp; SmartAttend roll call.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isStaff && (
              <button
                type="button"
                onClick={() => void handleSyncAllClassroomCourses()}
                disabled={syncingAllCourses || gClassroomLoading}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingAllCourses ? 'animate-spin' : ''}`} />
                <span>{syncingAllCourses ? 'Syncing All...' : 'Sync All Classrooms & Rosters'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLoadClassroomCourses}
              disabled={gClassroomLoading || syncingAllCourses}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${gClassroomLoading ? 'animate-spin' : ''}`} />
              <span>Load Courses</span>
            </button>
          </div>
        </div>

        {gClassroomError && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            <p>{gClassroomError}</p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await connectWorkspaceScopes('classroom');
                  await handleLoadClassroomCourses();
                } catch (err: unknown) {
                  notify(err instanceof Error ? err.message : 'Classroom consent cancelled.', 'error');
                }
              }}
              className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              Connect Google Classroom
            </button>
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {gCourses.map((course) => {
            const matchedCampusClass = classes.find(
              (c) => c.id === `gcr_${course.id}` || c.classroomCourseId === course.id
            );
            const campusRosterCount = matchedCampusClass
              ? enrollments.filter(
                  (e) => e.classId === matchedCampusClass.id && e.status === 'ACTIVE'
                ).length
              : 0;
            const isSyncingThis = syncingCourseId === course.id;
            return (
              <div
                key={course.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200/80 p-3.5 text-xs dark:border-slate-800"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{course.name}</span>
                    {course.alternateLink && (
                      <a
                        href={course.alternateLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600"
                        aria-label="Open in Google Classroom"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {course.section || 'Section'} · {course.courseState || 'ACTIVE'}
                  </div>
                  {matchedCampusClass && (
                    <div className="mt-1.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Synced · {campusRosterCount} students on roll
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {isStaff && (
                    <button
                      type="button"
                      disabled={isSyncingThis || syncingAllCourses}
                      onClick={() => void handleImportCourseToCampus(course)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                    >
                      {isSyncingThis
                        ? 'Syncing...'
                        : matchedCampusClass
                        ? 'Re-Sync Class & Roster'
                        : 'Sync Class & Roster'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleInspectRoster(course.id)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                  >
                    Roster ({selectedCourseId === course.id ? courseRoster.length : 'View'})
                  </button>
                  {matchedCampusClass && onNavigateTab && isStaff && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('attendance')}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
                    >
                      Attendance
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {selectedCourseId && isStaff && (
          <form onSubmit={handlePostClassroomAnnouncement} className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
            <input
              value={classroomAnnouncementText}
              onChange={(e) => setClassroomAnnouncementText(e.target.value)}
              placeholder="Post announcement to selected Google Classroom stream..."
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={!classroomAnnouncementText.trim()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>Post to Classroom</span>
            </button>
          </form>
        )}

        {courseRoster.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            {courseRoster.map((st) => (
              <span
                key={st.userId}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-800 dark:bg-slate-950"
              >
                {st.profile?.name?.fullName || st.profile?.emailAddress || st.userId}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const AssignmentsView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    assignments: Assignment[];
    submissions: Submission[];
    enrollments?: Enrollment[];
    assessments?: Assessment[];
    grades?: GradeRecord[];
    allUsers?: UserProfile[];
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  classes,
  assignments,
  submissions,
  enrollments = [],
  assessments = [],
  grades = [],
  allUsers = [],
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';

  // Teacher create assignment
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState(todayIso());
  const [maxScore, setMaxScore] = useState(100);
  const [pickedFile, setPickedFile] = useState<AttachedUploadItem | null>(null);
  const [creating, setCreating] = useState(false);

  // Student submission state
  const [activeAsgId, setActiveAsgId] = useState<string | null>(null);
  const [subContent, setSubContent] = useState('');
  const [subFile, setSubFile] = useState<AttachedUploadItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Teacher grading state
  const [gradeEdits, setGradeEdits] = useState<Record<string, { score: string; feedback: string }>>({});
  const [aiGradingId, setAiGradingId] = useState<string | null>(null);
  const [rubricNotes, setRubricNotes] = useState<Record<string, { strengths: string[]; improvements: string[] }>>({});

  // Google Classroom CourseWork Sync state
  const [crCourses, setCrCourses] = useState<ClassroomCourse[]>([]);
  const [crCourseId, setCrCourseId] = useState('');
  const [crCourseWork, setCrCourseWork] = useState<ClassroomCourseWork[]>([]);
  const [crBusy, setCrBusy] = useState(false);
  const [crError, setCrError] = useState<string | null>(null);

  const handleLoadCourseWork = async (targetCourseId = crCourseId) => {
    setCrBusy(true);
    setCrError(null);
    try {
      const list = crCourses.length > 0 ? crCourses : await listClassroomCourses();
      setCrCourses(list);
      const cid = targetCourseId || list[0]?.id || '';
      setCrCourseId(cid);
      if (cid) {
        const work = await listClassroomCourseWork(cid);
        setCrCourseWork(work);
        notify(`Synced ${work.length} Google Classroom assignments.`, 'success');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load Classroom CourseWork.';
      setCrError(
        msg === 'WORKSPACE_AUTH_REQUIRED'
          ? 'Google Classroom permission not connected yet. Connect below to sync assignments.'
          : msg
      );
    } finally {
      setCrBusy(false);
    }
  };

  const handleImportCourseWork = async (work: ClassroomCourseWork) => {
    const targetCls = classes[0];
    if (!targetCls) {
      notify('Create or import at least one class before importing assignments.', 'error');
      return;
    }
    const dueStr = work.dueDate
      ? `${work.dueDate.year}-${String(work.dueDate.month).padStart(2, '0')}-${String(work.dueDate.day).padStart(2, '0')}`
      : todayIso();
    try {
      await createRecord(
        'assignments',
        {
          classId: targetCls.id,
          className: targetCls.name,
          teacherId: user.uid,
          teacherName: user.displayName,
          title: work.title,
          description: work.description || 'Imported from Google Classroom',
          dueDate: dueStr,
          maxScore: work.maxPoints || 100,
          materialUrl: work.alternateLink || '',
          published: true,
        },
        `gcr_cw_${work.id}`
      );
      notify(`Imported "${work.title}" into EduPulse & School Calendar!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to import CourseWork.', 'error');
    }
  };

  const handlePushAssignmentToClassroom = (asg: Assignment) => {
    if (!crCourseId) {
      notify('Load and select a Google Classroom course first in the Classroom Sync bar below.', 'info');
      return;
    }
    const courseName = crCourses.find((c) => c.id === crCourseId)?.name || 'Google Classroom';
    askConfirm({
      title: 'Publish Assignment to Google Classroom',
      description: `Push "${asg.title}" (${asg.maxScore} pts, due ${asg.dueDate}) to "${courseName}"?`,
      confirmLabel: 'Publish to Classroom',
      onConfirm: async () => {
        try {
          await createClassroomCourseWork(crCourseId, {
            title: asg.title,
            description: asg.description,
            maxPoints: asg.maxScore,
            dueDateIso: asg.dueDate,
          });
          notify(`Published "${asg.title}" to Google Classroom!`, 'success');
          await handleLoadCourseWork(crCourseId);
        } catch (err: unknown) {
          notify(
            err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED'
              ? 'Please connect Google Classroom permissions first.'
              : err instanceof Error
              ? err.message
              : 'Classroom publish failed.',
            'error'
          );
        }
      },
    });
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCls = classes.find((c) => c.id === classId) || classes[0];
    if (!targetCls || !title.trim()) {
      notify('Select a class and enter an assignment title.', 'error');
      return;
    }
    setCreating(true);
    try {
      await createRecord('assignments', {
        classId: targetCls.id,
        className: targetCls.name,
        teacherId: user.uid,
        teacherName: user.displayName,
        title: title.trim(),
        description: description.trim(),
        dueDate,
        maxScore: Number(maxScore) || 100,
        ...(pickedFile
          ? {
              ...(pickedFile.driveFileId ? { driveFileId: pickedFile.driveFileId.slice(0, 160) } : {}),
              driveFileName: pickedFile.name.slice(0, 200),
              materialUrl: pickedFile.url || '',
            }
          : {}),
        published: true,
      });
      setTitle('');
      setDescription('');
      setPickedFile(null);
      notify('Assignment published! Deadlines automatically sync to School Calendar.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create assignment.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSubmitAssignment = async (asg: Assignment) => {
    if (!subContent.trim() && !subFile) {
      notify('Please enter your response or attach a file from your device or Google Drive.', 'error');
      return;
    }
    const resolvedContent =
      subContent.trim() || (subFile ? `Submitted attached file: ${subFile.name}` : '');
    setSubmitting(true);
    try {
      const existing = submissions.find((s) => s.assignmentId === asg.id && s.studentId === user.uid);
      const attachmentFields = subFile
        ? {
            ...(subFile.driveFileId ? { driveFileId: subFile.driveFileId.slice(0, 160) } : {}),
            driveFileName: subFile.name.slice(0, 200),
            ...(subFile.url ? { attachmentUrl: subFile.url } : {}),
          }
        : {};
      if (existing && existing.status !== 'GRADED') {
        await updateDoc(doc(db, 'submissions', existing.id), {
          content: resolvedContent.slice(0, 8000),
          ...attachmentFields,
          status: 'RESUBMITTED',
          updatedAt: serverTimestamp(),
        });
        notify('Assignment resubmitted successfully.', 'success');
      } else {
        await addDoc(collection(db, 'submissions'), {
          assignmentId: asg.id,
          classId: asg.classId,
          studentId: user.uid,
          studentName: user.displayName,
          content: resolvedContent.slice(0, 8000),
          ...attachmentFields,
          status: 'SUBMITTED',
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        notify('Assignment submitted!', 'success');
      }
      setActiveAsgId(null);
      setSubContent('');
      setSubFile(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'submissions');
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to submit assignment right now.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAiRubricGrade = async (asg: Assignment, sub: Submission) => {
    if (!isStaff) return;
    const text = (sub.content || '').trim() || `Submitted attachment: ${sub.driveFileName || 'Coursework file'}`;
    if (text.length < 4) {
      notify('Submission text is empty for AI rubric evaluation.', 'error');
      return;
    }
    setAiGradingId(sub.id);
    try {
      const res = await callServerAI<{
        rubricDraft: {
          totalScore: number;
          maxTotal: number;
          strengths: string[];
          improvements: string[];
          feedbackDraft: string;
        };
      }>('/api/ai/rubric-grade', {
        assignmentTitle: asg.title,
        assignmentPrompt: asg.description,
        studentName: sub.studentName,
        submissionContent: text,
        maxScore: asg.maxScore,
      });
      setGradeEdits((prev) => ({
        ...prev,
        [sub.id]: {
          score: String(res.rubricDraft.totalScore),
          feedback: res.rubricDraft.feedbackDraft,
        },
      }));
      setRubricNotes((prev) => ({
        ...prev,
        [sub.id]: {
          strengths: res.rubricDraft.strengths || [],
          improvements: res.rubricDraft.improvements || [],
        },
      }));
      notify(`AI suggested ${res.rubricDraft.totalScore}/${asg.maxScore} for ${sub.studentName}. Review & click Save Grade.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Rubric Grader failed.', 'error');
    } finally {
      setAiGradingId(null);
    }
  };

  const handleGradeSubmission = async (sub: Submission, maxPts: number) => {
    if (!isStaff) {
      notify('Only Teachers and Administrators can grade submissions.', 'error');
      return;
    }
    const edit = gradeEdits[sub.id];
    const numScore = Number(edit?.score);
    if (Number.isNaN(numScore) || numScore < 0 || numScore > maxPts) {
      notify(`Enter a valid score between 0 and ${maxPts}.`, 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'submissions', sub.id), {
        score: numScore,
        feedback: (edit?.feedback || '').trim(),
        status: 'GRADED',
        gradedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      const asg = assignments.find((a) => a.id === sub.assignmentId);
      const cls = classes.find((c) => c.id === sub.classId);
      const pct = (numScore / Math.max(1, maxPts)) * 100;
      const letter = pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : 'E';
      if (asg && cls) {
        await recordOfficialGrade(user, {
          classId: cls.id,
          schoolId: cls.schoolId || user.schoolId,
          assessmentId: asg.id,
          assessmentTitle: asg.title,
          sourceType: 'ASSIGNMENT',
          studentId: sub.studentId,
          studentName: sub.studentName,
          score: numScore,
          maxScore: maxPts,
          letterGrade: letter,
          remarks: (edit?.feedback || '').trim(),
        }).catch(() => {});

        const updatedSubs = submissions.map((s) =>
          s.id === sub.id
            ? { ...s, score: numScore, feedback: (edit?.feedback || '').trim(), status: 'GRADED' as const, gradedBy: user.uid }
            : s
        );
        await syncClassLeaderboardSnapshot(user, {
          schoolClass: cls,
          enrollments,
          assignments,
          assessments,
          submissions: updatedSubs,
          grades,
          allUsers,
        }).catch(() => {});
      }
      notify(`Graded ${sub.studentName}'s submission (${numScore}/${maxPts}).`, 'success');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `submissions/${sub.id}`);
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to save submission grade.', 'error');
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <MemphisIllustration
          scene="study"
          className="hidden h-16 w-28 shrink-0 sm:block"
          imgClassName="h-full w-full object-cover"
        />
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Assignments &amp; Submissions
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Coursework deadlines sync directly into the School Calendar · Google Drive attachments supported
          </p>
        </div>
      </div>

      {isStaff && (
        <form
          onSubmit={handleCreateAssignment}
          className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Create & Publish Assignment
          </h3>
          <div className="mt-3 grid gap-3 text-xs sm:grid-cols-4">
            <select
              value={classId || classes[0]?.id || ''}
              onChange={(e) => setClassId(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Assignment title"
              className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="number"
                min={1}
                max={1000}
                value={maxScore}
                onChange={(e) => setMaxScore(Number(e.target.value))}
                placeholder="Pts"
                className="rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Instructions, rubric criteria, and expectations..."
            className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <DualFileUploadPicker
                value={pickedFile}
                onChange={setPickedFile}
                notify={notify}
                deviceLabel="Upload Material from Device"
                driveLabel="Attach Google Drive Material"
              />
            </div>
            <button
              type="submit"
              disabled={creating || classes.length === 0}
              className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 ${palette.primaryBg}`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{creating ? 'Publishing...' : 'Publish Assignment'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Assignments List */}
      <div className="space-y-4">
        {assignments.map((asg) => {
          const mySub = submissions.find((s) => s.assignmentId === asg.id && s.studentId === user.uid);
          const asgSubs = submissions.filter((s) => s.assignmentId === asg.id);

          return (
            <div
              key={asg.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {asg.className || 'Course'} · {asg.teacherName} · Due {asg.dueDate}
                  </div>
                  <h4 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
                    {asg.title}
                  </h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {asg.description}
                  </p>
                  {(asg.driveFileName || asg.materialUrl) && (
                    <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
                      <span>Attachment: {asg.driveFileName || 'Course Material'}</span>
                      {asg.materialUrl && (
                        <a
                          href={asg.materialUrl}
                          target="_blank"
                          rel="noreferrer"
                          download={asg.materialUrl.startsWith('data:') ? asg.driveFileName || asg.title : undefined}
                          className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Open</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div className="text-right">
                  <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {asg.maxScore} pts max
                  </span>
                  {isStaff && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => handlePushAssignmentToClassroom(asg)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        <UploadCloud className="h-3 w-3 text-blue-600" />
                        <span>Push to Classroom</span>
                      </button>
                    </div>
                  )}
                  {user.role === 'STUDENT' && (
                    <div className="mt-2">
                      {mySub ? (
                        <div className="space-y-1 text-xs">
                          <span className="inline-block rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            {mySub.status}
                            {typeof mySub.score === 'number' ? ` · ${mySub.score}/${asg.maxScore}` : ''}
                          </span>
                          {mySub.status !== 'GRADED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveAsgId(asg.id);
                                setSubContent(mySub.content);
                              }}
                              className="block w-full text-right text-[11px] font-semibold text-blue-600 hover:underline"
                            >
                              Update Submission
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAsgId(asg.id);
                            setSubContent('');
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                        >
                          <FileUp className="h-3.5 w-3.5" />
                          <span>Submit Work</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {user.role === 'STUDENT' && mySub?.feedback && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
                  <strong>Teacher Feedback:</strong> {mySub.feedback}
                </div>
              )}

              {user.role === 'STUDENT' && mySub?.attachmentUrl && (
                <div className="mt-2 text-xs">
                  <a
                    href={mySub.attachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                    download={mySub.attachmentUrl.startsWith('data:') ? mySub.driveFileName || 'submission' : undefined}
                    className="inline-flex items-center gap-1.5 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Submitted File ({mySub.driveFileName || 'Attachment'})</span>
                  </a>
                </div>
              )}

              {/* Student Submit Box */}
              {user.role === 'STUDENT' && activeAsgId === asg.id && (
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                  <textarea
                    rows={4}
                    value={subContent}
                    onChange={(e) => setSubContent(e.target.value)}
                    placeholder="Write your submission text, observations, or summary..."
                    className="w-full rounded-xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <DualFileUploadPicker
                        value={subFile}
                        onChange={setSubFile}
                        notify={notify}
                        deviceLabel="Upload Work from Device"
                        driveLabel="Attach Google Drive File"
                      />
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveAsgId(null)}
                        className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmitAssignment(asg)}
                        className={`rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
                      >
                        {submitting ? 'Submitting...' : 'Confirm Submission'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Staff Submissions Grading Table */}
              {isStaff && (
                <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Student Submissions ({asgSubs.length})
                  </div>
                  {asgSubs.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-400">No student submissions yet.</p>
                  ) : (
                    <div className="mt-2 space-y-2.5">
                      {asgSubs.map((sub) => {
                        const edit = gradeEdits[sub.id] || {
                          score: typeof sub.score === 'number' ? String(sub.score) : '',
                          feedback: sub.feedback || '',
                        };
                        return (
                          <div
                            key={sub.id}
                            className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {sub.studentName} · {sub.status}
                              </span>
                              {(sub.driveFileName || sub.attachmentUrl) && (
                                <div className="flex items-center gap-2 text-[11px]">
                                  <span className="text-slate-600 dark:text-slate-300">
                                    File: {sub.driveFileName || 'Attached File'}
                                  </span>
                                  {sub.attachmentUrl && (
                                    <a
                                      href={sub.attachmentUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      download={
                                        sub.attachmentUrl.startsWith('data:')
                                          ? sub.driveFileName || `${sub.studentName}-submission`
                                          : undefined
                                      }
                                      className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      <span>Open</span>
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                            <p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">
                              {sub.content}
                            </p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={asg.maxScore}
                                value={edit.score}
                                onChange={(e) =>
                                  setGradeEdits((prev) => ({
                                    ...prev,
                                    [sub.id]: { ...edit, score: e.target.value },
                                  }))
                                }
                                placeholder={`Score / ${asg.maxScore}`}
                                className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                              />
                              <input
                                value={edit.feedback}
                                onChange={(e) =>
                                  setGradeEdits((prev) => ({
                                    ...prev,
                                    [sub.id]: { ...edit, feedback: e.target.value },
                                  }))
                                }
                                placeholder="Constructive teacher feedback..."
                                className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                              />
                              <button
                                type="button"
                                disabled={aiGradingId === sub.id}
                                onClick={() => handleAiRubricGrade(asg, sub)}
                                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                              >
                                <Sparkles className={`h-3 w-3 ${aiGradingId === sub.id ? 'animate-spin' : ''}`} />
                                <span>{aiGradingId === sub.id ? 'Drafting...' : 'AI Rubric Grade'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleGradeSubmission(sub, asg.maxScore)}
                                className="whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                              >
                                Save Grade
                              </button>
                            </div>
                            {rubricNotes[sub.id] && (
                              <div className="mt-2 grid gap-2 rounded-lg border border-indigo-200/70 bg-indigo-50/40 p-2.5 text-[11px] sm:grid-cols-2 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                                <div>
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">Strengths:</span>{' '}
                                  {rubricNotes[sub.id].strengths.join(' · ') || 'Clear structure'}
                                </div>
                                <div>
                                  <span className="font-semibold text-amber-700 dark:text-amber-300">Next Steps:</span>{' '}
                                  {rubricNotes[sub.id].improvements.join(' · ') || 'Expand evidence'}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {assignments.length === 0 && (
          <IllustratedEmptyState
            scene="study"
            title="No assignments published yet"
            description="Coursework deadlines and device or Google Drive materials published here automatically synchronize into the School Calendar."
          />
        )}
      </div>

      {/* Google Classroom CourseWork Two-Way Sync */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Google Classroom CourseWork Sync
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Import assignments from Google Classroom or push EduPulse assignments back to your Classroom stream.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {crCourses.length > 0 && (
              <select
                value={crCourseId}
                onChange={(e) => handleLoadCourseWork(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {crCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => handleLoadCourseWork()}
              disabled={crBusy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${crBusy ? 'animate-spin' : ''}`} />
              <span>Sync Classroom CourseWork</span>
            </button>
          </div>
        </div>

        {crError && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            <p>{crError}</p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await connectWorkspaceScopes('classroom');
                  await handleLoadCourseWork();
                } catch (err: unknown) {
                  notify(err instanceof Error ? err.message : 'Classroom consent cancelled.', 'error');
                }
              }}
              className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              Connect Google Classroom
            </button>
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {crCourseWork.map((cw) => (
            <div key={cw.id} className="rounded-xl border border-slate-200/80 p-3.5 text-xs dark:border-slate-800">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-slate-900 dark:text-white">{cw.title}</div>
                {cw.alternateLink && (
                  <a href={cw.alternateLink} target="_blank" rel="noreferrer" className="text-blue-600">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">
                {cw.description || 'Classroom coursework'} · {cw.maxPoints || 100} pts
              </p>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => handleImportCourseWork(cw)}
                  className={`mt-2.5 rounded-lg px-3 py-1 text-[11px] font-semibold text-white ${palette.primaryBg}`}
                >
                  Import to EduPulse
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const AssessmentsAndGradebookView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    assessments: Assessment[];
    grades: GradeRecord[];
    allUsers: UserProfile[];
  }
> = ({ user, palette, notify, askConfirm, classes, assessments, grades, allUsers }) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const students = useMemo(() => allUsers.filter((u) => u.role === 'STUDENT'), [allUsers]);

  // Create Assessment
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<Assessment['type']>('QUIZ');
  const [scheduledDate, setScheduledDate] = useState(todayIso());
  const [maxScore, setMaxScore] = useState(100);

  // Record Grade
  const [gradeAssessmentId, setGradeAssessmentId] = useState('');
  const [gradeStudentId, setGradeStudentId] = useState('');
  const [gradeScore, setGradeScore] = useState('');
  const [gradeRemarks, setGradeRemarks] = useState('');

  // Interactive Quiz Attempt
  const [takingQuiz, setTakingQuiz] = useState<Assessment | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [quizResult, setQuizResult] = useState<{ score: number; total: number } | null>(null);

  // Google Forms Builder & Response Grading
  const [formQuizTitle, setFormQuizTitle] = useState('');
  const [formQText, setFormQText] = useState('');
  const [formQOptions, setFormQOptions] = useState('Option A, Option B, Option C, Option D');
  const [formQAnswer, setFormQAnswer] = useState('Option A');
  const [formIdInput, setFormIdInput] = useState('');
  const [activeForm, setActiveForm] = useState<GoogleFormSummary | null>(null);
  const [formResponses, setFormResponses] = useState<GoogleFormResponseItem[]>([]);
  const [formsBusy, setFormsBusy] = useState(false);
  const [formsError, setFormsError] = useState<string | null>(null);

  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    const cls = classes.find((c) => c.id === classId) || classes[0];
    if (!cls || !title.trim()) return;
    try {
      await createRecord('assessments', {
        classId: cls.id,
        className: cls.name,
        teacherId: user.uid,
        title: title.trim(),
        type,
        scheduledDate,
        maxScore: Number(maxScore) || 100,
        published: true,
        resultsApproved: false,
      });
      setTitle('');
      notify('Assessment created.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create assessment.', 'error');
    }
  };

  const handleRecordGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff) {
      notify('Only Teachers and Administrators can record grades.', 'error');
      return;
    }
    const asmt = assessments.find((a) => a.id === gradeAssessmentId);
    const st = students.find((s) => s.uid === gradeStudentId);
    const scoreNum = Number(gradeScore);
    if (!asmt || !st || Number.isNaN(scoreNum) || scoreNum < 0 || scoreNum > asmt.maxScore) {
      notify('Select assessment, student, and valid score.', 'error');
      return;
    }
    const pct = (scoreNum / asmt.maxScore) * 100;
    const letter = pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : 'E';

    try {
      await recordOfficialGrade(user, {
        classId: asmt.classId,
        schoolId: asmt.schoolId || user.schoolId,
        assessmentId: asmt.id,
        assessmentTitle: asmt.title,
        sourceType: 'ASSESSMENT',
        studentId: st.uid,
        studentName: st.displayName,
        score: scoreNum,
        maxScore: asmt.maxScore,
        letterGrade: letter,
        remarks: gradeRemarks.trim(),
      });
      setGradeScore('');
      setGradeRemarks('');
      notify(`Recorded ${scoreNum}/${asmt.maxScore} (${letter}) for ${st.displayName}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save grade.', 'error');
    }
  };

  const handleApproveResults = async (asmt: Assessment) => {
    try {
      await updateRecord('assessments', asmt.id, { resultsApproved: !asmt.resultsApproved });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: asmt.resultsApproved ? 'UNAPPROVE_RESULTS' : 'APPROVE_RESULTS',
        targetCollection: 'assessments',
        targetId: asmt.id,
        details: `${asmt.resultsApproved ? 'Revoked' : 'Approved'} official grade release for ${asmt.title}`,
      });
      notify(`Official results ${asmt.resultsApproved ? 'held' : 'approved'}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Approval update failed.', 'error');
    }
  };

  const submitInteractiveQuiz = () => {
    if (!takingQuiz?.questions) return;
    let earned = 0;
    let total = 0;
    takingQuiz.questions.forEach((q, idx) => {
      const pts = Number(q.points) || 1;
      total += pts;
      if (answers[idx] === q.correctAnswer) {
        earned += pts;
      }
    });
    setQuizResult({ score: earned, total });
    notify(`Practice quiz completed: ${earned}/${total} points.`, 'success');
  };

  const handlePickGoogleForm = async () => {
    setFormsError(null);
    try {
      const picked = await openGoogleDrivePicker('forms');
      if (picked) {
        setFormIdInput(picked.id);
        await handleLoadFormAndResponses(picked.id);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to pick Google Form.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes('picker_drive');
          notify('Drive Picker connected. Click Pick Google Form again.', 'info');
        } catch (e: unknown) {
          notify(e instanceof Error ? e.message : 'Picker consent cancelled.', 'error');
        }
      } else {
        setFormsError(msg);
      }
    }
  };

  const handleLoadFormAndResponses = async (targetId = formIdInput) => {
    if (!targetId.trim()) return;
    setFormsBusy(true);
    setFormsError(null);
    try {
      const summary = await getGoogleForm(targetId.trim());
      setActiveForm(summary);
      const responses = await listGoogleFormResponses(targetId.trim());
      setFormResponses(responses);
      notify(`Loaded "${summary.title}" (${responses.length} responses).`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch Google Form.';
      setFormsError(
        msg === 'WORKSPACE_AUTH_REQUIRED'
          ? 'Google Forms permissions not connected yet. Connect below.'
          : msg
      );
    } finally {
      setFormsBusy(false);
    }
  };

  const handleCreateQuickGoogleForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formQuizTitle.trim() || !formQText.trim()) return;
    const options = formQOptions
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (options.length < 2) {
      notify('Provide at least 2 comma-separated answer options.', 'error');
      return;
    }
    askConfirm({
      title: 'Create Graded Google Form Quiz',
      description: `Create a live Google Forms quiz "${formQuizTitle.trim()}" in your Drive?`,
      confirmLabel: 'Create Google Form',
      onConfirm: async () => {
        setFormsBusy(true);
        try {
          const created = await createGoogleFormQuiz({
            title: formQuizTitle.trim(),
            description: 'EduPulse Inter-School Quiz',
            questions: [
              {
                question: formQText.trim(),
                options,
                correctAnswer: formQAnswer.trim() || options[0],
                points: 10,
              },
            ],
          });
          setActiveForm(created);
          setFormIdInput(created.formId);
          setFormQuizTitle('');
          setFormQText('');
          notify(`Created Google Form "${created.title}".`, 'success');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Unable to create Google Form.';
          setFormsError(
            msg === 'WORKSPACE_AUTH_REQUIRED'
              ? 'Google Forms permissions not connected yet. Connect below.'
              : msg
          );
        } finally {
          setFormsBusy(false);
        }
      },
    });
  };

  const handleSyncFormResponseToGradebook = (resp: GoogleFormResponseItem) => {
    if (!isStaff) {
      notify('Only Teachers and Administrators can record grades.', 'error');
      return;
    }
    const score = Number(resp.totalScore ?? 0);
    const maxPts = Math.max(10, score);
    const targetCls = classes[0];
    if (!targetCls) {
      notify('Create or select a class before syncing Google Form grades.', 'error');
      return;
    }
    askConfirm({
      title: 'Record Google Form Score in Gradebook',
      description: `Save score ${score}/${maxPts} for "${resp.respondentEmail}" (${activeForm?.title || 'Google Form'}) into EduPulse Gradebook?`,
      confirmLabel: 'Record Grade',
      onConfirm: async () => {
        try {
          const matchedStudent = students.find(
            (s) => s.email.toLowerCase() === (resp.respondentEmail || '').toLowerCase()
          );
          const pct = (score / maxPts) * 100;
          const letter = pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : 'E';
          const safeFormId = (activeForm?.formId || 'google_form').replace(/[^a-zA-Z0-9_-]/g, '_');
          const safeStudentId = (matchedStudent?.uid || resp.responseId || 'respondent').replace(/[^a-zA-Z0-9_-]/g, '_');
          await recordOfficialGrade(user, {
            classId: targetCls.id,
            schoolId: targetCls.schoolId || user.schoolId,
            assessmentId: safeFormId,
            assessmentTitle: activeForm?.title || 'Google Form Quiz',
            sourceType: 'GOOGLE_FORM',
            studentId: safeStudentId,
            studentName: matchedStudent?.displayName || resp.respondentEmail || 'Respondent',
            score,
            maxScore: maxPts,
            letterGrade: letter,
            remarks: 'Synced from Google Forms',
          });
          notify('Synced Google Form response to Gradebook!', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to sync grade.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Assessments & Gradebook
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Quizzes, exams, marks ledger, and printable academic transcripts
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                `edupulse-grades-${todayIso()}.csv`,
                ['Student', 'Assessment', 'Score', 'Max Score', 'Letter'],
                grades.map((g) => [g.studentName, g.assessmentTitle || g.assessmentId, g.score, g.maxScore, g.letterGrade || ''])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => printReportPdf(`EduPulse-Gradebook-Transcript-${todayIso()}`)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print PDF</span>
          </button>
        </div>
      </div>

      {isStaff && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleCreateAssessment}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Schedule Quiz / Exam
            </h3>
            <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
              <select
                value={classId || classes[0]?.id || ''}
                onChange={(e) => setClassId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as Assessment['type'])}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="QUIZ">Quiz</option>
                <option value="EXAM">Term Exam</option>
                <option value="LAB_PRACTICAL">Lab Practical</option>
              </select>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Assessment title"
                className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="number"
                min={1}
                max={1000}
                value={maxScore}
                onChange={(e) => setMaxScore(Number(e.target.value))}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={classes.length === 0}
              className={`mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>Create Assessment</span>
            </button>
          </form>

          <form
            onSubmit={handleRecordGrade}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Record Student Grade
            </h3>
            <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
              <select
                value={gradeAssessmentId}
                onChange={(e) => setGradeAssessmentId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select assessment...</option>
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.maxScore} pts)
                  </option>
                ))}
              </select>
              <select
                value={gradeStudentId}
                onChange={(e) => setGradeStudentId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select student...</option>
                {students.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.displayName}
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                value={gradeScore}
                onChange={(e) => setGradeScore(e.target.value)}
                placeholder="Score earned"
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={gradeRemarks}
                onChange={(e) => setGradeRemarks(e.target.value)}
                placeholder="Remarks (optional)"
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              className={`mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
            >
              <Award className="h-3.5 w-3.5" />
              <span>Save Grade Record</span>
            </button>
          </form>
        </div>
      )}

      {/* Interactive Quiz Runner */}
      {takingQuiz && takingQuiz.questions && (
        <div className="rounded-2xl border border-blue-200 bg-white p-6 dark:border-blue-900/50 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{takingQuiz.title}</h3>
              <p className="text-xs text-slate-500">Interactive Practice Assessment</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTakingQuiz(null);
                setQuizResult(null);
                setAnswers({});
              }}
              className="text-xs font-semibold text-slate-500 hover:underline"
            >
              Close Quiz
            </button>
          </div>
          <div className="mt-4 space-y-4">
            {takingQuiz.questions.map((q, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">
                  {idx + 1}. {q.question} ({q.points} pts)
                </div>
                <div className="mt-2 space-y-1.5">
                  {(q.options || []).map((opt) => (
                    <label key={opt} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`quiz_q_${idx}`}
                        checked={answers[idx] === opt}
                        onChange={() => setAnswers((prev) => ({ ...prev, [idx]: opt }))}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
                {quizResult && (
                  <div className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                    Correct Answer: {q.correctAnswer} — {q.explanation}
                  </div>
                )}
              </div>
            ))}
          </div>
          {quizResult ? (
            <div className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
              Score: {quizResult.score} / {quizResult.total}
            </div>
          ) : (
            <button
              type="button"
              onClick={submitInteractiveQuiz}
              className={`mt-4 rounded-xl px-5 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
            >
              Check Answers
            </button>
          )}
        </div>
      )}

      {/* Assessments & Gradebook Tables */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Assessments ({assessments.length})
          </h3>
          <div className="mt-3 space-y-2.5">
            {assessments.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{a.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {a.className || 'Class'} · {a.type} · {a.scheduledDate} · {a.maxScore} pts
                    </div>
                  </div>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold ${
                      a.resultsApproved
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {a.resultsApproved ? 'Approved' : 'Draft / Open'}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {a.questions && a.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setTakingQuiz(a);
                        setAnswers({});
                        setQuizResult(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      <GraduationCap className="h-3 w-3" />
                      <span>Take Quiz ({a.questions.length} Qs)</span>
                    </button>
                  )}
                  {user.role === 'ADMINISTRATOR' && (
                    <button
                      type="button"
                      onClick={() => handleApproveResults(a)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{a.resultsApproved ? 'Hold Release' : 'Approve Results'}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Gradebook Ledger ({grades.length})
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3 font-semibold">Student</th>
                  <th className="py-2 pr-3 font-semibold">Assessment</th>
                  <th className="py-2 pr-3 font-semibold">Score</th>
                  <th className="py-2 font-semibold">Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {grades.map((g) => (
                  <tr key={g.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">{g.studentName}</td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {g.assessmentTitle || g.assessmentId}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">
                      {g.score} / {g.maxScore}
                    </td>
                    <td className="py-2.5 font-semibold text-blue-600 dark:text-blue-400">
                      {g.letterGrade || '—'}
                    </td>
                  </tr>
                ))}
                {grades.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      No grade records recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Google Forms Quiz Builder & Response Grading (Staff) */}
      {isStaff && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className={`h-5 w-5 ${palette.primaryText}`} />
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Google Forms Quiz Builder & Response Grading
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Build graded Google Forms quizzes, pick existing Forms from Drive, and sync student responses to Gradebook.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handlePickGoogleForm}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
                <span>Pick Google Form</span>
              </button>
            </div>
          </div>

          {formsError && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <p>{formsError}</p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await connectWorkspaceScopes('docs_forms');
                    setFormsError(null);
                    notify('Google Forms permissions connected.', 'success');
                  } catch (err: unknown) {
                    notify(err instanceof Error ? err.message : 'Forms consent cancelled.', 'error');
                  }
                }}
                className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                Connect Google Forms
              </button>
            </div>
          )}

          <div className="mt-4 grid gap-6 lg:grid-cols-12">
            <form onSubmit={handleCreateQuickGoogleForm} className="space-y-3 text-xs lg:col-span-5">
              <div className="font-semibold text-slate-800 dark:text-slate-200">Create Quick Google Form Quiz</div>
              <input
                required
                value={formQuizTitle}
                onChange={(e) => setFormQuizTitle(e.target.value)}
                placeholder="Quiz title (e.g. S2 Biology Checkpoint)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                required
                value={formQText}
                onChange={(e) => setFormQText(e.target.value)}
                placeholder="Question prompt..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={formQOptions}
                onChange={(e) => setFormQOptions(e.target.value)}
                placeholder="Comma-separated options"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={formQAnswer}
                onChange={(e) => setFormQAnswer(e.target.value)}
                placeholder="Exact correct answer option"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={formsBusy}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Google Form Quiz</span>
              </button>
            </form>

            <div className="space-y-3 text-xs lg:col-span-7">
              <div className="flex gap-2">
                <input
                  value={formIdInput}
                  onChange={(e) => setFormIdInput(e.target.value)}
                  placeholder="Paste Google Form ID or pick from Drive..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => handleLoadFormAndResponses()}
                  disabled={formsBusy || !formIdInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${formsBusy ? 'animate-spin' : ''}`} />
                  <span>Load Responses</span>
                </button>
              </div>

              {activeForm && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{activeForm.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {activeForm.itemsCount} items · {activeForm.isQuiz ? 'Quiz Mode Active' : 'Standard Form'}
                    </div>
                  </div>
                  {activeForm.responderUri && (
                    <a
                      href={activeForm.responderUri}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                    >
                      <span>Open Form</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              )}

              <div className="space-y-2">
                {formResponses.map((r) => (
                  <div
                    key={r.responseId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{r.respondentEmail}</div>
                      <div className="text-[11px] text-slate-500">
                        Score: {typeof r.totalScore === 'number' ? r.totalScore : 'Ungraded'} ·{' '}
                        {r.lastSubmittedTime ? r.lastSubmittedTime.slice(0, 16).replace('T', ' ') : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSyncFormResponseToGradebook(r)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      Sync to Gradebook
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
