import React, { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Award,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  FileText,
  GraduationCap,
  Lock,
  RefreshCw,
  Trophy,
} from 'lucide-react';
import {
  Assessment,
  Assignment,
  ClassLeaderboardEntry,
  Enrollment,
  GradeRecord,
  SchoolClass,
  Submission,
  UserProfile,
} from '../../types/academic';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  computeClassPerformanceRows,
  ComputedLeaderboardRow,
  recordOfficialGrade,
  syncClassLeaderboardSnapshot,
} from '../../lib/firestoreService';
import { RolePalette } from '../../lib/roleTheme';

interface MyLearningLeaderboardPanelProps {
  user: UserProfile;
  palette: RolePalette;
  notify: (message: string, kind?: 'success' | 'error' | 'info') => void;
  classes: SchoolClass[];
  enrollments: Enrollment[];
  assignments: Assignment[];
  assessments: Assessment[];
  submissions: Submission[];
  grades: GradeRecord[];
  leaderboardEntries: ClassLeaderboardEntry[];
  allUsers: UserProfile[];
}

type BarMode = 'composite' | 'comparison';
type LedgerFilter = 'ALL' | 'ASSIGNMENT' | 'QUIZ' | 'EXAM' | 'UNRECORDED';

function computeLetterGrade(pct: number): string {
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  return 'E';
}

export const MyLearningLeaderboardPanel: React.FC<MyLearningLeaderboardPanelProps> = ({
  user,
  palette,
  notify,
  classes,
  enrollments,
  assignments,
  assessments,
  submissions,
  grades,
  leaderboardEntries,
  allUsers,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';

  // Prioritized class sections for the current user
  const visibleClasses = useMemo(() => {
    if (isStaff) return classes;
    const myEnrolledIds = new Set(
      enrollments
        .filter((e) => e.studentId === user.uid && e.status === 'ACTIVE')
        .map((e) => e.classId)
    );
    const enrolledList = classes.filter((c) => myEnrolledIds.has(c.id));
    return enrolledList.length > 0 ? enrolledList : classes;
  }, [classes, enrollments, isStaff, user.uid]);

  const [selectedClassId, setSelectedClassId] = useState<string>(() => visibleClasses[0]?.id || '');
  const [barMode, setBarMode] = useState<BarMode>('composite');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('ALL');
  const [syncingClassId, setSyncingClassId] = useState<string | null>(null);
  const [inspectedStudentId, setInspectedStudentId] = useState<string>(user.uid);

  // Staff-only inline mark recording state
  const [gradingItemKey, setGradingItemKey] = useState<string | null>(null);
  const [gradeTargetStudentId, setGradeTargetStudentId] = useState<string>('');
  const [gradeScoreInput, setGradeScoreInput] = useState<string>('');
  const [gradeRemarksInput, setGradeRemarksInput] = useState<string>('');
  const [savingMark, setSavingMark] = useState(false);

  useEffect(() => {
    if (visibleClasses.length === 0) {
      setSelectedClassId('');
      return;
    }
    if (!selectedClassId || !visibleClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(visibleClasses[0].id);
    }
  }, [visibleClasses, selectedClassId]);

  const activeClass = useMemo(
    () => visibleClasses.find((c) => c.id === selectedClassId) || visibleClasses[0] || null,
    [visibleClasses, selectedClassId]
  );

  // Live computed class standings (full cohort when staff; current student's live computation when student)
  const liveComputedRows = useMemo(() => {
    if (!activeClass) return [];
    if (isStaff) {
      return computeClassPerformanceRows({
        schoolClass: activeClass,
        enrollments,
        assignments,
        assessments,
        submissions,
        grades,
        allUsers,
      });
    }
    const syntheticEnrollment: Enrollment[] = enrollments.some(
      (e) => e.classId === activeClass.id && e.studentId === user.uid && e.status === 'ACTIVE'
    )
      ? enrollments
      : [
          ...enrollments,
          {
            id: `${activeClass.id}_${user.uid}`,
            classId: activeClass.id,
            className: activeClass.name,
            studentId: user.uid,
            studentName: user.displayName,
            status: 'ACTIVE',
            enrolledBy: 'self',
          },
        ];
    return computeClassPerformanceRows({
      schoolClass: activeClass,
      enrollments: syntheticEnrollment,
      assignments,
      assessments,
      submissions,
      grades,
      allUsers: [user],
    });
  }, [activeClass, isStaff, enrollments, assignments, assessments, submissions, grades, allUsers, user]);

  // Merged leaderboard rows: staff sees live computed (or synced fallback); student merges Firestore synced classmates + own live calculation
  const leaderboardRows = useMemo<ComputedLeaderboardRow[]>(() => {
    if (!activeClass) return [];

    if (isStaff && liveComputedRows.length > 0) {
      return liveComputedRows;
    }

    const syncedForClass = leaderboardEntries.filter((entry) => entry.classId === activeClass.id);
    const mergedMap = new Map<string, ComputedLeaderboardRow>();

    syncedForClass.forEach((entry) => {
      mergedMap.set(entry.studentId, {
        classId: entry.classId,
        className: entry.className || activeClass.name,
        schoolId: entry.schoolId || activeClass.schoolId || '',
        studentId: entry.studentId,
        studentName: entry.studentName,
        gradeAveragePct: Number(entry.gradeAveragePct) || 0,
        gradedCount: Number(entry.gradedCount) || 0,
        pendingMarksCount: Number(entry.pendingMarksCount) || 0,
        assignmentCompletionPct: Number(entry.assignmentCompletionPct) || 0,
        completedAssignmentsCount: Number(entry.completedAssignmentsCount) || 0,
        totalAssignmentsCount: Number(entry.totalAssignmentsCount) || 0,
        compositeScore: Number(entry.compositeScore) || 0,
        classRank: Number(entry.classRank) || 1,
      });
    });

    if (!isStaff) {
      const myLiveRow = liveComputedRows.find((r) => r.studentId === user.uid);
      if (myLiveRow) {
        mergedMap.set(user.uid, myLiveRow);
      }
    }

    const list = Array.from(mergedMap.values()).sort((a, b) => {
      if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore;
      if (b.gradeAveragePct !== a.gradeAveragePct) return b.gradeAveragePct - a.gradeAveragePct;
      if (b.assignmentCompletionPct !== a.assignmentCompletionPct) {
        return b.assignmentCompletionPct - a.assignmentCompletionPct;
      }
      return a.studentName.localeCompare(b.studentName);
    });

    list.forEach((row, idx) => {
      if (
        idx > 0 &&
        list[idx - 1].compositeScore === row.compositeScore &&
        list[idx - 1].gradeAveragePct === row.gradeAveragePct &&
        list[idx - 1].assignmentCompletionPct === row.assignmentCompletionPct
      ) {
        row.classRank = list[idx - 1].classRank;
      } else {
        row.classRank = idx + 1;
      }
    });

    return list;
  }, [activeClass, isStaff, liveComputedRows, leaderboardEntries, user.uid]);

  useEffect(() => {
    if (!isStaff) {
      setInspectedStudentId(user.uid);
      return;
    }
    if (leaderboardRows.length > 0 && !leaderboardRows.some((r) => r.studentId === inspectedStudentId)) {
      setInspectedStudentId(leaderboardRows[0].studentId);
    }
  }, [isStaff, leaderboardRows, inspectedStudentId, user.uid]);

  const targetStudentId = isStaff ? inspectedStudentId || leaderboardRows[0]?.studentId || '' : user.uid;
  const targetStudentRow =
    leaderboardRows.find((r) => r.studentId === targetStudentId) ||
    liveComputedRows.find((r) => r.studentId === targetStudentId) ||
    null;

  // Build explicit Assignment / Test / Exam marks status list for targetStudentId
  interface LedgerWorkItem {
    key: string;
    sourceType: 'ASSIGNMENT' | 'ASSESSMENT';
    categoryLabel: 'Assignment' | 'Test / Quiz' | 'Exam' | 'Lab Practical';
    itemId: string;
    title: string;
    dateLabel: string;
    maxScore: number;
    score: number | null;
    pct: number | null;
    letterGrade: string | null;
    recordedByText: string | null;
    remarks: string | null;
    statusKind: 'RECORDED' | 'SUBMITTED_UNGRADED' | 'NO_MARK';
    submission?: Submission;
  }

  const workItemsLedger = useMemo<LedgerWorkItem[]>(() => {
    if (!activeClass || !targetStudentId) return [];
    const items: LedgerWorkItem[] = [];

    const classAsgs = assignments.filter((a) => a.classId === activeClass.id && a.published !== false);
    const classAsmts = assessments.filter((a) => a.classId === activeClass.id && a.published !== false);

    classAsgs.forEach((asg) => {
      const matchedGrade = grades.find(
        (g) =>
          g.classId === activeClass.id &&
          g.studentId === targetStudentId &&
          g.assessmentId === asg.id
      );
      const matchedSub = submissions.find(
        (s) =>
          s.classId === activeClass.id &&
          s.assignmentId === asg.id &&
          s.studentId === targetStudentId
      );

      let score: number | null = null;
      let maxScore = Math.max(1, Number(asg.maxScore) || 100);
      let letterGrade: string | null = null;
      let recordedByText: string | null = null;
      let remarks: string | null = null;
      let statusKind: LedgerWorkItem['statusKind'] = 'NO_MARK';

      if (matchedGrade) {
        score = Number(matchedGrade.score);
        maxScore = Math.max(1, Number(matchedGrade.maxScore) || maxScore);
        const pctVal = Math.round((score / maxScore) * 1000) / 10;
        letterGrade = matchedGrade.letterGrade || computeLetterGrade(pctVal);
        recordedByText = matchedGrade.recordedByName
          ? `${matchedGrade.recordedByName} (${matchedGrade.recordedByRole === 'ADMINISTRATOR' ? 'Admin' : 'Teacher'})`
          : 'Teacher / Admin';
        remarks = matchedGrade.remarks || null;
        statusKind = 'RECORDED';
      } else if (matchedSub && matchedSub.status === 'GRADED' && typeof matchedSub.score === 'number') {
        score = Number(matchedSub.score);
        const pctVal = Math.round((score / maxScore) * 1000) / 10;
        letterGrade = computeLetterGrade(pctVal);
        recordedByText = 'Teacher / Admin';
        remarks = matchedSub.feedback || null;
        statusKind = 'RECORDED';
      } else if (matchedSub) {
        statusKind = 'SUBMITTED_UNGRADED';
      }

      items.push({
        key: `asg_${asg.id}`,
        sourceType: 'ASSIGNMENT',
        categoryLabel: 'Assignment',
        itemId: asg.id,
        title: asg.title,
        dateLabel: asg.dueDate || 'Scheduled',
        maxScore,
        score,
        pct: score !== null ? Math.round((score / maxScore) * 1000) / 10 : null,
        letterGrade,
        recordedByText,
        remarks,
        statusKind,
        submission: matchedSub,
      });
    });

    classAsmts.forEach((asmt) => {
      const matchedGrade = grades.find(
        (g) =>
          g.classId === activeClass.id &&
          g.studentId === targetStudentId &&
          g.assessmentId === asmt.id
      );

      const categoryLabel: LedgerWorkItem['categoryLabel'] =
        asmt.type === 'EXAM' ? 'Exam' : asmt.type === 'LAB_PRACTICAL' ? 'Lab Practical' : 'Test / Quiz';

      let score: number | null = null;
      let maxScore = Math.max(1, Number(asmt.maxScore) || 100);
      let letterGrade: string | null = null;
      let recordedByText: string | null = null;
      let remarks: string | null = null;
      let statusKind: LedgerWorkItem['statusKind'] = 'NO_MARK';

      if (matchedGrade) {
        score = Number(matchedGrade.score);
        maxScore = Math.max(1, Number(matchedGrade.maxScore) || maxScore);
        const pctVal = Math.round((score / maxScore) * 1000) / 10;
        letterGrade = matchedGrade.letterGrade || computeLetterGrade(pctVal);
        recordedByText = matchedGrade.recordedByName
          ? `${matchedGrade.recordedByName} (${matchedGrade.recordedByRole === 'ADMINISTRATOR' ? 'Admin' : 'Teacher'})`
          : 'Teacher / Admin';
        remarks = matchedGrade.remarks || null;
        statusKind = 'RECORDED';
      }

      items.push({
        key: `asmt_${asmt.id}`,
        sourceType: 'ASSESSMENT',
        categoryLabel,
        itemId: asmt.id,
        title: asmt.title,
        dateLabel: asmt.scheduledDate || 'Scheduled',
        maxScore,
        score,
        pct: score !== null ? Math.round((score / maxScore) * 1000) / 10 : null,
        letterGrade,
        recordedByText,
        remarks,
        statusKind,
      });
    });

    // Include any synced Google Form grades for this class + student that aren't already listed
    const knownAssessmentIds = new Set(classAsmts.map((a) => a.id));
    const knownAssignmentIds = new Set(classAsgs.map((a) => a.id));
    grades
      .filter(
        (g) =>
          g.classId === activeClass.id &&
          g.studentId === targetStudentId &&
          !knownAssessmentIds.has(g.assessmentId) &&
          !knownAssignmentIds.has(g.assessmentId)
      )
      .forEach((g) => {
        const max = Math.max(1, Number(g.maxScore) || 100);
        const pctVal = Math.round((Number(g.score) / max) * 1000) / 10;
        items.push({
          key: `grade_${g.id}`,
          sourceType: 'ASSESSMENT',
          categoryLabel: 'Test / Quiz',
          itemId: g.assessmentId,
          title: g.assessmentTitle || 'Graded Quiz',
          dateLabel: 'Synced Mark',
          maxScore: max,
          score: Number(g.score),
          pct: pctVal,
          letterGrade: g.letterGrade || computeLetterGrade(pctVal),
          recordedByText: g.recordedByName
            ? `${g.recordedByName} (${g.recordedByRole === 'ADMINISTRATOR' ? 'Admin' : 'Teacher'})`
            : 'Teacher / Admin',
          remarks: g.remarks || null,
          statusKind: 'RECORDED',
        });
      });

    return items;
  }, [activeClass, targetStudentId, assignments, assessments, grades, submissions]);

  const filteredLedgerItems = useMemo(() => {
    return workItemsLedger.filter((item) => {
      if (ledgerFilter === 'ASSIGNMENT') return item.categoryLabel === 'Assignment';
      if (ledgerFilter === 'QUIZ') return item.categoryLabel === 'Test / Quiz' || item.categoryLabel === 'Lab Practical';
      if (ledgerFilter === 'EXAM') return item.categoryLabel === 'Exam';
      if (ledgerFilter === 'UNRECORDED') return item.statusKind !== 'RECORDED';
      return true;
    });
  }, [workItemsLedger, ledgerFilter]);

  const handleSyncClassStandings = async () => {
    if (!isStaff || !activeClass) return;
    setSyncingClassId(activeClass.id);
    try {
      const saved = await syncClassLeaderboardSnapshot(user, {
        schoolClass: activeClass,
        enrollments,
        assignments,
        assessments,
        submissions,
        grades,
        allUsers,
      });
      notify(
        saved.length > 0
          ? `Published ${saved.length} student rank standings for ${activeClass.name}.`
          : `No active students to rank in ${activeClass.name} yet.`,
        saved.length > 0 ? 'success' : 'info'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to publish class standings.', 'error');
    } finally {
      setSyncingClassId(null);
    }
  };

  const handleStaffSaveInlineMark = async (item: LedgerWorkItem) => {
    if (!isStaff || !activeClass || !targetStudentId) return;
    const targetName =
      leaderboardRows.find((r) => r.studentId === targetStudentId)?.studentName ||
      allUsers.find((u) => u.uid === targetStudentId)?.displayName ||
      'Student';
    const numericScore = Number(gradeScoreInput);
    if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > item.maxScore) {
      notify(`Enter a valid mark between 0 and ${item.maxScore}.`, 'error');
      return;
    }

    setSavingMark(true);
    try {
      const pct = (numericScore / item.maxScore) * 100;
      const letter = computeLetterGrade(pct);

      await recordOfficialGrade(user, {
        classId: activeClass.id,
        schoolId: activeClass.schoolId || user.schoolId,
        assessmentId: item.itemId,
        assessmentTitle: item.title,
        sourceType: item.sourceType,
        studentId: targetStudentId,
        studentName: targetName,
        score: numericScore,
        maxScore: item.maxScore,
        letterGrade: letter,
        remarks: gradeRemarksInput.trim(),
      });

      if (item.sourceType === 'ASSIGNMENT' && item.submission) {
        try {
          await updateDoc(doc(db, 'submissions', item.submission.id), {
            score: numericScore,
            feedback: gradeRemarksInput.trim(),
            status: 'GRADED',
            gradedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        } catch (subErr) {
          handleFirestoreError(subErr, OperationType.UPDATE, `submissions/${item.submission.id}`);
        }
      }

      // Build an optimistic updated grades array so standings sync cleanly right away
      const syntheticGrade: GradeRecord = {
        id: `${activeClass.id}_${item.itemId}_${targetStudentId}`,
        classId: activeClass.id,
        schoolId: activeClass.schoolId,
        assessmentId: item.itemId,
        assessmentTitle: item.title,
        sourceType: item.sourceType,
        studentId: targetStudentId,
        studentName: targetName,
        score: numericScore,
        maxScore: item.maxScore,
        letterGrade: letter,
        remarks: gradeRemarksInput.trim(),
        recordedBy: user.uid,
        recordedByName: user.displayName,
        recordedByRole: user.role === 'ADMINISTRATOR' ? 'ADMINISTRATOR' : 'TEACHER',
      };
      const nextGrades = [
        ...grades.filter(
          (g) =>
            !(
              g.classId === activeClass.id &&
              g.assessmentId === item.itemId &&
              g.studentId === targetStudentId
            )
        ),
        syntheticGrade,
      ];

      await syncClassLeaderboardSnapshot(user, {
        schoolClass: activeClass,
        enrollments,
        assignments,
        assessments,
        submissions,
        grades: nextGrades,
        allUsers,
      }).catch(() => {});

      setGradingItemKey(null);
      setGradeScoreInput('');
      setGradeRemarksInput('');
      notify(`Recorded ${numericScore}/${item.maxScore} (${letter}) for ${targetName} & updated class rank.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save grade record.', 'error');
    } finally {
      setSavingMark(false);
    }
  };

  if (visibleClasses.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        No class sections available yet. Enroll in a class or create one below to unlock class performance rankings and grade tracking.
      </div>
    );
  }

  const topThree = leaderboardRows.slice(0, 3);
  const unrecordedCount = workItemsLedger.filter((i) => i.statusKind !== 'RECORDED').length;

  return (
    <div className="space-y-6">
      {/* Class Section Switcher + Authority Notice */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Class Performance Leaderboard &amp; Marks Status
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ranked by combined Grade Average (70%) + Assignment Completion (30%). Official marks are entered exclusively by Teachers &amp; Administrators.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isStaff ? (
              <button
                type="button"
                onClick={() => void handleSyncClassStandings()}
                disabled={!activeClass || syncingClassId === activeClass.id}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingClassId === activeClass?.id ? 'animate-spin' : ''}`} />
                <span>{syncingClassId === activeClass?.id ? 'Syncing Ranks...' : 'Publish Class Standings'}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <Lock className="h-3 w-3 text-slate-400" />
                <span>Grades managed by Teachers &amp; Admins</span>
              </span>
            )}
          </div>
        </div>

        {/* Class Section Selector Tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
          {visibleClasses.map((cls) => {
            const isSelected = activeClass?.id === cls.id;
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => setSelectedClassId(cls.id)}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  isSelected
                    ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>{cls.name}</span>
                <span className={`text-[10px] ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                  {cls.gradeLevel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Standing KPI Strip for Active Class */}
      {activeClass && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {isStaff ? 'Selected Scholar Rank' : 'Your Class Rank'}
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              <span>{targetStudentRow ? `#${targetStudentRow.classRank}` : '—'}</span>
              <span className="text-xs font-medium text-slate-400">
                of {leaderboardRows.length || 1}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Performance Score
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono text-2xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
              <span>{targetStudentRow ? `${targetStudentRow.compositeScore.toFixed(1)}%` : '0.0%'}</span>
              <span className="text-xs font-medium text-slate-400">Weighted</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Recorded Grade Avg
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              <span>
                {targetStudentRow && targetStudentRow.gradedCount > 0
                  ? `${targetStudentRow.gradeAveragePct.toFixed(1)}%`
                  : 'No marks'}
              </span>
              <span className="text-xs font-medium text-slate-400">
                {targetStudentRow?.gradedCount || 0} graded
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Assignments &amp; Pending Marks
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              <span>
                {targetStudentRow ? `${targetStudentRow.assignmentCompletionPct.toFixed(0)}%` : '0%'}
              </span>
              <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                {unrecordedCount} unrecorded
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Main Leaderboard + Bar Graphs Grid */}
      {activeClass && (
        <div className="grid gap-6 xl:grid-cols-12">
          {/* Left: Ranked Bar-Graph Leaderboard */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <div>
                <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {activeClass.name} — Performance Rankings
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {leaderboardRows.length} ranked students · {barMode === 'composite' ? 'Indigo = Grade Weight · Emerald = Completion Weight' : 'Comparing Recorded Grade Avg vs. Assignment Completion'}
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setBarMode('composite')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 transition ${
                    barMode === 'composite'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  Composite Bars
                </button>
                <button
                  type="button"
                  onClick={() => setBarMode('comparison')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 transition ${
                    barMode === 'comparison'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  Grade vs. Work
                </button>
              </div>
            </div>

            {/* Top 3 Scholar Spotlight */}
            {topThree.length > 0 && (
              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                {topThree.map((leader) => {
                  const isSelf = leader.studentId === user.uid;
                  return (
                    <div
                      key={leader.studentId}
                      className={`rounded-xl border p-3 transition ${
                        leader.classRank === 1
                          ? 'border-amber-300/80 bg-amber-50/50 dark:border-amber-700/50 dark:bg-amber-950/20'
                          : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-slate-900 dark:text-white">
                          <Trophy
                            className={`h-3.5 w-3.5 ${
                              leader.classRank === 1
                                ? 'text-amber-500'
                                : leader.classRank === 2
                                ? 'text-slate-400'
                                : 'text-amber-700'
                            }`}
                          />
                          <span>#{leader.classRank}</span>
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {leader.compositeScore.toFixed(1)}%
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-xs font-bold text-slate-900 dark:text-white">
                        {leader.studentName}
                        {isSelf && (
                          <span className="ml-1.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                            (You)
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Grades {leader.gradedCount > 0 ? `${leader.gradeAveragePct.toFixed(0)}%` : '—'} · Work {leader.assignmentCompletionPct.toFixed(0)}%
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Bar Graph Rows */}
            <div className="mt-4 space-y-2.5">
              {leaderboardRows.map((row) => {
                const isSelf = row.studentId === user.uid;
                const isSelectedRow = isStaff && row.studentId === targetStudentId;
                const hasGrades = row.gradedCount > 0;
                const hasAsgs = row.totalAssignmentsCount > 0;
                const gradeContribution =
                  hasGrades && hasAsgs
                    ? row.gradeAveragePct * 0.7
                    : hasGrades
                    ? row.gradeAveragePct
                    : 0;
                const completionContribution =
                  hasGrades && hasAsgs
                    ? row.assignmentCompletionPct * 0.3
                    : !hasGrades && hasAsgs
                    ? row.assignmentCompletionPct
                    : 0;

                return (
                  <div
                    key={row.studentId}
                    onClick={() => {
                      if (isStaff) setInspectedStudentId(row.studentId);
                    }}
                    className={`rounded-xl border p-3 transition ${
                      isStaff ? 'cursor-pointer' : ''
                    } ${
                      isSelf || isSelectedRow
                        ? 'border-indigo-400 bg-indigo-50/40 dark:border-indigo-700 dark:bg-indigo-950/30'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[11px] font-bold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          #{row.classRank}
                        </span>
                        <span className="truncate font-semibold text-slate-900 dark:text-white">
                          {row.studentName}
                          {isSelf && (
                            <span className="ml-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                              · You
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400">
                          Grade: <strong className="text-slate-800 dark:text-slate-200">{hasGrades ? `${row.gradeAveragePct.toFixed(1)}%` : 'No marks'}</strong>
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          Work: <strong className="text-slate-800 dark:text-slate-200">{row.completedAssignmentsCount}/{row.totalAssignmentsCount}</strong>
                        </span>
                        <span className="font-bold text-indigo-600 dark:text-indigo-400">
                          {row.compositeScore.toFixed(1)}%
                        </span>
                      </div>
                    </div>

                    {barMode === 'composite' ? (
                      <div className="mt-2 h-3 w-full overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800 flex">
                        {gradeContribution > 0 && (
                          <div
                            style={{ width: `${Math.min(100, gradeContribution)}%` }}
                            title={`Grade contribution: ${gradeContribution.toFixed(1)} pts`}
                            className="h-full bg-indigo-600 transition-all duration-300 dark:bg-indigo-500"
                          />
                        )}
                        {completionContribution > 0 && (
                          <div
                            style={{ width: `${Math.min(100 - gradeContribution, completionContribution)}%` }}
                            title={`Assignment completion contribution: ${completionContribution.toFixed(1)} pts`}
                            className="h-full bg-emerald-500 transition-all duration-300"
                          />
                        )}
                      </div>
                    ) : (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="w-16 shrink-0 font-mono text-slate-500">Grades</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800">
                            <div
                              style={{ width: `${Math.min(100, row.gradeAveragePct)}%` }}
                              className="h-full rounded-md bg-indigo-600 transition-all duration-300 dark:bg-indigo-500"
                            />
                          </div>
                          <span className="w-11 shrink-0 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {hasGrades ? `${row.gradeAveragePct.toFixed(0)}%` : '—'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="w-16 shrink-0 font-mono text-slate-500">Submitted</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800">
                            <div
                              style={{ width: `${Math.min(100, row.assignmentCompletionPct)}%` }}
                              className="h-full rounded-md bg-emerald-500 transition-all duration-300"
                            />
                          </div>
                          <span className="w-11 shrink-0 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {row.assignmentCompletionPct.toFixed(0)}%
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {leaderboardRows.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  No students enrolled in {activeClass.name} yet. Enroll students below and record marks to populate class rankings.
                </div>
              )}

              {!isStaff && leaderboardRows.length <= 1 && (
                <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Classmate standings appear automatically once your Teacher or Administrator publishes rankings for {activeClass.name}. Your live personal metrics are always shown above.
                </p>
              )}
            </div>
          </div>

          {/* Right: Detailed Marks Status Ledger (Assignments, Tests/Quizzes & Exams) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <div>
                <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Assignments, Tests &amp; Exams Status
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {targetStudentRow
                    ? `Showing marks ledger for ${targetStudentRow.studentName}`
                    : 'Track recorded marks vs. pending grading'}
                </p>
              </div>
              {isStaff && leaderboardRows.length > 0 && (
                <select
                  value={targetStudentId}
                  onChange={(e) => {
                    setInspectedStudentId(e.target.value);
                    setGradingItemKey(null);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {leaderboardRows.map((r) => (
                    <option key={r.studentId} value={r.studentId}>
                      #{r.classRank} {r.studentName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Category Filters */}
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
              {(
                [
                  { id: 'ALL', label: `All (${workItemsLedger.length})` },
                  { id: 'ASSIGNMENT', label: 'Assignments' },
                  { id: 'QUIZ', label: 'Tests & Quizzes' },
                  { id: 'EXAM', label: 'Exams' },
                  { id: 'UNRECORDED', label: `No Mark (${unrecordedCount})` },
                ] as Array<{ id: LedgerFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLedgerFilter(tab.id)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                    ledgerFilter === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {filteredLedgerItems.map((item) => {
                const isEditingThis = isStaff && gradingItemKey === item.key;
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {item.categoryLabel === 'Exam' ? (
                            <GraduationCap className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                          ) : item.categoryLabel === 'Assignment' ? (
                            <FileText className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <ClipboardCheck className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                          )}
                          <span>{item.categoryLabel}</span>
                          <span>·</span>
                          <span className="font-mono">{item.dateLabel}</span>
                        </div>
                        <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                          {item.title}
                        </div>
                      </div>

                      {item.statusKind === 'RECORDED' && item.score !== null ? (
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {item.score}/{item.maxScore}
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            {item.pct?.toFixed(1)}% · Grade {item.letterGrade}
                          </div>
                        </div>
                      ) : (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[10px] font-semibold ${
                            item.statusKind === 'SUBMITTED_UNGRADED'
                              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          <Clock3 className="h-3 w-3" />
                          <span>
                            {item.statusKind === 'SUBMITTED_UNGRADED'
                              ? 'Submitted · No recorded mark yet'
                              : 'No recorded mark yet'}
                          </span>
                        </span>
                      )}
                    </div>

                    {item.statusKind === 'RECORDED' ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Recorded by {item.recordedByText}</span>
                        </span>
                        {item.remarks && <span className="truncate italic">"{item.remarks}"</span>}
                      </div>
                    ) : (
                      !isStaff && (
                        <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.statusKind === 'SUBMITTED_UNGRADED'
                            ? 'Work submitted—waiting for Teacher or Administrator to enter mark.'
                            : 'No mark entered by Teacher or Administrator yet.'}
                        </div>
                      )
                    )}

                    {/* Strictly Staff-Only Grade Entry Action */}
                    {isStaff && targetStudentId && (
                      <div className="mt-2.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                        {!isEditingThis ? (
                          <button
                            type="button"
                            onClick={() => {
                              setGradingItemKey(item.key);
                              setGradeTargetStudentId(targetStudentId);
                              setGradeScoreInput(item.score !== null ? String(item.score) : '');
                              setGradeRemarksInput(item.remarks || '');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            <Award className="h-3 w-3" />
                            <span>{item.score !== null ? 'Update Official Mark' : 'Record Official Mark'}</span>
                          </button>
                        ) : (
                          <div className="space-y-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={item.maxScore}
                                step="0.5"
                                value={gradeScoreInput}
                                onChange={(e) => setGradeScoreInput(e.target.value)}
                                placeholder={`0 - ${item.maxScore}`}
                                className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                              />
                              <input
                                value={gradeRemarksInput}
                                onChange={(e) => setGradeRemarksInput(e.target.value)}
                                placeholder="Remarks (optional)"
                                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingMark || gradeTargetStudentId !== targetStudentId}
                                onClick={() => void handleStaffSaveInlineMark(item)}
                                className={`rounded-lg px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                              >
                                {savingMark ? 'Saving...' : 'Save Mark'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setGradingItemKey(null)}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredLedgerItems.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  {ledgerFilter === 'UNRECORDED'
                    ? 'Every published assignment, test, and exam has a recorded mark.'
                    : `No assignments, tests, or exams published for ${activeClass.name} yet.`}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
