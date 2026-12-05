import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  GraduationCap,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { ClassicProportionPieChart } from '../ClassicProportionPieChart';
import { callServerAI, connectWorkspaceScopes } from '../../lib/firebase';
import {
  createRecord,
  deleteRecord,
  logAuditEvent,
  recordOfficialGrade,
  syncClassLeaderboardSnapshot,
  updateRecord,
} from '../../lib/firestoreService';
import { exportToCsv, printReportPdf } from '../../lib/exportUtils';
import { todayIso } from '../../lib/holidays';
import {
  createGoogleFormQuiz,
  createGoogleSpreadsheet,
  getGoogleForm,
  GoogleFormResponseItem,
  GoogleFormSummary,
  GoogleSheetSummary,
  listGoogleFormResponses,
  openGoogleDrivePicker,
  readGoogleSpreadsheetValues,
} from '../../lib/workspace';
import { BrandLogo, resolveSchoolLogo } from '../../lib/branding';
import { ModuleContextProps } from '../../lib/roleTheme';
import { MemphisIllustration } from '../MemphisIllustration';
import { GradersSystemPanel } from './GradersSystemPanel';
import { NamedGradebooksPanel } from './NamedGradebooksPanel';
import {
  Assessment,
  Enrollment,
  Gradebook,
  GradeRecord,
  GraderPromotion,
  QuizQuestion,
  School,
  SchoolClass,
  Submission,
  TranscriptRecord,
  UserProfile,
} from '../../types/academic';

type StudioSubTab = 'builder' | 'gradebooks' | 'grading' | 'graders' | 'governance';

function computeLetterGrade(pct: number): string {
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  return 'E';
}

export const AssessmentStudioView: React.FC<
  ModuleContextProps & {
    schools?: School[];
    classes: SchoolClass[];
    gradebooks?: Gradebook[];
    assessments: Assessment[];
    grades: GradeRecord[];
    submissions: Submission[];
    enrollments?: Enrollment[];
    allUsers: UserProfile[];
    selectedClassId?: string;
    promotions?: GraderPromotion[];
    transcripts?: TranscriptRecord[];
    onOpenReportModal?: () => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  schools = [],
  classes,
  gradebooks = [],
  assessments,
  grades,
  submissions,
  enrollments = [],
  allUsers,
  selectedClassId = '',
  promotions = [],
  transcripts = [],
  onOpenReportModal,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const students = useMemo(() => allUsers.filter((u) => u.role === 'STUDENT'), [allUsers]);

  const [subTab, setSubTab] = useState<StudioSubTab>('builder');
  const [studentShowTranscripts, setStudentShowTranscripts] = useState(false);
  const [classFilter, setClassFilter] = useState<string>(selectedClassId);

  const effectiveClassFilter = selectedClassId || classFilter;

  const filteredAssessments = useMemo(
    () =>
      effectiveClassFilter
        ? assessments.filter((a) => a.classId === effectiveClassFilter)
        : assessments,
    [assessments, effectiveClassFilter]
  );

  const filteredGrades = useMemo(
    () =>
      effectiveClassFilter
        ? grades.filter((g) => g.classId === effectiveClassFilter)
        : grades,
    [grades, effectiveClassFilter]
  );

  const pendingSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.status !== 'GRADED' &&
          (!effectiveClassFilter || s.classId === effectiveClassFilter)
      ),
    [submissions, effectiveClassFilter]
  );

  // Assessment Builder state
  const [builderClassId, setBuilderClassId] = useState(selectedClassId || classes[0]?.id || '');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<Assessment['type']>('QUIZ');
  const [scheduledDate, setScheduledDate] = useState(todayIso());
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [maxScore, setMaxScore] = useState(100);
  const [description, setDescription] = useState('');
  const [rubricSummary, setRubricSummary] = useState('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [publishNow, setPublishNow] = useState(true);
  const [savingAssessment, setSavingAssessment] = useState(false);

  // AI Draft Assistant inside Assessment Studio
  const [aiTopic, setAiTopic] = useState('');
  const [aiCount, setAiCount] = useState(4);
  const [aiBusy, setAiBusy] = useState(false);

  // Direct Grade Recording state
  const [gradeAssessmentId, setGradeAssessmentId] = useState('');
  const [gradeStudentId, setGradeStudentId] = useState('');
  const [gradeScore, setGradeScore] = useState('');
  const [gradeRemarks, setGradeRemarks] = useState('');
  const [aiGradeBusy, setAiGradeBusy] = useState(false);

  // Inline Submission Queue Grader & AI Rubric Grader
  const [activeSubId, setActiveSubId] = useState<string | null>(null);
  const [subScore, setSubScore] = useState('');
  const [subFeedback, setSubFeedback] = useState('');
  const [subAiBusy, setSubAiBusy] = useState(false);
  const [rubricMaxPts, setRubricMaxPts] = useState(100);
  const [rubricCritText, setRubricCritText] = useState(
    'Conceptual Accuracy:40, Evidence & Reasoning:35, Clarity & Structure:25'
  );
  const [rubricBusy, setRubricBusy] = useState(false);
  const [rubricDraft, setRubricDraft] = useState<{
    submissionId: string;
    totalScore: number;
    maxTotal: number;
    criteriaBreakdown: Array<{ name: string; score: number; maxPoints: number; comment: string }>;
    strengths: string[];
    improvements: string[];
    feedbackDraft: string;
  } | null>(null);

  // Interactive Quiz Runner (Students & Staff Preview)
  const [takingQuiz, setTakingQuiz] = useState<Assessment | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [quizResult, setQuizResult] = useState<{ score: number; total: number } | null>(null);

  // Google Forms Quiz Builder & Response Grading
  const [formQuizTitle, setFormQuizTitle] = useState('');
  const [formQText, setFormQText] = useState('');
  const [formQOptions, setFormQOptions] = useState('Option A, Option B, Option C, Option D');
  const [formQAnswer, setFormQAnswer] = useState('Option A');
  const [formIdInput, setFormIdInput] = useState('');
  const [activeForm, setActiveForm] = useState<GoogleFormSummary | null>(null);
  const [formResponses, setFormResponses] = useState<GoogleFormResponseItem[]>([]);
  const [formsBusy, setFormsBusy] = useState(false);
  const [formsError, setFormsError] = useState<string | null>(null);

  // Google Sheets Gradebook Export & Preview state
  const [sheetsBusy, setSheetsBusy] = useState(false);
  const [exportedSheet, setExportedSheet] = useState<GoogleSheetSummary | null>(null);
  const [previewSheet, setPreviewSheet] = useState<{ title: string; values: string[][] } | null>(null);

  // Analytics metrics
  const gradeAveragePct = useMemo(() => {
    if (filteredGrades.length === 0) return 0;
    const sum = filteredGrades.reduce((acc, g) => acc + (g.score / g.maxScore) * 100, 0);
    return Math.round(sum / filteredGrades.length);
  }, [filteredGrades]);

  const gradeDistributionData = useMemo(() => {
    const buckets: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
    filteredGrades.forEach((g) => {
      const letter = g.letterGrade || computeLetterGrade((g.score / g.maxScore) * 100);
      if (letter in buckets) buckets[letter] += 1;
    });
    return Object.entries(buckets).map(([grade, count]) => ({ grade, count }));
  }, [filteredGrades]);

  const addQuestionDraft = () => {
    setQuestions((prev) => [
      ...prev,
      {
        question: '',
        options: ['Option A', 'Option B', 'Option C', 'Option D'],
        correctAnswer: 'Option A',
        explanation: '',
        rubricCriteria: 'Clear conceptual accuracy and supporting steps',
        points: 10,
      },
    ]);
  };

  const updateQuestionField = (idx: number, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const removeQuestion = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleGenerateAIAssessment = async () => {
    if (user.status !== 'ACTIVE' || !isStaff) {
      notify('AI Assessment Designer requires an ACTIVE Teacher or Administrator account.', 'error');
      return;
    }
    const targetCls = classes.find((c) => c.id === (builderClassId || classes[0]?.id));
    const topicText = aiTopic.trim() || title.trim();
    if (!topicText) {
      notify('Enter an assessment title or topic first.', 'error');
      return;
    }
    setAiBusy(true);
    try {
      const res = await callServerAI<{
        draft: {
          title?: string;
          instructions?: string;
          rubricSummary?: string;
          questions?: QuizQuestion[];
        };
      }>('/api/ai/teacher', {
        taskType: 'assessment_rubric',
        topic: topicText,
        gradeLevel: targetCls?.gradeLevel || user.className || 'S2',
        questionCount: aiCount,
        sourceMaterial: description.trim() || `${targetCls?.name || ''} ${type}`,
      });
      const d = res.draft;
      if (d?.title && !title.trim()) setTitle(d.title);
      if (d?.instructions) setDescription(d.instructions);
      if (d?.rubricSummary) setRubricSummary(d.rubricSummary);
      if (Array.isArray(d?.questions) && d.questions.length > 0) {
        setQuestions(d.questions);
        const totalPts = d.questions.reduce((acc, q) => acc + (Number(q.points) || 10), 0);
        if (totalPts > 0) setMaxScore(totalPts);
      }
      notify('Gemini AI drafted questions and rubric criteria. Review before saving.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate assessment draft.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    const cls = classes.find((c) => c.id === (builderClassId || effectiveClassFilter)) || classes[0];
    if (!cls || !title.trim()) {
      notify('Select a class and enter an assessment title.', 'error');
      return;
    }
    setSavingAssessment(true);
    try {
      const cleanedQuestions = questions
        .filter((q) => q.question.trim())
        .map((q) => ({
          question: q.question.trim(),
          options: q.options.filter(Boolean).length >= 2 ? q.options.filter(Boolean) : ['True', 'False'],
          correctAnswer: q.correctAnswer.trim() || q.options[0] || 'True',
          explanation: q.explanation.trim() || 'Reviewed in class.',
          rubricCriteria: q.rubricCriteria?.trim() || '',
          points: Number(q.points) || 10,
        }));

      await createRecord('assessments', {
        classId: cls.id,
        className: cls.name,
        teacherId: user.uid,
        title: title.trim(),
        description: description.trim(),
        rubricSummary: rubricSummary.trim(),
        type,
        scheduledDate,
        durationMinutes: Number(durationMinutes) || 45,
        maxScore: Number(maxScore) || 100,
        questions: cleanedQuestions,
        published: publishNow,
        resultsApproved: false,
      });

      setTitle('');
      setDescription('');
      setRubricSummary('');
      setQuestions([]);
      setAiTopic('');
      notify('Assessment published to School Assessment Platform.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create assessment.', 'error');
    } finally {
      setSavingAssessment(false);
    }
  };

  const handleTogglePublished = async (asmt: Assessment) => {
    try {
      await updateRecord('assessments', asmt.id, { published: !asmt.published });
      notify(asmt.published ? 'Assessment moved to draft.' : 'Assessment published to students.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update publish status.', 'error');
    }
  };

  const handleDeleteAssessment = (asmt: Assessment) => {
    askConfirm({
      title: 'Delete Draft Assessment',
      description: `Permanently delete "${asmt.title}"? Assessments with approved results cannot be deleted.`,
      confirmLabel: 'Delete Assessment',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteRecord('assessments', asmt.id);
          notify('Assessment removed.', 'info');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Could not delete assessment.', 'error');
        }
      },
    });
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

  const handleDraftDirectGradeAI = async () => {
    if (user.status !== 'ACTIVE' || !isStaff) return;
    const asmt = assessments.find((a) => a.id === gradeAssessmentId);
    const st = students.find((s) => s.uid === gradeStudentId);
    if (!asmt || !st) {
      notify('Select an assessment and student first.', 'error');
      return;
    }
    setAiGradeBusy(true);
    try {
      const res = await callServerAI<{ text: string }>('/api/ai/teacher', {
        taskType: 'grading_feedback',
        topic: `${asmt.title} (${asmt.type})`,
        scoreInfo: `${gradeScore || 'Pending'} / ${asmt.maxScore} for ${st.displayName}`,
        analyticsSummary: asmt.rubricSummary || asmt.description || 'Core syllabus mastery',
        sourceMaterial: gradeRemarks || `Student ${st.displayName} completed ${asmt.title}.`,
      });
      setGradeRemarks(res.text.trim().slice(0, 580));
      notify('AI drafted grading remark.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI feedback failed.', 'error');
    } finally {
      setAiGradeBusy(false);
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
    const letter = computeLetterGrade(pct);

    try {
      const gradeId = await recordOfficialGrade(user, {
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
      const targetCls = classes.find((c) => c.id === asmt.classId);
      if (targetCls) {
        const nextGrades: GradeRecord[] = [
          ...grades.filter(
            (g) => !(g.classId === asmt.classId && g.assessmentId === asmt.id && g.studentId === st.uid)
          ),
          {
            id: gradeId,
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
            recordedBy: user.uid,
            recordedByName: user.displayName,
            recordedByRole: user.role === 'ADMINISTRATOR' ? 'ADMINISTRATOR' : 'TEACHER',
          },
        ];
        await syncClassLeaderboardSnapshot(user, {
          schoolClass: targetCls,
          enrollments,
          assignments: [],
          assessments,
          submissions,
          grades: nextGrades,
          allUsers,
        }).catch(() => {});
      }
      setGradeScore('');
      setGradeRemarks('');
      notify(`Recorded ${scoreNum}/${asmt.maxScore} (${letter}) for ${st.displayName}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save grade.', 'error');
    }
  };

  const handleDraftSubmissionFeedbackAI = async (sub: Submission) => {
    if (user.status !== 'ACTIVE' || !isStaff) return;
    setSubAiBusy(true);
    try {
      const res = await callServerAI<{ text: string }>('/api/ai/teacher', {
        taskType: 'grading_feedback',
        topic: `Submission from ${sub.studentName}`,
        scoreInfo: subScore ? `Provisional score: ${subScore}` : 'Scoring in review',
        analyticsSummary: 'Evaluate clarity, accuracy, completeness, and reasoning.',
        sourceMaterial: sub.content,
      });
      setSubFeedback(res.text.trim().slice(0, 1900));
      notify('AI drafted rubric feedback for submission.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI feedback request failed.', 'error');
    } finally {
      setSubAiBusy(false);
    }
  };

  const handleRunAIRubricGrader = async (sub: Submission) => {
    if (user.status !== 'ACTIVE' || !isStaff) return;
    const cap = Math.max(10, Math.min(1000, Number(rubricMaxPts) || 100));
    const parsedCriteria = rubricCritText
      .split(',')
      .map((part) => {
        const [namePart, ptsPart] = part.split(':').map((s) => s.trim());
        if (!namePart) return null;
        return {
          name: namePart,
          maxPoints: Math.max(1, Number(ptsPart) || Math.round(cap / 3)),
        };
      })
      .filter((x): x is { name: string; maxPoints: number } => Boolean(x));

    setRubricBusy(true);
    try {
      const matchedAssessment = assessments.find((a) => a.id === sub.assignmentId);
      const matchedClass = classes.find((c) => c.id === sub.classId);
      const res = await callServerAI<{
        rubricDraft: {
          totalScore: number;
          maxTotal: number;
          criteriaBreakdown: Array<{ name: string; score: number; maxPoints: number; comment: string }>;
          strengths: string[];
          improvements: string[];
          feedbackDraft: string;
        };
      }>('/api/ai/rubric-grade', {
        assignmentTitle:
          matchedAssessment?.title ||
          (matchedClass ? `${matchedClass.name} Submission` : 'Student Submission'),
        assignmentPrompt:
          matchedAssessment?.rubricSummary ||
          matchedAssessment?.description ||
          'Evaluate accuracy, evidence, reasoning, and clarity against criteria.',
        studentName: sub.studentName,
        submissionContent: sub.content,
        maxScore: cap,
        rubricCriteria: parsedCriteria,
      });
      setRubricDraft({ submissionId: sub.id, ...res.rubricDraft });
      setSubScore(String(res.rubricDraft.totalScore));
      setSubFeedback(res.rubricDraft.feedbackDraft);
      notify(
        `AI Rubric Grader scored ${res.rubricDraft.totalScore}/${res.rubricDraft.maxTotal}. Review breakdown before saving.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Rubric Grader failed.', 'error');
    } finally {
      setRubricBusy(false);
    }
  };

  const handleGradeSubmission = async (sub: Submission) => {
    const scoreVal = Number(subScore);
    if (Number.isNaN(scoreVal) || scoreVal < 0 || scoreVal > 1000) {
      notify('Enter a valid numeric score (0–1000).', 'error');
      return;
    }
    try {
      await updateRecord('submissions', sub.id, {
        score: scoreVal,
        feedback: subFeedback.trim(),
        status: 'GRADED',
        gradedBy: user.uid,
      });
      setActiveSubId(null);
      setSubScore('');
      setSubFeedback('');
      notify(`Graded ${sub.studentName}'s submission (${scoreVal} pts).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not update submission grade.', 'error');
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
    notify(`Assessment completed: ${earned}/${total} points.`, 'success');
  };

  // Google Forms Handlers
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
    const options = formQOptions.split(',').map((s) => s.trim()).filter(Boolean);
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
            description: 'EduPulse Assessment Platform Quiz',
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

  const handleExportGradebookToSheets = () => {
    const clsName =
      classes.find((c) => c.id === effectiveClassFilter)?.name || 'All School Classes';
    askConfirm({
      title: 'Export Gradebook to Google Sheets',
      description: `Create a Google Spreadsheet with ${filteredGrades.length} gradebook record(s) for ${clsName}?`,
      confirmLabel: 'Export to Google Sheets',
      onConfirm: async () => {
        setSheetsBusy(true);
        try {
          const rows = filteredGrades.map((g) => {
            const stu = allUsers.find((u) => u.uid === g.studentId);
            const cls = classes.find((c) => c.id === g.classId);
            const pct = g.maxScore > 0 ? Math.round((g.score / g.maxScore) * 100) : 0;
            return [
              stu?.displayName || g.studentName || g.studentId,
              stu?.email || '',
              cls?.name || g.classId || 'Class',
              g.assessmentTitle || 'Assessment',
              g.score,
              g.maxScore,
              `${pct}%`,
              g.letterGrade || computeLetterGrade(pct),
              g.remarks || '',
            ];
          });
          let sheet: GoogleSheetSummary;
          try {
            sheet = await createGoogleSpreadsheet({
              title: `EduPulse Gradebook — ${clsName} (${todayIso()})`,
              sheetTitle: 'Gradebook',
              headers: [
                'Student',
                'Email',
                'Class',
                'Assessment',
                'Score',
                'Max Score',
                'Percentage',
                'Letter Grade',
                'Remarks',
              ],
              rows,
            });
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('sheets');
              sheet = await createGoogleSpreadsheet({
                title: `EduPulse Gradebook — ${clsName} (${todayIso()})`,
                sheetTitle: 'Gradebook',
                headers: [
                  'Student',
                  'Email',
                  'Class',
                  'Assessment',
                  'Score',
                  'Max Score',
                  'Percentage',
                  'Letter Grade',
                  'Remarks',
                ],
                rows,
              });
            } else {
              throw err;
            }
          }
          setExportedSheet(sheet);
          notify(`Exported "${sheet.title}" to Google Sheets.`, 'success');
        } catch (err: unknown) {
          notify(
            err instanceof Error ? err.message : 'Unable to export gradebook to Google Sheets.',
            'error'
          );
        } finally {
          setSheetsBusy(false);
        }
      },
    });
  };

  const handlePickAndPreviewGoogleSheet = async () => {
    setSheetsBusy(true);
    try {
      let picked;
      try {
        picked = await openGoogleDrivePicker('sheets');
      } catch (err) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('sheets');
          picked = await openGoogleDrivePicker('sheets');
        } else {
          throw err;
        }
      }
      if (picked?.id) {
        const data = await readGoogleSpreadsheetValues(picked.id, 'A1:Z30');
        setPreviewSheet(data);
        notify(`Loaded Google Sheet "${data.title}".`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to inspect Google Sheet.', 'error');
    } finally {
      setSheetsBusy(false);
    }
  };

  const handleSyncFormResponseToGradebook = (resp: GoogleFormResponseItem) => {
    if (!isStaff) {
      notify('Only Teachers and Administrators can record grades.', 'error');
      return;
    }
    const score = Number(resp.totalScore ?? 0);
    const maxPts = Math.max(10, score);
    const targetCls = classes.find((c) => c.id === effectiveClassFilter) || classes[0];
    if (!targetCls) {
      notify('Create or select a class before syncing Google Form grades.', 'error');
      return;
    }
    askConfirm({
      title: 'Record Google Form Score in Gradebook',
      description: `Save score ${score}/${maxPts} for "${resp.respondentEmail}" (${activeForm?.title || 'Google Form'}) into Gradebook?`,
      confirmLabel: 'Record Grade',
      onConfirm: async () => {
        try {
          const matchedStudent = students.find(
            (s) => s.email.toLowerCase() === (resp.respondentEmail || '').toLowerCase()
          );
          const pct = (score / maxPts) * 100;
          const letter = computeLetterGrade(pct);
          const safeFormId = (activeForm?.formId || 'google_form').replace(/[^a-zA-Z0-9_-]/g, '_');
          const safeStudentId = (matchedStudent?.uid || resp.responseId || 'respondent').replace(/[^a-zA-Z0-9_-]/g, '_');
          const gradeId = await recordOfficialGrade(user, {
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
          const nextGrades: GradeRecord[] = [
            ...grades.filter(
              (g) => !(g.classId === targetCls.id && g.assessmentId === safeFormId && g.studentId === safeStudentId)
            ),
            {
              id: gradeId,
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
              recordedBy: user.uid,
              recordedByName: user.displayName,
              recordedByRole: user.role === 'ADMINISTRATOR' ? 'ADMINISTRATOR' : 'TEACHER',
            },
          ];
          await syncClassLeaderboardSnapshot(user, {
            schoolClass: targetCls,
            enrollments,
            assignments: [],
            assessments,
            submissions,
            grades: nextGrades,
            allUsers,
          }).catch(() => {});
          notify('Synced Google Form response to Gradebook!', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to sync grade.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Customized School Assessment Platform Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {(() => {
              const activeClassObj = classes.find((c) => c.id === effectiveClassFilter);
              const studioBrand = resolveSchoolLogo({
                schoolId: activeClassObj?.schoolId || user.schoolId,
                schoolName: activeClassObj?.schoolName || user.schoolName,
                schools,
              });
              return (
                <BrandLogo
                  src={studioBrand.src}
                  alt={studioBrand.alt}
                  schoolName={activeClassObj?.schoolName || user.schoolName || 'EduPulse'}
                  className="h-11 w-14 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                />
              );
            })()}
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                EduPulse Assessment Studio
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                EduPulse Inter-School Assessment Platform · Question bank, rubric grading queue, and official transcripts
              </p>
            </div>
            <div className="flex items-center gap-3">
              <MemphisIllustration
                scene="assessment"
                className="hidden h-20 w-32 shrink-0 lg:block"
                imgClassName="h-full w-full object-cover"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!selectedClassId && (
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                aria-label="Filter by class"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  `edupulse-assessment-grades-${todayIso()}.csv`,
                  ['Student', 'Assessment', 'Score', 'Max Score', 'Letter'],
                  filteredGrades.map((g) => [
                    g.studentName,
                    g.assessmentTitle || g.assessmentId,
                    g.score,
                    g.maxScore,
                    g.letterGrade || '',
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => printReportPdf(`EduPulse-Academic-Transcript-${todayIso()}`)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Transcript</span>
            </button>
          </div>
        </div>

        {/* 4-Column Tabular KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-4 sm:grid-cols-4 dark:border-white/10">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active Assessments</div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {filteredAssessments.length}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Published to Students</div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-teal-600 dark:text-teal-400">
              {filteredAssessments.filter((a) => a.published).length}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Grading Queue</div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {pendingSubmissions.length}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Recorded Mean Score</div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {filteredGrades.length > 0 ? `${gradeAveragePct}%` : '—'}
            </div>
          </div>
        </div>

        {/* Workspace Switcher */}
        {isStaff ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-4 dark:border-white/10">
            {(
              [
                { id: 'builder', label: 'Assessment Builder & Bank' },
                { id: 'gradebooks', label: `Named Gradebooks (${gradebooks.length})` },
                { id: 'grading', label: `Grading Queue & Gradebook (${pendingSubmissions.length})` },
                { id: 'graders', label: `Graders, Promotions & Transcripts (${promotions.length + transcripts.length})` },
                { id: 'governance', label: 'Google Forms & Results Release' },
              ] as Array<{ id: StudioSubTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  subTab === tab.id
                    ? `${palette.primaryBg} text-white`
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-4 dark:border-white/10">
            <button
              type="button"
              onClick={() => setStudentShowTranscripts(false)}
              className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                !studentShowTranscripts
                  ? `${palette.primaryBg} text-white`
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              Assessments &amp; Grades
            </button>
            <button
              type="button"
              onClick={() => setStudentShowTranscripts(true)}
              className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                studentShowTranscripts
                  ? `${palette.primaryBg} text-white`
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              My Verified Transcripts &amp; Promotion ({transcripts.length})
            </button>
          </div>
        )}
      </div>

      {/* Interactive Quiz Runner (Available to both Students and Teacher Preview) */}
      {takingQuiz && takingQuiz.questions && takingQuiz.questions.length > 0 && (
        <div className="rounded-2xl border border-teal-300/60 bg-white p-6 dark:border-teal-500/30 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-white/10">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{takingQuiz.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {takingQuiz.className || 'Class'} · {takingQuiz.durationMinutes || 45} mins · {takingQuiz.maxScore} pts
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTakingQuiz(null);
                setQuizResult(null);
                setAnswers({});
              }}
              className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/10"
            >
              Close Quiz
            </button>
          </div>
          {takingQuiz.description && (
            <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{takingQuiz.description}</p>
          )}
          <div className="mt-4 space-y-4">
            {takingQuiz.questions.map((q, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200/80 p-4 text-xs dark:border-white/10">
                <div className="font-semibold text-slate-900 dark:text-white">
                  {idx + 1}. {q.question}{' '}
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">({q.points} pts)</span>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  {(q.options || []).map((opt) => (
                    <label key={opt} className="flex cursor-pointer items-center gap-2">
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
                  <div className="mt-2.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                    Correct Answer: {q.correctAnswer} — {q.explanation}
                  </div>
                )}
              </div>
            ))}
          </div>
          {quizResult ? (
            <div className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
              Score: {quizResult.score} / {quizResult.total} ({Math.round((quizResult.score / quizResult.total) * 100)}%)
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

      {/* Student Connected Named Gradebooks (Own Marks & % Only) */}
      {!isStaff && !studentShowTranscripts && (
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

      {/* TAB: Staff Named Gradebooks Matrix */}
      {isStaff && subTab === 'gradebooks' && (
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
        />
      )}

      {/* TAB 1: Assessment Builder & Bank */}
      {(!isStaff || subTab === 'builder') && (
        <div className="grid gap-6 lg:grid-cols-12">
          {isStaff && (
            <form
              onSubmit={handleCreateAssessment}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Assessment Designer
                </h3>
                <button
                  type="button"
                  onClick={handleGenerateAIAssessment}
                  disabled={aiBusy || user.status !== 'ACTIVE'}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-teal-500/30 bg-teal-500/10 px-3 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-500/20 disabled:opacity-50 dark:text-teal-300"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{aiBusy ? 'Drafting...' : 'AI Draft Questions & Rubric'}</span>
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  value={builderClassId || effectiveClassFilter || classes[0]?.id || ''}
                  onChange={(e) => setBuilderClassId(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.gradeLevel})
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
                  placeholder="Assessment title (e.g. Unit 3 Cellular Respiration Exam)"
                  className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={5}
                    max={480}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    placeholder="Mins"
                    title="Duration in minutes"
                    className="rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={maxScore}
                    onChange={(e) => setMaxScore(Number(e.target.value))}
                    placeholder="Max pts"
                    title="Maximum score"
                    className="rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Student instructions & permitted materials..."
                  className="sm:col-span-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={rubricSummary}
                  onChange={(e) => setRubricSummary(e.target.value)}
                  placeholder="Grading rubric summary (optional)"
                  className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {/* AI Topic Helper Bar */}
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10">
                <input
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="AI topic prompt (optional, defaults to title)..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={2}
                  max={12}
                  value={aiCount}
                  onChange={(e) => setAiCount(Number(e.target.value))}
                  title="Number of AI draft questions"
                  className="w-16 rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {/* Multi-Question List */}
              <div className="space-y-2.5 border-t border-slate-200/70 pt-3 dark:border-white/10">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Question Items ({questions.length})
                  </span>
                  <button
                    type="button"
                    onClick={addQuestionDraft}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-white/15 dark:hover:bg-white/10"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Question</span>
                  </button>
                </div>

                {questions.map((q, idx) => (
                  <div key={idx} className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/10">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-400">Q{idx + 1}</span>
                      <input
                        value={q.question}
                        onChange={(e) => updateQuestionField(idx, { question: e.target.value })}
                        placeholder="Question prompt..."
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={q.points}
                        onChange={(e) => updateQuestionField(idx, { points: Number(e.target.value) })}
                        className="w-16 rounded-lg border border-slate-200 px-2 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => removeQuestion(idx)}
                        aria-label="Remove question"
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={q.options.join(', ')}
                        onChange={(e) =>
                          updateQuestionField(idx, {
                            options: e.target.value.split(',').map((s) => s.trim()),
                          })
                        }
                        placeholder="Options (comma-separated)"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        value={q.correctAnswer}
                        onChange={(e) => updateQuestionField(idx, { correctAnswer: e.target.value })}
                        placeholder="Exact correct option"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <input
                      value={q.rubricCriteria || ''}
                      onChange={(e) => updateQuestionField(idx, { rubricCriteria: e.target.value })}
                      placeholder="Rubric criteria / explanation note..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex cursor-pointer items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={publishNow}
                    onChange={(e) => setPublishNow(e.target.checked)}
                  />
                  <span>Publish immediately to students</span>
                </label>
                <button
                  type="submit"
                  disabled={savingAssessment || classes.length === 0}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <ClipboardCheck className="h-4 w-4" />
                  <span>{savingAssessment ? 'Saving...' : 'Save Assessment'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Assessment Bank List */}
          <div
            className={`rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 ${
              isStaff ? 'lg:col-span-6' : 'lg:col-span-12'
            }`}
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Assessment Bank ({filteredAssessments.length})
            </h3>
            <div className="mt-3 space-y-3">
              {filteredAssessments.map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-200/80 p-4 text-xs dark:border-white/10">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{a.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{a.className || 'Class'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{a.type}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{a.scheduledDate}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{a.maxScore} pts</span>
                        {a.durationMinutes && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{a.durationMinutes} min</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      {a.resultsApproved ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Approved</span>
                        </span>
                      ) : a.published ? (
                        <span className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400">
                          <Unlock className="h-3.5 w-3.5" />
                          <span>Published</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                          <Lock className="h-3.5 w-3.5" />
                          <span>Draft</span>
                        </span>
                      )}
                    </div>
                  </div>
                  {a.rubricSummary && (
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Rubric: {a.rubricSummary}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {a.questions && a.questions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setTakingQuiz(a);
                          setAnswers({});
                          setQuizResult(null);
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-teal-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700"
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        <span>{isStaff ? `Preview Quiz (${a.questions.length})` : `Take Quiz (${a.questions.length} Qs)`}</span>
                      </button>
                    )}
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => {
                          setGradeAssessmentId(a.id);
                          setSubTab('grading');
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-50 dark:border-white/15 dark:hover:bg-white/10"
                      >
                        <Award className="h-3 w-3" />
                        <span>Grade Class</span>
                      </button>
                    )}
                    {isStaff && (user.role === 'ADMINISTRATOR' || a.teacherId === user.uid) && (
                      <button
                        type="button"
                        onClick={() => handleTogglePublished(a)}
                        className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-50 dark:border-white/15 dark:hover:bg-white/10"
                      >
                        {a.published ? 'Unpublish' : 'Publish'}
                      </button>
                    )}
                    {user.role === 'ADMINISTRATOR' && (
                      <button
                        type="button"
                        onClick={() => handleApproveResults(a)}
                        className="whitespace-nowrap shrink-0 rounded-lg border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                      >
                        {a.resultsApproved ? 'Hold Release' : 'Approve Results'}
                      </button>
                    )}
                    {isStaff && !a.resultsApproved && (user.role === 'ADMINISTRATOR' || a.teacherId === user.uid) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAssessment(a)}
                        aria-label="Delete assessment"
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {filteredAssessments.length === 0 && (
                <p className="py-8 text-center text-xs text-slate-400">
                  No assessments scheduled for this filter yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Grading Queue, Rubric Entry & Gradebook */}
      {(!isStaff || subTab === 'grading') && (
        <div className="space-y-6">
          {isStaff && (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Pending Submission Grading Queue */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Pending Submission Queue ({pendingSubmissions.length})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Score student work and draft constructive rubric feedback with Gemini AI
                </p>
                <div className="mt-3 space-y-2.5">
                  {pendingSubmissions.map((sub) => {
                    const isOpen = activeSubId === sub.id;
                    return (
                      <div key={sub.id} className="rounded-xl border border-slate-200/80 p-3.5 text-xs dark:border-white/10">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{sub.studentName}</div>
                            <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {sub.content}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSubId(isOpen ? null : sub.id);
                              setSubScore(typeof sub.score === 'number' ? String(sub.score) : '');
                              setSubFeedback(sub.feedback || '');
                            }}
                            className="whitespace-nowrap shrink-0 rounded-lg bg-teal-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700"
                          >
                            {isOpen ? 'Cancel' : 'Grade'}
                          </button>
                        </div>
                        {isOpen && (
                          <div className="mt-3 space-y-2.5 border-t border-slate-200/70 pt-3 dark:border-white/10">
                            <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/60">
                              <input
                                value={rubricCritText}
                                onChange={(e) => setRubricCritText(e.target.value)}
                                placeholder="Criteria e.g. Accuracy:40, Evidence:35, Clarity:25"
                                className="sm:col-span-7 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                              />
                              <input
                                type="number"
                                min={10}
                                max={1000}
                                value={rubricMaxPts}
                                onChange={(e) => setRubricMaxPts(Number(e.target.value))}
                                placeholder="Max pts"
                                className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => handleRunAIRubricGrader(sub)}
                                disabled={rubricBusy || user.status !== 'ACTIVE'}
                                className="sm:col-span-3 inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>{rubricBusy ? 'Grading...' : 'AI Rubric Grader'}</span>
                              </button>
                            </div>

                            {rubricDraft && rubricDraft.submissionId === sub.id && (
                              <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-[11px] dark:border-teal-900/50 dark:bg-teal-950/20">
                                <div className="flex items-center justify-between font-bold text-teal-900 dark:text-teal-200">
                                  <span>Criterion Breakdown</span>
                                  <span className="font-mono">
                                    Suggested: {rubricDraft.totalScore} / {rubricDraft.maxTotal}
                                  </span>
                                </div>
                                <div className="space-y-1.5">
                                  {rubricDraft.criteriaBreakdown.map((c, idx) => (
                                    <div key={idx} className="rounded-lg bg-white/90 px-2.5 py-1.5 dark:bg-slate-900">
                                      <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                                        <span>{c.name}</span>
                                        <span className="font-mono text-teal-700 dark:text-teal-300">
                                          {c.score}/{c.maxPoints}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">{c.comment}</p>
                                    </div>
                                  ))}
                                </div>
                                {rubricDraft.strengths.length > 0 && (
                                  <div className="text-slate-700 dark:text-slate-300">
                                    <strong>Strengths:</strong> {rubricDraft.strengths.join(' · ')}
                                  </div>
                                )}
                                {rubricDraft.improvements.length > 0 && (
                                  <div className="text-slate-700 dark:text-slate-300">
                                    <strong>Next Steps:</strong> {rubricDraft.improvements.join(' · ')}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap gap-2">
                              <input
                                type="number"
                                min={0}
                                max={1000}
                                value={subScore}
                                onChange={(e) => setSubScore(e.target.value)}
                                placeholder="Score (pts)"
                                className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => handleDraftSubmissionFeedbackAI(sub)}
                                disabled={subAiBusy || user.status !== 'ACTIVE'}
                                className="inline-flex items-center gap-1 rounded-lg border border-teal-500/30 bg-teal-500/10 px-3 py-1.5 text-[11px] font-semibold text-teal-600 hover:bg-teal-500/20 disabled:opacity-50 dark:text-teal-300"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>{subAiBusy ? 'Drafting...' : 'Quick Feedback'}</span>
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              value={subFeedback}
                              onChange={(e) => setSubFeedback(e.target.value)}
                              placeholder="Constructive rubric feedback..."
                              className="w-full rounded-lg border border-slate-200 p-2 dark:border-slate-700 dark:bg-slate-950"
                            />
                            <button
                              type="button"
                              onClick={() => handleGradeSubmission(sub)}
                              className={`rounded-lg px-4 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                            >
                              Save Graded Submission
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {pendingSubmissions.length === 0 && (
                    <p className="py-8 text-center text-xs text-slate-400">
                      All student submissions in this scope are graded.
                    </p>
                  )}
                </div>
              </div>

              {/* Direct Gradebook Entry + Distribution Chart */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <form onSubmit={handleRecordGrade} className="space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Record Assessment Mark
                    </h3>
                    <button
                      type="button"
                      onClick={handleDraftDirectGradeAI}
                      disabled={aiGradeBusy || user.status !== 'ACTIVE'}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-600 hover:bg-teal-500/20 disabled:opacity-50 dark:text-teal-300"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{aiGradeBusy ? 'Drafting...' : 'AI Feedback'}</span>
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select
                      value={gradeAssessmentId}
                      onChange={(e) => setGradeAssessmentId(e.target.value)}
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">Select assessment...</option>
                      {filteredAssessments.map((a) => (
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
                      className="rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      value={gradeRemarks}
                      onChange={(e) => setGradeRemarks(e.target.value)}
                      placeholder="Remarks / rubric notes"
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <button
                    type="submit"
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>Save Grade Record</span>
                  </button>
                </form>

                {filteredGrades.length > 0 && (
                  <div className="border-t border-slate-200/70 pt-3 dark:border-white/10">
                    <ClassicProportionPieChart
                      title="Grade Distribution (%)"
                      slices={gradeDistributionData.map((d) => ({
                        label: `Grade ${d.grade}`,
                        value: d.count,
                        color:
                          d.grade === 'A'
                            ? '#9EBD77'
                            : d.grade === 'B'
                            ? '#8BA4C0'
                            : d.grade === 'C'
                            ? '#D6C67D'
                            : d.grade === 'D'
                            ? '#E0A27A'
                            : '#C18460',
                      }))}
                      combineSmallBelowPct={0}
                      emptyText="No grades recorded yet."
                      height={250}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Full Gradebook Ledger */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Gradebook Ledger ({filteredGrades.length})
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Student</th>
                    <th className="py-2 pr-3 font-semibold">Assessment</th>
                    <th className="py-2 pr-3 font-semibold">Score</th>
                    <th className="py-2 pr-3 font-semibold">Grade</th>
                    <th className="py-2 font-semibold">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {filteredGrades.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">{g.studentName}</td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                        {g.assessmentTitle || g.assessmentId}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">
                        {g.score} / {g.maxScore}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-teal-600 dark:text-teal-400">
                        {g.letterGrade || '—'}
                      </td>
                      <td className="py-2.5 text-slate-500 dark:text-slate-400">{g.remarks || '—'}</td>
                    </tr>
                  ))}
                  {filteredGrades.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        No grade records recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Secured Graders System (Promotions & Tamper-Evident Transcripts) */}
      {((isStaff && subTab === 'graders') || (!isStaff && studentShowTranscripts)) && (
        <GradersSystemPanel
          user={user}
          palette={palette}
          notify={notify}
          askConfirm={askConfirm}
          schools={schools}
          classes={classes}
          grades={grades}
          allUsers={allUsers}
          promotions={promotions}
          transcripts={transcripts}
          onOpenReportModal={onOpenReportModal}
        />
      )}

      {/* TAB 4: Google Forms Quiz Builder & Response Grading */}
      {isStaff && subTab === 'governance' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className={`h-5 w-5 ${palette.primaryText}`} />
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Google Forms Quiz Sync & Response Grading
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Create live Google Forms quizzes, pick existing Forms from Drive, and sync scores to Gradebook.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handlePickGoogleForm}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200"
            >
              <FolderOpen className="h-3.5 w-3.5 text-teal-500" />
              <span>Pick Google Form</span>
            </button>
          </div>

          {formsError && (
            <div className="mt-4 rounded-xl border border-amber-300/60 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-white/15"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${formsBusy ? 'animate-spin' : ''}`} />
                  <span>Load Responses</span>
                </button>
              </div>

              {activeForm && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{activeForm.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {activeForm.itemsCount} items · {activeForm.isQuiz ? 'Quiz Mode Active' : 'Standard Form'}
                    </div>
                  </div>
                  {activeForm.responderUri && (
                    <a
                      href={activeForm.responderUri}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-teal-600 hover:underline dark:text-teal-400"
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
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/10"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{r.respondentEmail}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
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

          {/* Google Sheets Gradebook Export & Sheet Inspector */}
          <div className="mt-6 border-t border-slate-100 pt-5 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Google Sheets Gradebook Sync &amp; Inspector
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Export current class grades to a live Google Sheet or preview an existing spreadsheet directly inside EduPulse.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={sheetsBusy}
                  onClick={() => void handlePickAndPreviewGoogleSheet()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-teal-600" />
                  <span>Inspect Google Sheet</span>
                </button>
                <button
                  type="button"
                  disabled={sheetsBusy}
                  onClick={handleExportGradebookToSheets}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>{sheetsBusy ? 'Syncing Sheet...' : 'Export Gradebook to Google Sheets'}</span>
                </button>
              </div>
            </div>

            {exportedSheet && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                <span>
                  Created Sheet: <strong>{exportedSheet.title}</strong>
                </span>
                <a
                  href={exportedSheet.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold underline"
                >
                  <span>Open Google Sheet</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {previewSheet && (
              <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 dark:bg-slate-800/70 dark:text-slate-100">
                  {previewSheet.title}
                </div>
                <table className="w-full text-left text-[11px]">
                  <tbody>
                    {previewSheet.values.slice(0, 15).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={
                          rIdx === 0
                            ? 'border-b border-slate-200 bg-slate-100/70 font-semibold dark:border-slate-700 dark:bg-slate-800'
                            : 'border-b border-slate-100 dark:border-slate-800'
                        }
                      >
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-1.5 text-slate-700 dark:text-slate-300">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
