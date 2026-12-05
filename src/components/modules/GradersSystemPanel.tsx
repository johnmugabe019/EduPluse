import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  FileCheck2,
  GraduationCap,
  Lock,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  computeTranscriptSha256,
  createGraderPromotion,
  decideGraderPromotion,
  publishLockedTranscript,
} from '../../lib/firestoreService';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  GradeRecord,
  GraderPromotion,
  School,
  SchoolClass,
  TranscriptRecord,
  UserProfile,
} from '../../types/academic';
import { CorporateMemphisCharacterScene, DomainCharacterBrand } from '../MemphisIllustration';
import { isPersonalDomain } from '../../lib/policyEngine';

interface GradersSystemPanelProps extends ModuleContextProps {
  schools: School[];
  classes: SchoolClass[];
  grades: GradeRecord[];
  allUsers: UserProfile[];
  promotions: GraderPromotion[];
  transcripts: TranscriptRecord[];
  onOpenReportModal?: () => void;
}

function pctToGpa4(pct: number): number {
  if (pct >= 90) return 4.0;
  if (pct >= 85) return 3.7;
  if (pct >= 80) return 3.4;
  if (pct >= 75) return 3.0;
  if (pct >= 70) return 2.6;
  if (pct >= 65) return 2.2;
  if (pct >= 60) return 1.8;
  if (pct >= 50) return 1.2;
  return 0.5;
}

function pctToLetter(pct: number): string {
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  return 'E';
}

export const GradersSystemPanel: React.FC<GradersSystemPanelProps> = ({
  user,
  palette,
  notify,
  askConfirm,
  schools,
  classes,
  grades,
  allUsers,
  promotions,
  transcripts,
  onOpenReportModal,
}) => {
  const isAdmin = user.role === 'ADMINISTRATOR';
  const isStaff = user.role === 'TEACHER' || isAdmin;

  const [campusFilter, setCampusFilter] = useState<string>(user.schoolId || '');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    user.role === 'STUDENT' ? user.uid : ''
  );
  const [fromGrade, setFromGrade] = useState('Grade 10');
  const [toGrade, setToGrade] = useState('Grade 11');
  const [termName, setTermName] = useState('Term 2');
  const [academicYear, setAcademicYear] = useState('2025-2026');
  const [totalCredits, setTotalCredits] = useState(24);
  const [remarks, setRemarks] = useState('');
  const [lockOnPublish, setLockOnPublish] = useState(isAdmin);
  const [submittingPromo, setSubmittingPromo] = useState(false);
  const [submittingTranscript, setSubmittingTranscript] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [verifiedMap, setVerifiedMap] = useState<Record<string, boolean>>({});

  // Strictly campus-scoped student list for Teachers; full filter for Admins; self-only for Students
  const scopedStudents = useMemo(() => {
    if (user.role === 'STUDENT') return [user];
    const campusId = !isAdmin ? user.schoolId || '' : campusFilter;
    return allUsers.filter(
      (u) => u.role === 'STUDENT' && (!campusId || !u.schoolId || u.schoolId === campusId)
    );
  }, [allUsers, user, isAdmin, campusFilter]);

  useEffect(() => {
    if (user.role === 'STUDENT') {
      setSelectedStudentId(user.uid);
      return;
    }
    if (!selectedStudentId && scopedStudents.length > 0) {
      setSelectedStudentId(scopedStudents[0].uid);
    }
  }, [user.role, user.uid, scopedStudents, selectedStudentId]);

  const targetStudent = useMemo(
    () => scopedStudents.find((s) => s.uid === selectedStudentId) || (user.role === 'STUDENT' ? user : null),
    [scopedStudents, selectedStudentId, user]
  );

  useEffect(() => {
    if (targetStudent?.gradeLevel) {
      setFromGrade(targetStudent.gradeLevel);
      const match = targetStudent.gradeLevel.match(/(\d+)/);
      if (match) {
        const nextNum = Number(match[1]) + 1;
        setToGrade(targetStudent.gradeLevel.replace(match[1], String(nextNum)));
      }
    }
  }, [targetStudent?.uid, targetStudent?.gradeLevel]);

  const studentBreakdown = useMemo(() => {
    if (!targetStudent) return { avgPct: 0, gpa: 0, courses: [] as Array<{ course: string; score: number; maxScore: number; pct: number; letter: string }> };
    const stGrades = grades.filter((g) => g.studentId === targetStudent.uid);
    const courses = stGrades.map((g) => {
      const cls = classes.find((c) => c.id === g.classId);
      const pct = g.maxScore > 0 ? Math.round((g.score / g.maxScore) * 1000) / 10 : 0;
      return {
        course: g.assessmentTitle || cls?.name || 'Course Assessment',
        score: g.score,
        maxScore: g.maxScore,
        pct,
        letter: g.letterGrade || pctToLetter(pct),
      };
    });
    const avgPct =
      courses.length > 0
        ? Math.round((courses.reduce((sum, c) => sum + c.pct, 0) / courses.length) * 10) / 10
        : 0;
    const gpa =
      courses.length > 0
        ? Math.round((courses.reduce((sum, c) => sum + pctToGpa4(c.pct), 0) / courses.length) * 100) / 100
        : 0;
    return { avgPct, gpa, courses };
  }, [targetStudent, grades, classes]);

  const visiblePromotions = useMemo(() => {
    const campusId = !isAdmin ? user.schoolId || '' : campusFilter;
    return promotions.filter((p) => {
      if (user.role === 'STUDENT') return p.studentId === user.uid;
      if (campusId && p.schoolId !== campusId) return false;
      return true;
    });
  }, [promotions, user.role, user.uid, user.schoolId, isAdmin, campusFilter]);

  const visibleTranscripts = useMemo(() => {
    const campusId = !isAdmin ? user.schoolId || '' : campusFilter;
    return transcripts.filter((t) => {
      if (user.role === 'STUDENT') return t.studentId === user.uid;
      if (campusId && t.schoolId !== campusId) return false;
      return true;
    });
  }, [transcripts, user.role, user.uid, user.schoolId, isAdmin, campusFilter]);

  // Verify cryptographic SHA-256 integrity of each transcript record client-side
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      visibleTranscripts.map(async (tr) => {
        const expected = await computeTranscriptSha256({
          schoolId: tr.schoolId,
          studentId: tr.studentId,
          gradeLevel: tr.gradeLevel,
          termName: tr.termName,
          academicYear: tr.academicYear,
          gpa: Number(tr.gpa || 0),
          avgPercent: Number(tr.avgPercent || 0),
          courseBreakdownJson: tr.courseBreakdownJson || '[]',
        });
        return [tr.id, expected === tr.verificationDigest] as const;
      })
    )
      .then((entries) => {
        if (cancelled) return;
        const next: Record<string, boolean> = {};
        entries.forEach(([id, ok]) => {
          next[id] = ok;
        });
        setVerifiedMap(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visibleTranscripts]);

  const handleProposePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || !targetStudent) return;
    const schoolId = targetStudent.schoolId || user.schoolId || schools[0]?.id || 'sch_kigali_stem';
    const schoolName =
      schools.find((s) => s.id === schoolId)?.name ||
      targetStudent.schoolName ||
      user.schoolName ||
      'EduPulse Campus';

    if (!isAdmin && user.schoolId && schoolId !== user.schoolId) {
      notify('Campus security isolation allows proposing promotions only within your campus.', 'error');
      return;
    }

    setSubmittingPromo(true);
    try {
      await createGraderPromotion(user, {
        schoolId,
        schoolName,
        studentId: targetStudent.uid,
        studentName: targetStudent.displayName,
        fromGrade,
        toGrade,
        termName,
        gpaAverage: studentBreakdown.gpa,
        avgPercent: studentBreakdown.avgPct,
        remarks,
      });
      setRemarks('');
      notify(`Promotion proposal submitted for ${targetStudent.displayName} (${fromGrade} -> ${toGrade}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to propose cohort promotion.', 'error');
    } finally {
      setSubmittingPromo(false);
    }
  };

  const handleDecidePromotion = (
    promo: GraderPromotion,
    decision: 'APPROVED' | 'HELD' | 'REJECTED'
  ) => {
    if (!isAdmin) return;
    askConfirm({
      title: `${decision === 'APPROVED' ? 'Approve & Promote Student' : decision === 'HELD' ? 'Hold Promotion Review' : 'Reject Promotion'}`,
      description:
        decision === 'APPROVED'
          ? `Approve promotion of ${promo.studentName} from ${promo.fromGrade} to ${promo.toGrade}? This officially updates their student grade level.`
          : `Mark promotion review for ${promo.studentName} as ${decision}?`,
      confirmLabel: decision === 'APPROVED' ? 'Approve Promotion' : 'Confirm Decision',
      variant: decision === 'REJECTED' ? 'danger' : 'primary',
      onConfirm: async () => {
        setDecidingId(promo.id);
        try {
          await decideGraderPromotion(user, promo, decision);
          notify(
            decision === 'APPROVED'
              ? `${promo.studentName} promoted to ${promo.toGrade}.`
              : `Promotion status updated to ${decision}.`,
            'success'
          );
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to save promotion decision.', 'error');
        } finally {
          setDecidingId(null);
        }
      },
    });
  };

  const handlePublishTranscript = async () => {
    if (!isStaff || !targetStudent) return;
    const schoolId = targetStudent.schoolId || user.schoolId || schools[0]?.id || 'sch_kigali_stem';
    const schoolName =
      schools.find((s) => s.id === schoolId)?.name ||
      targetStudent.schoolName ||
      user.schoolName ||
      'EduPulse Campus';

    if (!isAdmin && user.schoolId && schoolId !== user.schoolId) {
      notify('Campus security isolation restricts transcripts to your campus.', 'error');
      return;
    }

    setSubmittingTranscript(true);
    try {
      const res = await publishLockedTranscript(user, {
        schoolId,
        schoolName,
        studentId: targetStudent.uid,
        studentName: targetStudent.displayName,
        gradeLevel: targetStudent.gradeLevel || fromGrade || 'Grade 10',
        termName: termName.trim() || 'Current Term',
        academicYear: academicYear.trim() || '2025-2026',
        gpa: studentBreakdown.gpa,
        avgPercent: studentBreakdown.avgPct,
        totalCredits: Number(totalCredits) || 24,
        courseBreakdown: studentBreakdown.courses,
        lockOnPublish: isAdmin ? lockOnPublish : false,
      });
      notify(
        isAdmin && lockOnPublish
          ? `Certified & locked official GPA transcript for ${targetStudent.displayName} (Seal ${res.digest.slice(0, 10)}…).`
          : `Published draft transcript for ${targetStudent.displayName}. Administrators can seal and lock it.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to publish transcript.', 'error');
    } finally {
      setSubmittingTranscript(false);
    }
  };

  const handleToggleTranscriptLock = (tr: TranscriptRecord) => {
    if (!isAdmin) return;
    let parsedBreakdown: Array<{ course: string; score: number; maxScore: number; pct: number; letter: string }> = [];
    try {
      parsedBreakdown = JSON.parse(tr.courseBreakdownJson || '[]');
    } catch {
      parsedBreakdown = [];
    }
    askConfirm({
      title: tr.locked ? 'Unlock Sealed Transcript' : 'Seal & Lock Official Transcript',
      description: tr.locked
        ? `Unlock ${tr.studentName}'s ${tr.termName} transcript so teachers can update marks?`
        : `Lock ${tr.studentName}'s ${tr.termName} GPA transcript (${tr.gpa.toFixed(2)}) with a SHA-256 integrity seal?`,
      confirmLabel: tr.locked ? 'Unlock Transcript' : 'Lock & Seal',
      onConfirm: async () => {
        await publishLockedTranscript(user, {
          schoolId: tr.schoolId,
          schoolName: tr.schoolName,
          studentId: tr.studentId,
          studentName: tr.studentName,
          gradeLevel: tr.gradeLevel,
          termName: tr.termName,
          academicYear: tr.academicYear,
          gpa: tr.gpa,
          avgPercent: tr.avgPercent,
          totalCredits: tr.totalCredits,
          courseBreakdown: parsedBreakdown,
          lockOnPublish: !tr.locked,
        });
        notify(tr.locked ? 'Transcript unlocked.' : 'Transcript locked and cryptographically sealed.', 'success');
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Campus Scope Controls */}
      {(() => {
        const activeCampus =
          schools.find((s) => s.id === (campusFilter || user.schoolId)) ||
          schools.find((s) => s.id === user.schoolId);
        const userDomain = user.orgDomain || (user.email.includes('@') ? user.email.split('@')[1] : '');
        const gradersBrand: DomainCharacterBrand | undefined =
          activeCampus || (userDomain && !isPersonalDomain(userDomain))
            ? {
                schoolName: activeCampus?.name || user.schoolName,
                domain: activeCampus?.domain || userDomain,
                code: activeCampus?.code,
                accentColor: activeCampus?.brandAccentColor,
                isCustomDomain: Boolean(activeCampus || !isPersonalDomain(userDomain)),
              }
            : undefined;
        return (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <CorporateMemphisCharacterScene
                  pose="graders"
                  domainBrand={gradersBrand}
                  className="hidden h-22 w-40 shrink-0 sm:block"
                />
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:hidden ${palette.softBg}`}>
                  <ShieldCheck className={`h-5 w-5 ${palette.primaryText}`} />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Secured Graders System · Cohort Promotions &amp; Verified GPA Transcripts
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Campus-isolated grade promotion approvals, cryptographic SHA-256 transcript seals, and printable report cards.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && schools.length > 0 && (
                  <select
                    aria-label="Filter campus"
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">All Campuses</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                {onOpenReportModal && (
                  <button
                    type="button"
                    onClick={onOpenReportModal}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Report Card</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Staff Workspace: Student Evaluator, Promotion Proposal & Transcript Issuer */}
      {isStaff && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Student Selection & Live GPA Snapshot */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h4 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <GraduationCap className={`h-4 w-4 ${palette.primaryText}`} />
              <span>Student Standing &amp; Transcript Builder</span>
            </h4>

            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Select Campus Student
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {scopedStudents.length === 0 ? (
                  <option value="">No students found in this campus</option>
                ) : (
                  scopedStudents.map((st) => (
                    <option key={st.uid} value={st.uid}>
                      {st.displayName} ({st.gradeLevel || st.className || 'Enrolled'})
                    </option>
                  ))
                )}
              </select>
            </div>

            {targetStudent && (
              <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="text-[11px] text-slate-500">Current Level</div>
                  <div className="mt-0.5 font-bold text-slate-900 dark:text-white">
                    {targetStudent.gradeLevel || fromGrade}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">4.0 GPA</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                    {studentBreakdown.gpa.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Mean Score</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {studentBreakdown.avgPct.toFixed(1)}%
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">Term</label>
                <input
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">Academic Year</label>
                <input
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">Credits</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={totalCredits}
                  onChange={(e) => setTotalCredits(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            {isAdmin && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3 py-2 text-[11px] font-medium text-indigo-900 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-200">
                <input
                  type="checkbox"
                  checked={lockOnPublish}
                  onChange={(e) => setLockOnPublish(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                <span>Seal &amp; lock official transcript with SHA-256 verification digest</span>
              </label>
            )}

            <button
              type="button"
              disabled={submittingTranscript || !targetStudent}
              onClick={() => void handlePublishTranscript()}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <FileCheck2 className="h-4 w-4" />
              <span>
                {submittingTranscript
                  ? 'Signing Transcript...'
                  : isAdmin && lockOnPublish
                  ? 'Issue & Lock Official GPA Transcript'
                  : 'Save Draft GPA Transcript'}
              </span>
            </button>
          </div>

          {/* Cohort Promotion Proposer */}
          <form
            onSubmit={handleProposePromotion}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <UserCheck className={`h-4 w-4 ${palette.primaryText}`} />
                <span>Propose Grade-Level Promotion</span>
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Requires Administrator approval before student level changes
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">From Grade Level</label>
                <input
                  required
                  value={fromGrade}
                  onChange={(e) => setFromGrade(e.target.value)}
                  placeholder="e.g. Grade 10 / S2"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">Promote To Grade</label>
                <input
                  required
                  value={toGrade}
                  onChange={(e) => setToGrade(e.target.value)}
                  placeholder="e.g. Grade 11 / S3"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                Faculty Committee Rationale &amp; Conduct Notes
              </label>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Summarize academic readiness, lab mastery, and attendance standing..."
                className="w-full rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <button
              type="submit"
              disabled={submittingPromo || !targetStudent}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
            >
              <Award className="h-4 w-4" />
              <span>{submittingPromo ? 'Submitting Proposal...' : 'Submit Promotion Proposal'}</span>
            </button>
          </form>
        </div>
      )}

      {/* Cohort Promotions Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Grade-Level Promotion Decisions ({visiblePromotions.length})
          </h4>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2 pr-3 font-semibold">Student</th>
                <th className="py-2 pr-3 font-semibold">Transition</th>
                <th className="py-2 pr-3 font-semibold">Term &amp; GPA</th>
                <th className="py-2 pr-3 font-semibold">Proposed By</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                {isAdmin && <th className="py-2 text-right font-semibold">Decision</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visiblePromotions.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                    {p.studentName}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">
                    {p.fromGrade} &rarr; {p.toGrade}
                  </td>
                  <td className="py-2.5 pr-3 font-mono tabular-nums">
                    {p.termName} · GPA {p.gpaAverage.toFixed(2)} ({p.avgPercent.toFixed(1)}%)
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{p.proposedByName}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        p.decisionStatus === 'APPROVED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : p.decisionStatus === 'REJECTED'
                          ? 'text-rose-600 dark:text-rose-400'
                          : p.decisionStatus === 'HELD'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-indigo-600 dark:text-indigo-400'
                      }`}
                    >
                      {p.decisionStatus === 'APPROVED' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : p.decisionStatus === 'REJECTED' ? (
                        <XCircle className="h-3.5 w-3.5" />
                      ) : null}
                      <span>
                        {p.decisionStatus === 'APPROVED'
                          ? 'Approved'
                          : p.decisionStatus === 'HELD'
                          ? 'On Hold'
                          : p.decisionStatus === 'REJECTED'
                          ? 'Declined'
                          : 'Pending Review'}
                      </span>
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="py-2.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={decidingId === p.id || p.decisionStatus === 'APPROVED'}
                          onClick={() => handleDecidePromotion(p, 'APPROVED')}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === p.id || p.decisionStatus === 'HELD'}
                          onClick={() => handleDecidePromotion(p, 'HELD')}
                          className="rounded-lg border border-amber-300 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-40 dark:border-amber-800 dark:text-amber-300"
                        >
                          Hold
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === p.id || p.decisionStatus === 'REJECTED'}
                          onClick={() => handleDecidePromotion(p, 'REJECTED')}
                          className="rounded-lg border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-800 dark:text-rose-300"
                        >
                          Decline
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {visiblePromotions.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="py-6 text-center text-xs text-slate-400">
                    No grade-level promotion proposals recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Verified Official Transcripts Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Tamper-Evident GPA Transcripts ({visibleTranscripts.length})
          </h4>
        </div>

        <div className="mt-3 space-y-3">
          {visibleTranscripts.map((tr) => {
            const integrityOk = verifiedMap[tr.id] !== false;
            return (
              <div
                key={tr.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{tr.studentName}</span>
                    <span className="text-slate-500">·</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {tr.gradeLevel} · {tr.termName} ({tr.academicYear})
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        tr.locked
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {tr.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                      <span>{tr.locked ? 'Official Locked' : 'Draft'}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      GPA {Number(tr.gpa).toFixed(2)} ({Number(tr.avgPercent).toFixed(1)}%)
                    </span>
                    <span>Credits: {tr.totalCredits}</span>
                    <span>Issued by: {tr.publishedByName}</span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono ${
                        integrityOk
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {integrityOk ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {integrityOk
                          ? `Verified Seal ${tr.verificationDigest.slice(0, 12)}…`
                          : 'Integrity Mismatch'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleToggleTranscriptLock(tr)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {tr.locked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                      <span>{tr.locked ? 'Unlock' : 'Seal & Lock'}</span>
                    </button>
                  )}
                  {onOpenReportModal && (
                    <button
                      type="button"
                      onClick={onOpenReportModal}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Printer className="h-3 w-3" />
                      <span>Report Card</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {visibleTranscripts.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-6 text-center dark:border-slate-800">
              <CorporateMemphisCharacterScene
                pose="graders"
                domainBrand={{
                  schoolName: user.schoolName,
                  domain: user.orgDomain,
                  isCustomDomain: Boolean(user.orgDomain && !isPersonalDomain(user.orgDomain)),
                }}
                className="h-28 w-48"
              />
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                No GPA transcripts issued yet. Select a student above to generate a signed transcript.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
