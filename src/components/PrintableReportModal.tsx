import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Lock, Printer, ShieldCheck, X } from 'lucide-react';
import { BrandLogo, resolveSchoolLogo } from '../lib/branding';
import { exportToCsv, printReportPdf } from '../lib/exportUtils';
import { RolePalette } from '../lib/roleTheme';
import {
  AttendanceRecord,
  Enrollment,
  GradeRecord,
  School,
  SchoolClass,
  Submission,
  TranscriptRecord,
  UserProfile,
} from '../types/academic';

function formatPolicyModeLabel(mode?: string): string {
  if (mode === 'ALWAYS_ACTIVE_FULL') return 'Full Campus Access';
  if (mode === 'RESTRICTED_EXTERNAL_COMMS') return 'Internal Campus Only';
  return 'Verified Organization';
}

type ReportKind = 'student_transcript' | 'class_report' | 'governance_summary';

export const PrintableReportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  palette: RolePalette;
  schools: School[];
  classes: SchoolClass[];
  enrollments: Enrollment[];
  grades: GradeRecord[];
  submissions: Submission[];
  attendanceRecords: AttendanceRecord[];
  allUsers: UserProfile[];
  transcripts?: TranscriptRecord[];
}> = ({
  open,
  onClose,
  user,
  palette,
  schools,
  classes,
  enrollments,
  grades,
  submissions,
  attendanceRecords,
  allUsers,
  transcripts = [],
}) => {
  const isAdmin = user.role === 'ADMINISTRATOR';
  const isStaff = user.role === 'TEACHER' || isAdmin;

  const [reportKind, setReportKind] = useState<ReportKind>(
    user.role === 'STUDENT' ? 'student_transcript' : isAdmin ? 'governance_summary' : 'class_report'
  );
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    user.role === 'STUDENT' ? user.uid : allUsers.find((u) => u.role === 'STUDENT')?.uid || ''
  );

  useEffect(() => {
    if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const studentCandidates = useMemo(
    () => (isStaff ? allUsers.filter((u) => u.role === 'STUDENT') : [user]),
    [isStaff, allUsers, user]
  );

  const targetStudent = useMemo(
    () => studentCandidates.find((s) => s.uid === selectedStudentId) || user,
    [studentCandidates, selectedStudentId, user]
  );

  const studentGrades = useMemo(
    () => grades.filter((g) => g.studentId === targetStudent.uid),
    [grades, targetStudent.uid]
  );

  const studentAttendance = useMemo(
    () => attendanceRecords.filter((r) => r.studentId === targetStudent.uid),
    [attendanceRecords, targetStudent.uid]
  );

  const studentAttendancePct = useMemo(() => {
    if (studentAttendance.length === 0) return 100;
    const ok = studentAttendance.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    return Math.round((ok / studentAttendance.length) * 100);
  }, [studentAttendance]);

  const studentGradeAvg = useMemo(() => {
    if (studentGrades.length === 0) return null;
    const sum = studentGrades.reduce((acc, g) => acc + (g.score / g.maxScore) * 100, 0);
    return Math.round(sum / studentGrades.length);
  }, [studentGrades]);

  const officialTranscript = useMemo(() => {
    const matching = transcripts.filter((t) => t.studentId === targetStudent.uid);
    return matching.find((t) => t.locked) || matching[0] || null;
  }, [transcripts, targetStudent.uid]);

  const targetClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || classes[0] || null,
    [classes, selectedClassId]
  );

  const classRosterRows = useMemo(() => {
    if (!targetClass) return [];
    const roster = enrollments.filter((e) => e.classId === targetClass.id && e.status === 'ACTIVE');
    return roster.map((en) => {
      const sGrades = grades.filter((g) => g.classId === targetClass.id && g.studentId === en.studentId);
      const sAttend = attendanceRecords.filter(
        (r) => r.classId === targetClass.id && r.studentId === en.studentId
      );
      const avg =
        sGrades.length > 0
          ? `${Math.round(sGrades.reduce((a, g) => a + (g.score / g.maxScore) * 100, 0) / sGrades.length)}%`
          : '—';
      const attPct =
        sAttend.length > 0
          ? `${Math.round(
              (sAttend.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length /
                sAttend.length) *
                100
            )}%`
          : '—';
      const subs = submissions.filter(
        (s) => s.classId === targetClass.id && s.studentId === en.studentId
      ).length;
      return {
        studentName: en.studentName,
        status: en.status,
        gradeAvg: avg,
        attendanceRate: attPct,
        submissionsCount: subs,
      };
    });
  }, [targetClass, enrollments, grades, attendanceRecords, submissions]);

  const reportSchoolLabel = useMemo(() => {
    if (reportKind === 'student_transcript' && targetStudent.schoolName) {
      return targetStudent.schoolName;
    }
    if (reportKind === 'class_report' && targetClass?.schoolName) {
      return targetClass.schoolName;
    }
    return user.schoolName || 'EduPulse Inter-School Network';
  }, [reportKind, targetStudent, targetClass, user.schoolName]);

  const reportSchoolBrand = useMemo(() => {
    const schoolId =
      reportKind === 'student_transcript'
        ? targetStudent.schoolId
        : reportKind === 'class_report'
        ? targetClass?.schoolId
        : user.schoolId;
    return resolveSchoolLogo({
      schoolId,
      schoolName: reportSchoolLabel,
      schools,
    });
  }, [reportKind, targetStudent.schoolId, targetClass?.schoolId, user.schoolId, reportSchoolLabel, schools]);

  if (!open) return null;

  const resolveClassName = (classId: string) =>
    classes.find((c) => c.id === classId)?.name || 'Class';

  const handleExportCsv = () => {
    if (reportKind === 'student_transcript') {
      exportToCsv(
        `edupulse-transcript-${targetStudent.displayName.replace(/\s+/g, '-').toLowerCase()}.csv`,
        ['Student', 'School', 'Class', 'Assessment', 'Score', 'MaxScore', 'LetterGrade', 'Remarks'],
        studentGrades.map((g) => [
          targetStudent.displayName,
          targetStudent.schoolName || 'EduPulse Network',
          resolveClassName(g.classId),
          g.assessmentTitle || 'Assessment',
          g.score,
          g.maxScore,
          g.letterGrade || '',
          g.remarks || '',
        ])
      );
    } else if (reportKind === 'class_report' && targetClass) {
      exportToCsv(
        `edupulse-class-report-${targetClass.name.replace(/\s+/g, '-').toLowerCase()}.csv`,
        ['Class', 'Student', 'EnrollmentStatus', 'GradeAverage', 'AttendanceRate', 'Submissions'],
        classRosterRows.map((row) => [
          targetClass.name,
          row.studentName,
          row.status,
          row.gradeAvg,
          row.attendanceRate,
          row.submissionsCount,
        ])
      );
    } else {
      exportToCsv(
        'edupulse-governance-summary.csv',
        ['School', 'Code', 'Domain', 'PolicyMode', 'Status', 'Users', 'Classes'],
        schools.map((s) => [
          s.name,
          s.code,
          s.domain || 'edupulse.edu',
          s.policyMode || 'ORG_WORKSPACE_TIERED',
          s.status,
          allUsers.filter((u) => u.schoolId === s.id).length,
          classes.filter((c) => c.schoolId === s.id).length,
        ])
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Academic Report"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Controls Header (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <FileText className={`h-5 w-5 ${palette.primaryText}`} />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Printable Academic &amp; Institutional Reports
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Formatted for A4 PDF export or structured CSV archival
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => printReportPdf()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Report Selector Toolbar */}
        <div className="no-print flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3 text-xs dark:border-slate-800 dark:bg-slate-950">
          <select
            value={reportKind}
            onChange={(e) => setReportKind(e.target.value as ReportKind)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="student_transcript">Student Academic Transcript &amp; Attendance</option>
            {isStaff && <option value="class_report">Class Roster, Gradebook &amp; Attendance</option>}
            {isAdmin && <option value="governance_summary">Inter-School Governance Summary</option>}
          </select>

          {reportKind === 'student_transcript' && isStaff && (
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              {studentCandidates.map((s) => (
                <option key={s.uid} value={s.uid}>
                  {s.displayName} ({s.schoolName || s.email})
                </option>
              ))}
            </select>
          )}

          {reportKind === 'class_report' && isStaff && (
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.gradeLevel})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Printable Document Sheet */}
        <div className="print-report-sheet flex-1 overflow-y-auto bg-white p-8 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-5 dark:border-slate-700">
            <div className="flex items-center gap-3">
              <BrandLogo
                src={reportSchoolBrand.src}
                alt={reportSchoolBrand.alt}
                schoolName={reportSchoolLabel}
                className="h-12 w-16 rounded-xl border border-slate-200 bg-white p-1 object-contain"
              />
              <div>
                <div className="font-display text-lg font-bold">
                  {reportSchoolLabel}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  EduPulse Official Academic &amp; Operational Record
                </div>
              </div>
            </div>
            <div className="text-right font-mono text-xs text-slate-500 dark:text-slate-400">
              <div>Generated: {new Date().toLocaleDateString()}</div>
              <div>Issued by: {user.displayName}</div>
            </div>
          </div>

          {reportKind === 'student_transcript' && (
            <div className="mt-6 space-y-6">
              <div className="grid gap-4 rounded-xl border border-slate-200 p-4 text-xs sm:grid-cols-4 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Student Name</div>
                  <div className="mt-0.5 font-bold">{targetStudent.displayName}</div>
                  {(officialTranscript?.gradeLevel || targetStudent.gradeLevel) && (
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Level: {officialTranscript?.gradeLevel || targetStudent.gradeLevel}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-slate-500">Partner School</div>
                  <div className="mt-0.5 font-bold">
                    {targetStudent.schoolName || 'EduPulse Inter-School Network'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Academic Average &amp; GPA</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                    {studentGradeAvg !== null ? `${studentGradeAvg}%` : officialTranscript ? `${officialTranscript.avgPercent.toFixed(1)}%` : '—'}
                    {officialTranscript ? ` · GPA ${officialTranscript.gpa.toFixed(2)}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Attendance Rate</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                    {studentAttendancePct}% ({studentAttendance.length} logs)
                  </div>
                </div>
              </div>

              {officialTranscript && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-200">
                    {officialTranscript.locked ? (
                      <Lock className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
                    )}
                    <span>
                      {officialTranscript.locked ? 'Official Locked Transcript Seal' : 'Signed Draft Transcript'} ·{' '}
                      {officialTranscript.termName} ({officialTranscript.academicYear}) · {officialTranscript.totalCredits} Credits
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                    SHA-256 {officialTranscript.verificationDigest.slice(0, 16)}…
                  </div>
                </div>
              )}

              <div>
                <h3 className="font-display text-sm font-bold">Recorded Assessments &amp; Grades</h3>
                <table className="mt-2 w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 text-slate-500 dark:border-slate-700">
                      <th className="py-2 pr-3">Assessment</th>
                      <th className="py-2 pr-3">Class</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Grade</th>
                      <th className="py-2">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentGrades.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-slate-500">
                          No recorded assessment grades yet.
                        </td>
                      </tr>
                    ) : (
                      studentGrades.map((g) => (
                        <tr key={g.id} className="border-b border-slate-200 dark:border-slate-800">
                          <td className="py-2 pr-3 font-semibold">{g.assessmentTitle || 'Assessment'}</td>
                          <td className="py-2 pr-3">{resolveClassName(g.classId)}</td>
                          <td className="py-2 pr-3 font-mono tabular-nums">
                            {g.score}/{g.maxScore}
                          </td>
                          <td className="py-2 pr-3 font-mono font-bold">{g.letterGrade}</td>
                          <td className="py-2 text-slate-600 dark:text-slate-300">{g.remarks || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportKind === 'class_report' && (
            <div className="mt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold">
                    {targetClass ? `${targetClass.name} (${targetClass.gradeLevel})` : 'No Class Selected'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {targetClass?.schoolName || 'EduPulse Network'} · Teacher: {targetClass?.teacherName || 'Staff'}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums">
                  {classRosterRows.length} Active Students
                </span>
              </div>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-500 dark:border-slate-700">
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Grade Avg</th>
                    <th className="py-2 pr-3">Attendance</th>
                    <th className="py-2">Submissions</th>
                  </tr>
                </thead>
                <tbody>
                  {classRosterRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-500">
                        No enrolled students in this class section.
                      </td>
                    </tr>
                  ) : (
                    classRosterRows.map((r, i) => (
                      <tr key={i} className="border-b border-slate-200 dark:border-slate-800">
                        <td className="py-2 pr-3 font-semibold">{r.studentName}</td>
                        <td className="py-2 pr-3">{r.status}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums">{r.gradeAvg}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums">{r.attendanceRate}</td>
                        <td className="py-2 font-mono tabular-nums">{r.submissionsCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {reportKind === 'governance_summary' && (
            <div className="mt-6 space-y-5">
              <div className="grid gap-4 sm:grid-cols-4">
                {[
                  { label: 'Partner Schools', val: schools.length },
                  { label: 'Verified Accounts', val: allUsers.length },
                  { label: 'Active Classes', val: classes.length },
                  { label: 'Attendance Logs', val: attendanceRecords.length },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500">{k.label}</div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums">{k.val}</div>
                  </div>
                ))}
              </div>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-500 dark:border-slate-700">
                    <th className="py-2 pr-3">School</th>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Domain</th>
                    <th className="py-2 pr-3">Policy Mode</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {schools.map((s) => (
                    <tr key={s.id} className="border-b border-slate-200 dark:border-slate-800">
                      <td className="py-2 pr-3 font-semibold">{s.name}</td>
                      <td className="py-2 pr-3 font-mono">{s.code}</td>
                      <td className="py-2 pr-3 font-mono">{s.domain || 'edupulse.edu'}</td>
                      <td className="py-2 pr-3 text-[11px]">{formatPolicyModeLabel(s.policyMode)}</td>
                      <td className="py-2 font-semibold">{s.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
