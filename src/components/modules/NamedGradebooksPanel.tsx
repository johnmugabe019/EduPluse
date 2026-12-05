import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Download,
  Lock,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  addGradebookWorkColumn,
  createNamedGradebook,
  recordGradebookWorkMark,
  removeGradebookWorkColumn,
  syncClassLeaderboardSnapshot,
} from '../../lib/firestoreService';
import { exportToCsv } from '../../lib/exportUtils';
import { todayIso } from '../../lib/holidays';
import { trackAsyncActivity } from '../../lib/portalActivityBus';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import { ConfirmDialogState } from '../ConfirmModal';
import {
  Assessment,
  Assignment,
  Enrollment,
  Gradebook,
  GradebookWorkCategory,
  GradebookWorkColumn,
  GradeRecord,
  SchoolClass,
  Submission,
  UserProfile,
} from '../../types/academic';

function computeLetterGrade(pct: number): string {
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  return 'E';
}

const WORK_CATEGORY_LABELS: Record<GradebookWorkCategory, string> = {
  ASSIGNMENT: 'Assignment',
  QUIZ: 'Quiz',
  TEST: 'Test',
  EXAM: 'Exam',
  LAB_PRACTICAL: 'Lab Practical',
  PROJECT: 'Project',
};

export const NamedGradebooksPanel: React.FC<{
  user: UserProfile;
  palette: RolePalette;
  notify: (msg: string, kind?: ToastKind) => void;
  askConfirm?: (dialog: ConfirmDialogState) => void;
  classes: SchoolClass[];
  gradebooks: Gradebook[];
  grades: GradeRecord[];
  enrollments: Enrollment[];
  assignments?: Assignment[];
  assessments?: Assessment[];
  submissions?: Submission[];
  allUsers: UserProfile[];
  selectedClassId?: string;
  compactStudentMode?: boolean;
}> = ({
  user,
  palette,
  notify,
  askConfirm,
  classes,
  gradebooks,
  grades,
  enrollments,
  assignments = [],
  assessments = [],
  submissions = [],
  allUsers,
  selectedClassId = '',
  compactStudentMode = false,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';

  // Staff Gradebook Create state
  const [newTitle, setNewTitle] = useState('');
  const [newClassId, setNewClassId] = useState(selectedClassId || classes[0]?.id || '');
  const [newTermLabel, setNewTermLabel] = useState('Term 2 · 2026');
  const [newDesc, setNewDesc] = useState('');
  const [creatingGb, setCreatingGb] = useState(false);

  // Selected Gradebook
  const scopedGradebooks = useMemo(
    () =>
      selectedClassId
        ? gradebooks.filter((gb) => gb.classId === selectedClassId)
        : gradebooks,
    [gradebooks, selectedClassId]
  );

  const [activeGradebookId, setActiveGradebookId] = useState<string>('');
  const activeGradebook = useMemo(
    () =>
      scopedGradebooks.find((gb) => gb.id === activeGradebookId) ||
      scopedGradebooks[0] ||
      null,
    [scopedGradebooks, activeGradebookId]
  );

  useEffect(() => {
    if (!newClassId && (selectedClassId || classes[0]?.id)) {
      setNewClassId(selectedClassId || classes[0]?.id || '');
    }
  }, [selectedClassId, classes, newClassId]);

  useEffect(() => {
    if (scopedGradebooks.length > 0 && !scopedGradebooks.some((g) => g.id === activeGradebookId)) {
      setActiveGradebookId(scopedGradebooks[0].id);
    }
  }, [scopedGradebooks, activeGradebookId]);

  // Add Work Column state
  const [colTitle, setColTitle] = useState('');
  const [colCategory, setColCategory] = useState<GradebookWorkCategory>('TEST');
  const [colMaxScore, setColMaxScore] = useState(100);
  const [colDate, setColDate] = useState(todayIso());
  const [colWeight, setColWeight] = useState('');
  const [addingCol, setAddingCol] = useState(false);

  // Matrix inline mark drafts (`${colId}__${studentId}` -> { score, remarks })
  const [draftCells, setDraftCells] = useState<Record<string, { score: string; remarks: string }>>({});
  const [savingMarks, setSavingMarks] = useState(false);

  const activeClass = useMemo(
    () => (activeGradebook ? classes.find((c) => c.id === activeGradebook.classId) || null : null),
    [activeGradebook, classes]
  );

  const rosterStudents = useMemo(() => {
    if (!activeGradebook || !isStaff) return [];
    const enrolled = enrollments.filter(
      (e) => e.classId === activeGradebook.classId && e.status === 'ACTIVE'
    );
    const byId = new Map<string, { uid: string; name: string; email?: string }>();
    enrolled.forEach((e) => {
      byId.set(e.studentId, { uid: e.studentId, name: e.studentName, email: e.studentEmail });
    });
    grades
      .filter((g) => g.gradebookId === activeGradebook.id || g.classId === activeGradebook.classId)
      .forEach((g) => {
        if (!byId.has(g.studentId)) {
          byId.set(g.studentId, { uid: g.studentId, name: g.studentName });
        }
      });
    if (byId.size === 0) {
      allUsers
        .filter((u) => u.role === 'STUDENT')
        .slice(0, 30)
        .forEach((u) => {
          byId.set(u.uid, { uid: u.uid, name: u.displayName, email: u.email });
        });
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [activeGradebook, isStaff, enrollments, grades, allUsers]);

  const savedMarkMap = useMemo(() => {
    const map = new Map<string, GradeRecord>();
    if (!activeGradebook) return map;
    grades
      .filter((g) => g.gradebookId === activeGradebook.id)
      .forEach((g) => {
        const colKey = g.workColumnId || g.assessmentId;
        map.set(`${colKey}__${g.studentId}`, g);
      });
    return map;
  }, [activeGradebook, grades]);

  const handleCreateGradebook = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCls = classes.find((c) => c.id === (newClassId || selectedClassId));
    if (!targetCls || !newTitle.trim()) {
      notify('Select a class and enter a gradebook name.', 'error');
      return;
    }
    setCreatingGb(true);
    try {
      const id = await trackAsyncActivity('Creating domain-scoped named gradebook...', () =>
        createNamedGradebook(user, {
          title: newTitle.trim(),
          description: newDesc.trim(),
          termLabel: newTermLabel.trim(),
          schoolClass: targetCls,
        })
      );
      setActiveGradebookId(id);
      setNewTitle('');
      setNewDesc('');
      notify(`Created gradebook "${newTitle.trim()}" for ${targetCls.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create gradebook.', 'error');
    } finally {
      setCreatingGb(false);
    }
  };

  const handleAddColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGradebook || !colTitle.trim()) {
      notify('Enter a work name (e.g. Midterm Exam or Quiz 1).', 'error');
      return;
    }
    setAddingCol(true);
    try {
      await addGradebookWorkColumn(user, activeGradebook, {
        title: colTitle.trim(),
        category: colCategory,
        maxScore: Number(colMaxScore) || 100,
        date: colDate,
        weightPct: colWeight ? Number(colWeight) : undefined,
      });
      setColTitle('');
      setColWeight('');
      notify(`Added "${colTitle.trim()}" to ${activeGradebook.title}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to add work column.', 'error');
    } finally {
      setAddingCol(false);
    }
  };

  const handleRemoveColumn = (col: GradebookWorkColumn) => {
    if (!activeGradebook) return;
    const runDelete = async () => {
      try {
        await removeGradebookWorkColumn(user, activeGradebook, col.id);
        notify(`Removed "${col.title}" column.`, 'info');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Failed to remove column.', 'error');
      }
    };
    if (askConfirm) {
      askConfirm({
        title: 'Remove Gradebook Column',
        description: `Remove "${col.title}" from ${activeGradebook.title}? Existing recorded student marks remain stored in grades history.`,
        confirmLabel: 'Remove Column',
        variant: 'danger',
        onConfirm: runDelete,
      });
    } else {
      void runDelete();
    }
  };

  const handleSaveAllModifiedMarks = async () => {
    if (!activeGradebook) return;
    const entriesToSave = Object.entries(draftCells).filter(([, val]) => val.score.trim() !== '');
    if (entriesToSave.length === 0) {
      notify('Enter at least one student mark in the matrix before saving.', 'info');
      return;
    }

    setSavingMarks(true);
    try {
      const updatedGrades: GradeRecord[] = [...grades];
      let savedCount = 0;

      await trackAsyncActivity('Saving student marks & updating class leaderboard...', async () => {
        for (const [cellKey, draft] of entriesToSave) {
          const [colId, studentId] = cellKey.split('__');
          const workCol = (activeGradebook.workColumns || []).find((c) => c.id === colId);
          const student = rosterStudents.find((s) => s.uid === studentId);
          if (!workCol || !student) continue;

          const numericScore = Number(draft.score);
          if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > workCol.maxScore) {
            throw new Error(
              `Invalid score "${draft.score}" for ${student.name} on ${workCol.title} (max ${workCol.maxScore}).`
            );
          }
          const pct = (numericScore / workCol.maxScore) * 100;
          const letter = computeLetterGrade(pct);
          const gradeId = await recordGradebookWorkMark(user, {
            gradebook: activeGradebook,
            workColumn: workCol,
            studentId: student.uid,
            studentName: student.name,
            score: numericScore,
            remarks: draft.remarks,
            letterGrade: letter,
          });

          const existingIdx = updatedGrades.findIndex(
            (g) => g.id === gradeId || (g.gradebookId === activeGradebook.id && g.workColumnId === workCol.id && g.studentId === student.uid)
          );
          const nextRow: GradeRecord = {
            id: gradeId,
            classId: activeGradebook.classId,
            schoolId: activeGradebook.schoolId,
            orgDomain: activeGradebook.orgDomain,
            gradebookId: activeGradebook.id,
            gradebookName: activeGradebook.title,
            workColumnId: workCol.id,
            assessmentId: workCol.id,
            assessmentTitle: workCol.title,
            sourceType: 'GRADEBOOK',
            studentId: student.uid,
            studentName: student.name,
            score: numericScore,
            maxScore: workCol.maxScore,
            letterGrade: letter,
            remarks: draft.remarks.trim(),
            recordedBy: user.uid,
            recordedByName: user.displayName,
            recordedByRole: user.role === 'ADMINISTRATOR' ? 'ADMINISTRATOR' : 'TEACHER',
          };
          if (existingIdx >= 0) {
            updatedGrades[existingIdx] = nextRow;
          } else {
            updatedGrades.push(nextRow);
          }
          savedCount += 1;
        }

        if (activeClass) {
          await syncClassLeaderboardSnapshot(user, {
            schoolClass: activeClass,
            enrollments,
            assignments,
            assessments,
            submissions,
            grades: updatedGrades,
            allUsers,
          }).catch(() => {});
        }
      });

      setDraftCells({});
      notify(
        `Saved ${savedCount} mark${savedCount === 1 ? '' : 's'} into "${activeGradebook.title}" and updated student portals.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save marks.', 'error');
    } finally {
      setSavingMarks(false);
    }
  };

  // =========================================================================
  // STUDENT VIEW — STRICTLY PERSONAL RECORDED MARKS & PERCENTAGES ONLY
  // =========================================================================
  const myPersonalGrades = useMemo(
    () => grades.filter((g) => g.studentId === user.uid),
    [grades, user.uid]
  );

  const myConnectedGradebooks = useMemo(() => {
    const enrolledClassIds = new Set(
      enrollments
        .filter((e) => e.studentId === user.uid && e.status === 'ACTIVE')
        .map((e) => e.classId)
    );
    const matching = scopedGradebooks.filter(
      (gb) =>
        enrolledClassIds.has(gb.classId) ||
        (gb.invitedStudentIds || []).includes(user.uid) ||
        myPersonalGrades.some((g) => g.gradebookId === gb.id) ||
        classes.some((c) => c.id === gb.classId)
    );
    return matching;
  }, [scopedGradebooks, enrollments, user.uid, myPersonalGrades, classes]);

  const myStandaloneGrades = useMemo(
    () => myPersonalGrades.filter((g) => !g.gradebookId),
    [myPersonalGrades]
  );

  if (!isStaff) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  My Connected Gradebooks &amp; Recorded Marks
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Showing only official marks recorded for{' '}
                <strong className="text-slate-800 dark:text-slate-200">{user.displayName}</strong> (
                <span className="font-mono">{user.email}</span>).
              </p>
            </div>
            {myPersonalGrades.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    `my-recorded-marks-${todayIso()}.csv`,
                    ['Gradebook', 'Work Name', 'Score', 'Max Score', 'Percentage (%)', 'Letter', 'Recorded By'],
                    myPersonalGrades.map((g) => {
                      const pct = Math.round((g.score / Math.max(1, g.maxScore)) * 1000) / 10;
                      return [
                        g.gradebookName || 'Class Assessment',
                        g.assessmentTitle || g.assessmentId,
                        g.score,
                        g.maxScore,
                        `${pct}%`,
                        g.letterGrade || computeLetterGrade(pct),
                        g.recordedByName || 'Teacher',
                      ];
                    })
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export My Marks</span>
              </button>
            )}
          </div>
        </div>

        {myConnectedGradebooks.map((gb) => {
          const myGbMarks = myPersonalGrades.filter((g) => g.gradebookId === gb.id);
          const cols = gb.workColumns || [];
          const recordedPcts = cols
            .map((col) => {
              const found = myGbMarks.find((m) => (m.workColumnId || m.assessmentId) === col.id);
              return found ? (found.score / Math.max(1, found.maxScore)) * 100 : null;
            })
            .filter((v): v is number => v !== null);
          const extraGbMarks = myGbMarks.filter(
            (m) => !cols.some((c) => c.id === (m.workColumnId || m.assessmentId))
          );
          extraGbMarks.forEach((m) => recordedPcts.push((m.score / Math.max(1, m.maxScore)) * 100));

          const overallPct =
            recordedPcts.length > 0
              ? Math.round((recordedPcts.reduce((a, b) => a + b, 0) / recordedPcts.length) * 10) / 10
              : null;

          return (
            <div
              key={gb.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>{gb.className}</span>
                    {gb.termLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{gb.termLabel}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>By {gb.createdByName}</span>
                  </div>
                  <h4 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">
                    {gb.title}
                  </h4>
                  {gb.description && (
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{gb.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Overall Average
                    </div>
                    <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {overallPct !== null ? `${overallPct}%` : 'No marks yet'}
                    </div>
                  </div>
                  {overallPct !== null && (
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 font-display text-sm font-bold text-white">
                      {computeLetterGrade(overallPct)}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-3 font-semibold">Work Name</th>
                      <th className="py-2 pr-3 font-semibold">Category</th>
                      <th className="py-2 pr-3 font-semibold">Score</th>
                      <th className="py-2 pr-3 font-semibold">Percentage</th>
                      <th className="py-2 pr-3 font-semibold">Grade</th>
                      <th className="py-2 font-semibold">Teacher Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {cols.map((col) => {
                      const mark = myGbMarks.find((m) => (m.workColumnId || m.assessmentId) === col.id);
                      const pct = mark
                        ? Math.round((mark.score / Math.max(1, mark.maxScore)) * 1000) / 10
                        : null;
                      return (
                        <tr key={col.id}>
                          <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                            {col.title}
                            {col.date && (
                              <div className="font-mono text-[10px] font-normal text-slate-400">
                                {col.date}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                            {WORK_CATEGORY_LABELS[col.category] || col.category}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {mark ? `${mark.score} / ${mark.maxScore}` : `— / ${col.maxScore}`}
                          </td>
                          <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums">
                            {pct !== null ? (
                              <span className="text-blue-700 dark:text-blue-400">{pct}%</span>
                            ) : (
                              <span className="font-sans text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                No recorded mark yet
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-bold text-teal-600 dark:text-teal-400">
                            {mark ? mark.letterGrade || computeLetterGrade(pct || 0) : '—'}
                          </td>
                          <td className="py-2.5 text-slate-500 dark:text-slate-400">
                            {mark?.remarks || (mark ? 'Recorded' : 'Awaiting teacher entry')}
                          </td>
                        </tr>
                      );
                    })}
                    {extraGbMarks.map((mark) => {
                      const pct = Math.round((mark.score / Math.max(1, mark.maxScore)) * 1000) / 10;
                      return (
                        <tr key={mark.id}>
                          <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                            {mark.assessmentTitle || mark.assessmentId}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">Recorded Work</td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums">
                            {mark.score} / {mark.maxScore}
                          </td>
                          <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                            {pct}%
                          </td>
                          <td className="py-2.5 pr-3 font-bold text-teal-600 dark:text-teal-400">
                            {mark.letterGrade || computeLetterGrade(pct)}
                          </td>
                          <td className="py-2.5 text-slate-500 dark:text-slate-400">{mark.remarks || '—'}</td>
                        </tr>
                      );
                    })}
                    {cols.length === 0 && extraGbMarks.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-5 text-center text-slate-400">
                          No recorded work columns in this gradebook yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

        {(!compactStudentMode || myStandaloneGrades.length > 0) && myStandaloneGrades.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Other Recorded Assessments &amp; Assignments ({myStandaloneGrades.length})
            </h4>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Work Name</th>
                    <th className="py-2 pr-3 font-semibold">Score</th>
                    <th className="py-2 pr-3 font-semibold">Percentage</th>
                    <th className="py-2 pr-3 font-semibold">Grade</th>
                    <th className="py-2 font-semibold">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {myStandaloneGrades.map((g) => {
                    const pct = Math.round((g.score / Math.max(1, g.maxScore)) * 1000) / 10;
                    return (
                      <tr key={g.id}>
                        <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                          {g.assessmentTitle || g.assessmentId}
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums">
                          {g.score} / {g.maxScore}
                        </td>
                        <td className="py-2 pr-3 font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                          {pct}%
                        </td>
                        <td className="py-2 pr-3 font-bold text-teal-600 dark:text-teal-400">
                          {g.letterGrade || computeLetterGrade(pct)}
                        </td>
                        <td className="py-2 text-slate-500 dark:text-slate-400">{g.remarks || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {myConnectedGradebooks.length === 0 && myStandaloneGrades.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            No connected gradebooks or recorded marks for your account yet. Once your teacher creates a gradebook or marks your work, your scores and percentages will appear here.
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STAFF VIEW — TEACHER & ADMINISTRATOR NAMED GRADEBOOKS + MARKS MATRIX
  // =========================================================================
  const columns = activeGradebook?.workColumns || [];

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Create Named Gradebook Form */}
        <form
          onSubmit={handleCreateGradebook}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2">
            <BookOpen className={`h-4 w-4 ${palette.primaryText}`} />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Create Named Gradebook
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Name a gradebook and bind it to one of your domain classes. Only Teachers and Administrators can create gradebooks and enter marks.
          </p>
          <input
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Gradebook Name (e.g. Term 2 Physics Marks Ledger)"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="grid gap-2.5 sm:grid-cols-2">
            <select
              value={newClassId || selectedClassId}
              onChange={(e) => setNewClassId(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Select class...</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.gradeLevel})
                </option>
              ))}
            </select>
            <input
              value={newTermLabel}
              onChange={(e) => setNewTermLabel(e.target.value)}
              placeholder="Term (e.g. Term 2 · 2026)"
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Description or grading notes (optional)"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={creatingGb || classes.length === 0}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{creatingGb ? 'Creating...' : 'Create Gradebook'}</span>
          </button>
        </form>

        {/* Named Gradebooks Selector */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Class Gradebooks ({scopedGradebooks.length})
            </h3>
            {activeGradebook && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <Lock className="h-3 w-3 text-emerald-600" />
                @{activeGradebook.orgDomain}
              </span>
            )}
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {scopedGradebooks.map((gb) => {
              const selected = activeGradebook?.id === gb.id;
              return (
                <button
                  key={gb.id}
                  type="button"
                  onClick={() => {
                    setActiveGradebookId(gb.id);
                    setDraftCells({});
                  }}
                  className={`flex flex-col rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-display text-xs font-bold text-slate-900 dark:text-white">
                      {gb.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500">
                      {(gb.workColumns || []).length} cols
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {gb.className} {gb.termLabel ? `· ${gb.termLabel}` : ''}
                  </div>
                </button>
              );
            })}
            {scopedGradebooks.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                No named gradebooks created for this filter yet. Use the form on the left to create your first gradebook.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Active Gradebook Workspace: Add Work Column + Marks Spreadsheet Matrix */}
      {activeGradebook && (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {activeGradebook.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeGradebook.className} · {rosterStudents.length} student{rosterStudents.length === 1 ? '' : 's'} · {columns.length} work column{columns.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    `${activeGradebook.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${todayIso()}.csv`,
                    ['Student', ...columns.map((c) => `${c.title} (/${c.maxScore})`), 'Average %'],
                    rosterStudents.map((st) => {
                      const pcts: number[] = [];
                      const rowCells = columns.map((col) => {
                        const saved = savedMarkMap.get(`${col.id}__${st.uid}`);
                        if (!saved) return '';
                        pcts.push((saved.score / Math.max(1, saved.maxScore)) * 100);
                        return String(saved.score);
                      });
                      const avg =
                        pcts.length > 0
                          ? `${Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10}%`
                          : '—';
                      return [st.name, ...rowCells, avg];
                    })
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Ledger CSV</span>
              </button>
              <button
                type="button"
                onClick={handleSaveAllModifiedMarks}
                disabled={savingMarks || Object.keys(draftCells).length === 0}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingMarks ? 'Saving Marks...' : 'Save Entered Marks'}</span>
              </button>
            </div>
          </div>

          {/* Add Work Column Bar */}
          <form
            onSubmit={handleAddColumn}
            className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 text-xs sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <input
              required
              value={colTitle}
              onChange={(e) => setColTitle(e.target.value)}
              placeholder="New Work Name (e.g. Lab 2, Quiz 3, Term Exam)"
              className="sm:col-span-4 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
            />
            <select
              value={colCategory}
              onChange={(e) => setColCategory(e.target.value as GradebookWorkCategory)}
              className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="ASSIGNMENT">Assignment</option>
              <option value="QUIZ">Quiz</option>
              <option value="TEST">Test</option>
              <option value="EXAM">Exam</option>
              <option value="LAB_PRACTICAL">Lab</option>
              <option value="PROJECT">Project</option>
            </select>
            <input
              type="number"
              min={1}
              max={1000}
              value={colMaxScore}
              onChange={(e) => setColMaxScore(Number(e.target.value))}
              title="Maximum Score"
              placeholder="Max"
              className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="date"
              value={colDate}
              onChange={(e) => setColDate(e.target.value)}
              className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              disabled={addingCol}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Work</span>
            </button>
          </form>

          {/* Spreadsheet Marks Matrix */}
          {columns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
              <ClipboardList className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 font-semibold text-slate-700 dark:text-slate-300">
                Add your first assignment, test, or exam column above
              </p>
              <p className="mt-1">
                Once you add work columns, enter each student&apos;s mark directly in the spreadsheet grid below.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300">
                    <th className="sticky left-0 z-10 bg-white py-2.5 pr-4 font-semibold dark:bg-slate-900">
                      Student
                    </th>
                    {columns.map((col) => (
                      <th key={col.id} className="min-w-[155px] px-2.5 py-2.5 font-semibold">
                        <div className="flex items-start justify-between gap-1.5">
                          <div>
                            <div className="text-slate-900 dark:text-white">{col.title}</div>
                            <div className="font-mono text-[10px] font-normal text-slate-400 tabular-nums">
                              {WORK_CATEGORY_LABELS[col.category] || col.category} · /{col.maxScore}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(col)}
                            title={`Remove ${col.title}`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                    ))}
                    <th className="py-2.5 pl-4 text-right font-semibold">Student Avg</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {rosterStudents.map((st) => {
                    const rowPcts: number[] = [];
                    columns.forEach((col) => {
                      const key = `${col.id}__${st.uid}`;
                      const draft = draftCells[key];
                      const saved = savedMarkMap.get(key);
                      const valStr = draft ? draft.score : saved ? String(saved.score) : '';
                      if (valStr.trim() !== '' && !Number.isNaN(Number(valStr))) {
                        rowPcts.push((Number(valStr) / Math.max(1, col.maxScore)) * 100);
                      }
                    });
                    const avgPct =
                      rowPcts.length > 0
                        ? Math.round((rowPcts.reduce((a, b) => a + b, 0) / rowPcts.length) * 10) / 10
                        : null;

                    return (
                      <tr key={st.uid}>
                        <td className="sticky left-0 z-10 bg-white py-2.5 pr-4 font-semibold text-slate-900 dark:bg-slate-900 dark:text-white">
                          <div>{st.name}</div>
                          {st.email && (
                            <div className="font-mono text-[10px] font-normal text-slate-400">
                              {st.email}
                            </div>
                          )}
                        </td>
                        {columns.map((col) => {
                          const key = `${col.id}__${st.uid}`;
                          const saved = savedMarkMap.get(key);
                          const draft = draftCells[key];
                          const scoreVal = draft ? draft.score : saved ? String(saved.score) : '';
                          const remarkVal = draft ? draft.remarks : saved?.remarks || '';
                          const numScore = scoreVal.trim() !== '' ? Number(scoreVal) : null;
                          const pct =
                            numScore !== null && !Number.isNaN(numScore)
                              ? Math.round((numScore / Math.max(1, col.maxScore)) * 1000) / 10
                              : null;

                          return (
                            <td key={col.id} className="px-2.5 py-2 align-top">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={col.maxScore}
                                  step="0.5"
                                  value={scoreVal}
                                  placeholder={`0-${col.maxScore}`}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setDraftCells((prev) => ({
                                      ...prev,
                                      [key]: { score: v, remarks: remarkVal },
                                    }));
                                  }}
                                  className="w-20 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                                />
                                {pct !== null && (
                                  <span className="font-mono text-[11px] font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                                    {pct}%
                                  </span>
                                )}
                                {saved && !draft && (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                                )}
                              </div>
                              <input
                                value={remarkVal}
                                placeholder="Remark (optional)"
                                onChange={(e) => {
                                  const r = e.target.value;
                                  setDraftCells((prev) => ({
                                    ...prev,
                                    [key]: { score: scoreVal, remarks: r },
                                  }));
                                }}
                                className="mt-1 w-full rounded-md border border-transparent bg-slate-50 px-2 py-0.5 text-[10px] text-slate-600 focus:border-slate-300 dark:bg-slate-950/60 dark:text-slate-300"
                              />
                            </td>
                          );
                        })}
                        <td className="py-2.5 pl-4 text-right font-mono font-bold tabular-nums">
                          {avgPct !== null ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-900 dark:text-white">
                              <span>{avgPct}%</span>
                              <span className="rounded bg-teal-600 px-1.5 py-0.5 text-[10px] text-white">
                                {computeLetterGrade(avgPct)}
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
