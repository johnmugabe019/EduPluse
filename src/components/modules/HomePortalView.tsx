import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  GraduationCap,
  ListTodo,
  Lock,
  Plus,
  Printer,
  ShieldCheck,
  Sparkles,
  StickyNote,
  UserCheck,
} from 'lucide-react';
import {
  BrandLogo,
  EDUPULSE_LOGO_SRC,
  isHomeAccountUser,
  resolveAccountBrandLogo,
  resolveSchoolLogo,
  toggleHomeLogoPreference,
  useHomeLogoPreference,
} from '../../lib/branding';
import { callServerAI } from '../../lib/firebase';
import { createStudentTodo, updateStudentTodo } from '../../lib/firestoreService';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import {
  AttendanceRecord,
  CalendarNote,
  DriveSavedCopy,
  EffectivePermissions,
  GradeRecord,
  PortalTab,
  PrivateNote,
  School,
  SchoolClass,
  StudentTodo,
  UserPrivate,
  UserProfile,
} from '../../types/academic';
import { ClassicProportionPieChart, ProportionPieSlice } from '../ClassicProportionPieChart';
import { MemphisIllustration } from '../MemphisIllustration';

type HubSection = 'overview' | 'notes' | 'grades' | 'attendance' | 'todos' | 'profile';

interface ReportCardInsights {
  narrativeSummary: string;
  strengths: string[];
  focusAreas: string[];
  weeklyStudyPlan: string[];
}

interface AttendanceCoachReply {
  statusLabel: 'ON_TRACK' | 'WATCH' | 'PRIORITY';
  summary: string;
  coachingTips: string[];
}

export const HomePortalView: React.FC<{
  user: UserProfile;
  userPrivate: UserPrivate | null;
  palette: RolePalette;
  permissions: EffectivePermissions;
  schools: School[];
  classes: SchoolClass[];
  grades: GradeRecord[];
  attendanceRecords: AttendanceRecord[];
  privateNotes: PrivateNote[];
  savedCopies: DriveSavedCopy[];
  calendarNotes: CalendarNote[];
  studentTodos: StudentTodo[];
  onNavigateTab: (tab: PortalTab) => void;
  onOpenPrivatePad: () => void;
  onOpenReportModal: () => void;
  notify: (message: string, kind?: ToastKind) => void;
}> = ({
  user,
  userPrivate,
  palette,
  permissions,
  schools,
  classes,
  grades,
  attendanceRecords,
  privateNotes,
  savedCopies,
  calendarNotes,
  studentTodos,
  onNavigateTab,
  onOpenPrivatePad,
  onOpenReportModal,
  notify,
}) => {
  const [section, setSection] = useState<HubSection>('overview');
  const [reportAI, setReportAI] = useState<ReportCardInsights | null>(null);
  const [reportAiLoading, setReportAiLoading] = useState(false);
  const [attendanceAI, setAttendanceAI] = useState<AttendanceCoachReply | null>(null);
  const [attendanceAiLoading, setAttendanceAiLoading] = useState(false);
  const [quickTodoTitle, setQuickTodoTitle] = useState('');

  const [homeLogoPref] = useHomeLogoPreference(user.uid);
  const isHomeAccount = isHomeAccountUser(user);

  const mySchool = useMemo(
    () =>
      schools.find((s) => s.id === (user.schoolId || user.policyMatchedSchoolId)) ||
      permissions.matchedSchool ||
      null,
    [schools, user.schoolId, user.policyMatchedSchoolId, permissions.matchedSchool]
  );

  const brand = useMemo(
    () =>
      isHomeAccount
        ? resolveAccountBrandLogo(user, schools, homeLogoPref)
        : resolveSchoolLogo({
            school: mySchool,
            schoolId: user.schoolId,
            schoolName: user.schoolName,
            schools,
          }),
    [isHomeAccount, user, schools, homeLogoPref, mySchool]
  );

  const linkedSchoolTitle = mySchool?.name || user.schoolName || brand.schoolName;

  const myGrades = useMemo(
    () => grades.filter((g) => g.studentId === user.uid),
    [grades, user.uid]
  );

  const myAttendance = useMemo(
    () => attendanceRecords.filter((r) => r.studentId === user.uid),
    [attendanceRecords, user.uid]
  );

  const gradeAvgPct = useMemo(() => {
    if (myGrades.length === 0) return null;
    const sum = myGrades.reduce((acc, g) => acc + (g.score / Math.max(1, g.maxScore)) * 100, 0);
    return Math.round(sum / myGrades.length);
  }, [myGrades]);

  const attendanceCounts = useMemo(() => {
    let present = 0;
    let late = 0;
    let excused = 0;
    let absent = 0;
    myAttendance.forEach((r) => {
      if (r.status === 'PRESENT') present += 1;
      else if (r.status === 'LATE') late += 1;
      else if (r.status === 'EXCUSED') excused += 1;
      else absent += 1;
    });
    const total = myAttendance.length;
    const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 100;
    return { present, late, excused, absent, total, pct };
  }, [myAttendance]);

  const attendancePieSlices = useMemo<ProportionPieSlice[]>(() => {
    const raw: ProportionPieSlice[] = [
      { label: 'Present', value: attendanceCounts.present, color: '#9EBD77' },
      { label: 'Late', value: attendanceCounts.late, color: '#D6C67D' },
      { label: 'Excused', value: attendanceCounts.excused, color: '#8BA4C0' },
      { label: 'Absent', value: attendanceCounts.absent, color: '#E0A27A' },
    ];
    return raw.filter((s) => s.value > 0);
  }, [attendanceCounts]);

  const openTodos = useMemo(
    () => studentTodos.filter((t) => !t.completed),
    [studentTodos]
  );

  const resolveClassName = (classId: string) =>
    classes.find((c) => c.id === classId)?.name || 'Class';

  const handleGenerateReportAI = async () => {
    setReportAiLoading(true);
    try {
      const res = await callServerAI<{ insights?: ReportCardInsights }>(
        '/api/ai/report-card-insights',
        {
          studentName: user.displayName,
          schoolName: linkedSchoolTitle,
          attendancePct: attendanceCounts.pct,
          grades: myGrades.map((g) => ({
            title: g.assessmentTitle || 'Assessment',
            subject: resolveClassName(g.classId),
            score: g.score,
            maxScore: g.maxScore,
            letterGrade: g.letterGrade || '',
          })),
        }
      );
      if (res.insights) {
        setReportAI(res.insights);
        notify('AI Report Card Insights generated.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate AI insights.', 'error');
    } finally {
      setReportAiLoading(false);
    }
  };

  const handleGenerateAttendanceCoach = async () => {
    setAttendanceAiLoading(true);
    try {
      const res = await callServerAI<{ coach?: AttendanceCoachReply }>(
        '/api/ai/attendance-coach',
        {
          present: attendanceCounts.present,
          late: attendanceCounts.late,
          excused: attendanceCounts.excused,
          absent: attendanceCounts.absent,
          recentClasses: myAttendance.slice(0, 10).map((r) => ({
            className: r.className || resolveClassName(r.classId),
            status: r.status,
            date: r.sessionDate,
          })),
        }
      );
      if (res.coach) {
        setAttendanceAI(res.coach);
        notify('AI Attendance Coach updated.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate Attendance Coach.', 'error');
    } finally {
      setAttendanceAiLoading(false);
    }
  };

  const handleImportPlanToTodo = async (task: string) => {
    try {
      await createStudentTodo(user.uid, {
        schoolId: user.schoolId,
        title: task,
        priority: 'MEDIUM',
      });
      notify('Added study step to your To-Do List.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not add task.', 'error');
    }
  };

  const handleQuickAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTodoTitle.trim()) return;
    try {
      await createStudentTodo(user.uid, {
        schoolId: user.schoolId,
        title: quickTodoTitle,
        priority: 'MEDIUM',
      });
      setQuickTodoTitle('');
      notify('To-do added.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create to-do.', 'error');
    }
  };

  const navItems: Array<{ id: HubSection; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'notes', label: `My Notes (${privateNotes.length + savedCopies.length})` },
    { id: 'grades', label: `Gradebook & Report Card (${myGrades.length})` },
    { id: 'attendance', label: `Attendance Graph (${attendanceCounts.pct}%)` },
    { id: 'todos', label: `To-Do List (${openTodos.length})` },
    { id: 'profile', label: 'My Profile & Policies' },
  ];

  return (
    <div className="space-y-6">
      {/* Linked School Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <BrandLogo
              src={brand.src}
              alt={brand.alt}
              fallbackSrc={isHomeAccount ? EDUPULSE_LOGO_SRC : undefined}
              schoolName={isHomeAccount ? undefined : linkedSchoolTitle}
              schoolCode={isHomeAccount ? undefined : mySchool?.code}
              title={
                isHomeAccount && user.photoURL
                  ? 'Click to switch between Profile Logo and EduPulse Logo'
                  : undefined
              }
              onClick={
                isHomeAccount && user.photoURL
                  ? () => toggleHomeLogoPreference(user.uid)
                  : undefined
              }
              className={`h-14 w-14 rounded-2xl border border-slate-200 bg-white ${
                brand.isProfilePhoto ? 'object-cover' : 'p-1.5 object-contain'
              } ${isHomeAccount && user.photoURL ? 'cursor-pointer transition hover:opacity-90' : ''}`}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Home Account Hub · {linkedSchoolTitle}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <Lock className="h-3 w-3" />
                  <span>School Verified</span>
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Home Sign-In: {user.email}
                {user.linkedSchoolEmail ? ` · Linked School Account: ${user.linkedSchoolEmail}` : ''}
                {mySchool?.city ? ` · ${mySchool.city}, ${mySchool.country || ''}` : ''}
                {mySchool?.privacyFramework ? ` · ${mySchool.privacyFramework}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <MemphisIllustration
              scene="home_hub"
              className="hidden h-16 w-28 shrink-0 lg:block"
              imgClassName="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={onOpenPrivatePad}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <StickyNote className="h-3.5 w-3.5" />
              <span>Open Private Pad</span>
            </button>
            <button
              type="button"
              onClick={onOpenReportModal}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Printable Report Card</span>
            </button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          {navItems.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                section === tab.id
                  ? palette.activeNav
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Overview KPIs */}
      {section === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Grade Average</span>
                <Award className={`h-4 w-4 ${palette.primaryText}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {gradeAvgPct !== null ? `${gradeAvgPct}%` : '—'}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {myGrades.length} recorded assessments
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Attendance Rate</span>
                <UserCheck className={`h-4 w-4 ${palette.primaryText}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {attendanceCounts.pct}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {attendanceCounts.present} present · {attendanceCounts.late} late · {attendanceCounts.absent} absent
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>My Notes &amp; Saved</span>
                <BookOpen className={`h-4 w-4 ${palette.primaryText}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {privateNotes.length + savedCopies.length + calendarNotes.length}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {privateNotes.length} private · {savedCopies.length} vault · {calendarNotes.length} calendar
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Open To-Do Tasks</span>
                <ListTodo className={`h-4 w-4 ${palette.primaryText}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {openTodos.length}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {studentTodos.length - openTodos.length} completed
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Attendance Graph Snapshot */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <ClassicProportionPieChart
                title="My Attendance Breakdown"
                slices={attendancePieSlices}
                emptyText="No attendance sessions recorded yet for your student account."
                height={260}
              />
            </div>

            {/* Quick To-Do & AI Snapshot */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Home Study Action List
                  </h3>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('todos')}
                    className={`text-xs font-semibold ${palette.primaryText}`}
                  >
                    Open Full To-Do View →
                  </button>
                </div>
                <form onSubmit={handleQuickAddTodo} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={quickTodoTitle}
                    onChange={(e) => setQuickTodoTitle(e.target.value)}
                    placeholder="Add a homework or revision task..."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="submit"
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </form>

                <div className="mt-3 space-y-2">
                  {studentTodos.slice(0, 5).map((todo) => (
                    <label
                      key={todo.id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={todo.completed}
                          onChange={() =>
                            updateStudentTodo(todo.id, { completed: !todo.completed }).catch(() => {})
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                        />
                        <span
                          className={
                            todo.completed
                              ? 'line-through text-slate-400'
                              : 'font-medium text-slate-800 dark:text-slate-100'
                          }
                        >
                          {todo.title}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {todo.dueDate || todo.priority}
                      </span>
                    </label>
                  ))}
                  {studentTodos.length === 0 && (
                    <p className="py-4 text-center text-xs text-slate-500">
                      No to-do items yet. Add one above or extract tasks from AI Report Card Insights.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notes Section */}
      {section === 'notes' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Private Notes ({privateNotes.length})
              </h3>
              <button
                type="button"
                onClick={onOpenPrivatePad}
                className={`text-xs font-semibold ${palette.primaryText}`}
              >
                Edit in Pad
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {privateNotes.map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800"
                >
                  <div className="font-bold text-slate-900 dark:text-white">{n.title}</div>
                  <p className="mt-1 line-clamp-3 text-slate-600 dark:text-slate-300">{n.content}</p>
                </div>
              ))}
              {privateNotes.length === 0 && (
                <p className="text-xs text-slate-500">No private notes saved yet.</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Hope Drive Vault Copies ({savedCopies.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('edu_drive')}
                className={`text-xs font-semibold ${palette.primaryText}`}
              >
                Open Drive
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {savedCopies.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800"
                >
                  <div className="font-bold text-slate-900 dark:text-white">{c.title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {c.sourceNetworkName} · {c.sizeLabel}
                  </div>
                </div>
              ))}
              {savedCopies.length === 0 && (
                <p className="text-xs text-slate-500">No Drive copies pinned offline yet.</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Calendar Notes ({calendarNotes.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className={`text-xs font-semibold ${palette.primaryText}`}
              >
                Open Calendar
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {calendarNotes.map((cn) => (
                <div
                  key={cn.id}
                  className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800"
                >
                  <div className="font-bold text-slate-900 dark:text-white">{cn.title}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">{cn.date}</div>
                </div>
              ))}
              {calendarNotes.length === 0 && (
                <p className="text-xs text-slate-500">No personal calendar notes saved yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Grades & Printable Report Card */}
      {section === 'grades' && (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                My Gradebook &amp; Official Report Card
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Overall Average: {gradeAvgPct !== null ? `${gradeAvgPct}%` : 'Pending assessments'} · Attendance: {attendanceCounts.pct}%
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={reportAiLoading}
                onClick={handleGenerateReportAI}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{reportAiLoading ? 'Analyzing...' : 'AI Report Card Insights'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenReportModal}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print / Export PDF</span>
              </button>
            </div>
          </div>

          {reportAI && (
            <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30">
              <div className="font-bold text-indigo-900 dark:text-indigo-200">
                AI Academic Advisor Commentary
              </div>
              <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                {reportAI.narrativeSummary}
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-100">Strengths</div>
                  <ul className="mt-1 list-disc pl-4 text-slate-600 dark:text-slate-300">
                    {reportAI.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-100">Focus Areas</div>
                  <ul className="mt-1 list-disc pl-4 text-slate-600 dark:text-slate-300">
                    {reportAI.focusAreas.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>
              </div>
              {reportAI.weeklyStudyPlan.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    Personalized Weekly Study Plan
                  </div>
                  {reportAI.weeklyStudyPlan.map((step, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <span>{step}</span>
                      <button
                        type="button"
                        onClick={() => handleImportPlanToTodo(step)}
                        className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700"
                      >
                        + To-Do
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3">Assessment</th>
                  <th className="py-2 pr-3">Class</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Grade</th>
                  <th className="py-2">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {myGrades.map((g) => (
                  <tr key={g.id} className="border-b border-slate-100 dark:border-slate-800/70">
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                      {g.assessmentTitle || 'Assessment'}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {resolveClassName(g.classId)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">
                      {g.score}/{g.maxScore}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-bold text-slate-900 dark:text-white">
                      {g.letterGrade || '—'}
                    </td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-300">{g.remarks || '—'}</td>
                  </tr>
                ))}
                {myGrades.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No recorded assessment grades yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Attendance Graph & Coach */}
      {section === 'attendance' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <ClassicProportionPieChart
              title="Student Attendance Summary"
              slices={attendancePieSlices}
              emptyText="No attendance logs recorded yet."
              height={300}
            />
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                AI Attendance &amp; Punctuality Coach
              </h3>
              <button
                type="button"
                disabled={attendanceAiLoading}
                onClick={handleGenerateAttendanceCoach}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{attendanceAiLoading ? 'Analyzing...' : 'Analyze Attendance'}</span>
              </button>
            </div>

            {attendanceAI && (
              <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <div className="font-bold text-indigo-900 dark:text-indigo-200">
                  Status: {attendanceAI.statusLabel}
                </div>
                <p className="text-slate-700 dark:text-slate-200">{attendanceAI.summary}</p>
                <ul className="list-disc pl-4 text-slate-600 dark:text-slate-300">
                  {attendanceAI.coachingTips.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="max-h-64 space-y-2 overflow-y-auto">
              {myAttendance.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {rec.className || resolveClassName(rec.classId)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">{rec.sessionDate}</div>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                    {rec.status}
                  </span>
                </div>
              ))}
              {myAttendance.length === 0 && (
                <p className="py-4 text-center text-xs text-slate-500">No session history yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Embedded To-Do View */}
      {section === 'todos' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Home &amp; Class To-Do List
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage personal tasks or jump to the full To-Do Planner for priority &amp; due-date filters.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('todos')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
            >
              Open Full To-Do Planner
            </button>
          </div>
          <div className="mt-4 space-y-2">
            {studentTodos.map((todo) => (
              <div
                key={todo.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-2.5 text-xs dark:border-slate-800"
              >
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={todo.completed}
                    onChange={() =>
                      updateStudentTodo(todo.id, { completed: !todo.completed }).catch(() => {})
                    }
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span className={todo.completed ? 'line-through text-slate-400' : 'font-semibold'}>
                    {todo.title}
                  </span>
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {todo.subjectTag ? `${todo.subjectTag} · ` : ''}
                  {todo.dueDate || todo.priority}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Profile & Linked Policies */}
      {section === 'profile' && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <GraduationCap className={`h-4 w-4 ${palette.primaryText}`} />
              <span>Student Identity Summary</span>
            </h3>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="text-slate-500">Full Name</div>
                <div className="font-semibold text-slate-900 dark:text-white">{user.displayName}</div>
              </div>
              <div>
                <div className="text-slate-500">Student ID</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white">
                  {user.studentNumber || 'Assigned'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Home Account</div>
                <div className="font-semibold text-slate-900 dark:text-white">{user.email}</div>
              </div>
              <div>
                <div className="text-slate-500">Linked School Account</div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  {user.linkedSchoolEmail || 'Verified via Private Join Code'}
                </div>
              </div>
              {userPrivate?.guardianName && (
                <div>
                  <div className="text-slate-500">Guardian</div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {userPrivate.guardianName}
                  </div>
                </div>
              )}
              {userPrivate?.phone && (
                <div>
                  <div className="text-slate-500">Phone</div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {userPrivate.phone}
                  </div>
                </div>
              )}
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigateTab('profile')}
                className={`inline-flex items-center gap-1.5 font-semibold ${palette.primaryText}`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Update Emergency Contact Details →</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <ShieldCheck className={`h-4 w-4 ${palette.primaryText}`} />
              <span>Linked Campus Privacy &amp; Safety Policy</span>
            </h3>
            <div className="text-slate-600 dark:text-slate-300">
              {mySchool?.policyAgreementSummary || permissions.policySummary}
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Framework: {mySchool?.privacyFramework || 'GLOBAL_STANDARD'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                Policy v{mySchool?.policyVersion || '2026.1'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
