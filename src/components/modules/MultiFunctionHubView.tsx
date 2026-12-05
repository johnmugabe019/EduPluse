import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Layers,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  callServerAI,
  connectWorkspaceScopes,
  getConnectedWorkspaceGroups,
  getWorkspaceAccessToken,
} from '../../lib/firebase';
import {
  createRecord,
  logAuditEvent,
  logWorkflowRun,
  toggleSecureAttendanceSessionStatus,
  updateRecord,
} from '../../lib/firestoreService';
import { todayIso } from '../../lib/holidays';
import { evaluateAccessPolicy } from '../../lib/policyEngine';
import { ModuleContextProps } from '../../lib/roleTheme';
import { MemphisIllustration } from '../MemphisIllustration';
import {
  GOOGLE_ADMIN_APP_ACCESS_URL,
  GOOGLE_WORKSPACE_SCOPE_CATALOG,
  createGoogleFormQuiz,
  createGoogleTask,
  exportToGoogleDoc,
  pushEventToGoogleCalendar,
  sendGmailMessage,
} from '../../lib/workspace';
import {
  AccountStatus,
  Assessment,
  Assignment,
  AttendanceRecord,
  AttendanceSession,
  DriveFolder,
  EffectivePermissions,
  Enrollment,
  PortalTab,
  School,
  SchoolClass,
  SchoolPolicyMode,
  StudyPlan,
  Submission,
  UserRole,
  WorkflowRun,
  WorkflowRunStep,
} from '../../types/academic';

type HubSubTab = 'workflows' | 'policy' | 'workspace' | 'runs';

export const MultiFunctionHubView: React.FC<
  ModuleContextProps & {
    permissions: EffectivePermissions;
    schools: School[];
    classes: SchoolClass[];
    enrollments: Enrollment[];
    assignments: Assignment[];
    submissions: Submission[];
    assessments: Assessment[];
    attendanceSessions: AttendanceSession[];
    attendanceRecords: AttendanceRecord[];
    driveFolders: DriveFolder[];
    studyPlans: StudyPlan[];
    workflowRuns: WorkflowRun[];
    onNavigateTab: (tab: PortalTab) => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  permissions,
  schools,
  classes,
  enrollments,
  assignments,
  submissions,
  attendanceSessions,
  attendanceRecords,
  driveFolders,
  workflowRuns,
  onNavigateTab,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const [subTab, setSubTab] = useState<HubSubTab>('workflows');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [liveSteps, setLiveSteps] = useState<WorkflowRunStep[]>([]);
  const [connectedGroups, setConnectedGroups] = useState<string[]>(() => getConnectedWorkspaceGroups());
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getWorkspaceAccessToken()));

  // Server org-policy status metadata
  const [orgPolicyStatus, setOrgPolicyStatus] = useState<{
    oAuthClientId: string;
    legalUrls?: { home: string; privacy: string; terms: string; aup: string; help: string };
  } | null>(null);

  useEffect(() => {
    fetch('/api/org-policy/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.oAuthClientId) {
          setOrgPolicyStatus(data);
        }
      })
      .catch(() => {});
  }, []);

  // ---------------------------------------------------------------------------
  // 1. Live Role & Status Permission Simulator State
  // ---------------------------------------------------------------------------
  const [simRole, setSimRole] = useState<UserRole>(user.role);
  const [simStatus, setSimStatus] = useState<AccountStatus>(user.status);
  const [simPolicy, setSimPolicy] = useState<SchoolPolicyMode>(permissions.policyMode);

  useEffect(() => {
    setSimRole(user.role);
    setSimStatus(user.status);
    setSimPolicy(permissions.policyMode);
  }, [user.role, user.status, permissions.policyMode]);

  const simulatedPermissions = useMemo(
    () =>
      evaluateAccessPolicy(user, schools, {
        simulatedRole: simRole,
        simulatedStatus: simStatus,
        simulatedPolicyMode: simPolicy,
      }),
    [user, schools, simRole, simStatus, simPolicy]
  );

  // ---------------------------------------------------------------------------
  // 2. Staff Chained Instructional Pipeline State
  // ---------------------------------------------------------------------------
  const [pipeClassId, setPipeClassId] = useState<string>(classes[0]?.id || '');
  const [pipeTopic, setPipeTopic] = useState('');
  const [pipeDirectives, setPipeDirectives] = useState('');
  const [pipeDate, setPipeDate] = useState(todayIso());
  const [pipeIncludeDoc, setPipeIncludeDoc] = useState(false);
  const [pipeIncludeForm, setPipeIncludeForm] = useState(false);
  const [pipeIncludeCalendar, setPipeIncludeCalendar] = useState(false);
  const [pipePublishNotice, setPipePublishNotice] = useState(true);

  useEffect(() => {
    if (!pipeClassId && classes.length > 0) {
      setPipeClassId(classes[0].id);
    }
  }, [classes, pipeClassId]);

  // ---------------------------------------------------------------------------
  // 3. Batch Assignment Grading & Parent/Student Notification State
  // ---------------------------------------------------------------------------
  const [gradeClassId, setGradeClassId] = useState<string>('');
  const [gradeMode, setGradeMode] = useState<'AI_RUBRIC' | 'UNIFORM'>('AI_RUBRIC');
  const [uniformScore, setUniformScore] = useState(85);
  const [uniformFeedback, setUniformFeedback] = useState(
    'Strong analytical effort. Review rubric annotations for full mastery.'
  );
  const [notifyViaGmail, setNotifyViaGmail] = useState(false);
  const [gmailRecipient, setGmailRecipient] = useState('');

  const pendingSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) => s.status !== 'GRADED' && (!gradeClassId || s.classId === gradeClassId)
      ),
    [submissions, gradeClassId]
  );

  // ---------------------------------------------------------------------------
  // 4. Batch SmartAttend Finalizer State
  // ---------------------------------------------------------------------------
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    attendanceSessions[0]?.id || ''
  );

  useEffect(() => {
    if (!selectedSessionId && attendanceSessions.length > 0) {
      setSelectedSessionId(attendanceSessions[0].id);
    }
  }, [attendanceSessions, selectedSessionId]);

  const activeAttendanceSession = useMemo(
    () => attendanceSessions.find((s) => s.id === selectedSessionId) || null,
    [attendanceSessions, selectedSessionId]
  );

  const missingSessionStudents = useMemo(() => {
    if (!activeAttendanceSession) return [];
    const recorded = new Set(
      attendanceRecords
        .filter((r) => r.sessionId === activeAttendanceSession.id)
        .map((r) => r.studentId)
    );
    const seen = new Set<string>();
    return enrollments.filter((en) => {
      if (en.classId !== activeAttendanceSession.classId || en.status !== 'ACTIVE') return false;
      if (recorded.has(en.studentId) || seen.has(en.studentId)) return false;
      seen.add(en.studentId);
      return true;
    });
  }, [activeAttendanceSession, attendanceRecords, enrollments]);

  // ---------------------------------------------------------------------------
  // 5. Student Multi-Function StudyFlow Bundle State
  // ---------------------------------------------------------------------------
  const [studyTopic, setStudyTopic] = useState('');
  const [studySubject, setStudySubject] = useState('Biology & Life Sciences');
  const [studyTargetDate, setStudyTargetDate] = useState(
    new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10)
  );
  const [studyPushTask, setStudyPushTask] = useState(false);
  const [studyExportDoc, setStudyExportDoc] = useState(false);
  const [studyPushCal, setStudyPushCal] = useState(false);

  const refreshWorkspaceStatus = () => {
    setConnectedGroups(getConnectedWorkspaceGroups());
    setHasToken(Boolean(getWorkspaceAccessToken()));
  };

  const handleConnectTier = async (group: 'tier1' | 'calendar_gmail' | 'chat') => {
    if (group === 'tier1' && !permissions.canConnectWorkspaceTier1) {
      notify('School policy disables Google Workspace Tier 1 sync for your account.', 'error');
      return;
    }
    if ((group === 'calendar_gmail' || group === 'chat') && !permissions.canConnectWorkspaceTier2) {
      notify(
        'School policy (RESTRICTED_EXTERNAL_COMMS) blocks restricted Gmail/Chat scopes.',
        'error'
      );
      return;
    }
    setBusyKey(`connect_${group}`);
    try {
      await connectWorkspaceScopes(group);
      refreshWorkspaceStatus();
      notify(`Connected Google Workspace (${group.toUpperCase()}) permissions cleanly.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Workspace OAuth consent cancelled.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(`Copied ${label} to clipboard.`, 'success');
    } catch {
      notify(`Copy failed — select ${label} manually.`, 'info');
    }
  };

  // ---------------------------------------------------------------------------
  // Workflow Execution Handlers
  // ---------------------------------------------------------------------------
  const runStaffPipeline = async () => {
    if (!permissions.canUseAiStudio || !isStaff) {
      notify('Active Staff status and AI Studio policy clearance required.', 'error');
      return;
    }
    const targetClass = classes.find((c) => c.id === pipeClassId);
    if (!targetClass) {
      notify('Select or create a class before running the instructional pipeline.', 'error');
      return;
    }
    if (pipeTopic.trim().length < 2) {
      notify('Enter an instructional topic first.', 'error');
      return;
    }
    const needsWorkspace = pipeIncludeDoc || pipeIncludeForm || pipeIncludeCalendar;
    if (needsWorkspace) {
      if (!permissions.canConnectWorkspaceTier1) {
        notify('Your school policy disables Google Workspace Tier 1 sync.', 'error');
        return;
      }
      if (!hasToken) {
        notify('Connect Tier 1 Core Workspace first (or uncheck Google Doc/Form/Calendar toggles).', 'info');
        setSubTab('workspace');
        return;
      }
    }

    const execute = async () => {
      setBusyKey('staff_pipeline');
      const steps: WorkflowRunStep[] = [];
      try {
        // Step 1: AI multi-function bundle
        const aiRes = await callServerAI<{
          bundle: {
            docTitle: string;
            lessonPlanMarkdown: string;
            assessmentTitle: string;
            questions: Array<{
              question: string;
              options: string[];
              correctAnswer: string;
              explanation: string;
              points: number;
            }>;
            calendarSummary: string;
            noticeTitle: string;
            noticeMessage: string;
          };
        }>('/api/ai/multi-function', {
          workflowMode: 'staff_bundle',
          topic: pipeTopic.trim(),
          targetClassName: targetClass.name,
          gradeLevel: targetClass.gradeLevel,
          customDirectives: pipeDirectives.trim(),
        });
        const bundle = aiRes.bundle;
        steps.push({
          label: 'AI Instructional Bundle Generated',
          status: 'COMPLETED',
          detail: `${bundle.questions.length} quiz items + lesson guide`,
        });

        // Step 2: Optional Google Doc
        let docUrl = '';
        let docId = '';
        if (pipeIncludeDoc) {
          try {
            const docRes = await exportToGoogleDoc({
              title: bundle.docTitle,
              bodyText: bundle.lessonPlanMarkdown,
            });
            docUrl = docRes.url;
            docId = docRes.documentId;
            steps.push({ label: 'Google Doc Created', status: 'COMPLETED', detail: docRes.title });
          } catch (err: unknown) {
            steps.push({
              label: 'Google Doc Created',
              status: 'FAILED',
              detail: err instanceof Error ? err.message : 'Docs scope error',
            });
          }
        } else {
          steps.push({ label: 'Google Doc Export', status: 'SKIPPED', detail: 'Not selected' });
        }

        // Step 3: EduPulse Drive Resource
        const matchingFolder = driveFolders.find((f) => f.classId === targetClass.id);
        await createRecord('driveResources', {
          folderId: matchingFolder?.id || 'root',
          classId: targetClass.id,
          className: targetClass.name,
          title: bundle.docTitle.slice(0, 150),
          fileType: 'DOC',
          ...(docUrl ? { url: docUrl } : {}),
          ...(docId ? { driveFileId: docId } : {}),
          sizeLabel: `${Math.max(1, Math.round(bundle.lessonPlanMarkdown.length / 100))} KB`,
          summaryNotes: bundle.lessonPlanMarkdown.slice(0, 4800),
          visibility: 'CLASS',
          ownerId: user.uid,
          ownerName: user.displayName,
        });
        steps.push({
          label: 'Saved to EduPulse Drive LCMS',
          status: 'COMPLETED',
          detail: matchingFolder ? matchingFolder.name : 'Root Class Library',
        });

        // Step 4: EduPulse Assessment + Assignment
        const totalPoints = bundle.questions.reduce((acc, q) => acc + (Number(q.points) || 5), 0) || 20;
        await createRecord('assessments', {
          classId: targetClass.id,
          className: targetClass.name,
          teacherId: user.uid,
          title: bundle.assessmentTitle.slice(0, 150),
          description: `Generated via EduPulse Multi-Function Pipeline for ${pipeTopic.trim()}`,
          type: 'QUIZ',
          scheduledDate: pipeDate,
          durationMinutes: 30,
          maxScore: totalPoints,
          questions: bundle.questions.map((q) => ({ ...q, questionType: 'MCQ' })),
          published: true,
          resultsApproved: false,
        });
        await createRecord('assignments', {
          classId: targetClass.id,
          className: targetClass.name,
          teacherId: user.uid,
          teacherName: user.displayName,
          title: `${pipeTopic.trim()} — Applied Practice`,
          description: bundle.lessonPlanMarkdown.slice(0, 1800),
          dueDate: pipeDate,
          maxScore: 100,
          ...(docUrl ? { materialUrl: docUrl } : {}),
          ...(docId ? { driveFileId: docId } : {}),
          aiAssisted: true,
          published: true,
        });
        steps.push({
          label: 'Assessment & Assignment Published',
          status: 'COMPLETED',
          detail: `${targetClass.name} · Due ${pipeDate}`,
        });

        // Step 5: Optional Google Form Quiz
        if (pipeIncludeForm && bundle.questions.length > 0) {
          try {
            const form = await createGoogleFormQuiz({
              title: bundle.assessmentTitle,
              description: `EduPulse ${targetClass.name} Quiz`,
              questions: bundle.questions,
            });
            steps.push({
              label: 'Google Form Quiz Created',
              status: 'COMPLETED',
              detail: form.responderUri || form.formId,
            });
          } catch (err: unknown) {
            steps.push({
              label: 'Google Form Quiz',
              status: 'FAILED',
              detail: err instanceof Error ? err.message : 'Forms error',
            });
          }
        } else {
          steps.push({ label: 'Google Form Quiz', status: 'SKIPPED', detail: 'Not selected' });
        }

        // Step 6: Optional Google Calendar Event + SchoolConnect Announcement
        if (pipeIncludeCalendar) {
          try {
            await pushEventToGoogleCalendar({
              summary: `[EduPulse] ${bundle.calendarSummary}`,
              date: pipeDate,
              location: targetClass.room || 'Partner Campus',
              description: bundle.noticeMessage,
            });
            steps.push({ label: 'Google Calendar Event Synced', status: 'COMPLETED', detail: pipeDate });
          } catch (err: unknown) {
            steps.push({
              label: 'Google Calendar Event',
              status: 'FAILED',
              detail: err instanceof Error ? err.message : 'Calendar error',
            });
          }
        } else {
          steps.push({ label: 'Google Calendar Event', status: 'SKIPPED', detail: 'Not selected' });
        }

        if (pipePublishNotice) {
          await createRecord('announcements', {
            title: bundle.noticeTitle.slice(0, 130),
            message: bundle.noticeMessage.slice(0, 3800),
            audience: 'class',
            targetClassId: targetClass.id,
            priority: 'Normal',
            authorId: user.uid,
            authorName: user.displayName,
          });
          steps.push({
            label: 'SchoolConnect Class Notice Posted',
            status: 'COMPLETED',
            detail: targetClass.name,
          });
        }

        setLiveSteps(steps);
        const completedCount = steps.filter((s) => s.status === 'COMPLETED').length;
        const hasFailures = steps.some((s) => s.status === 'FAILED');
        await logWorkflowRun({
          actorId: user.uid,
          actorName: user.displayName,
          actorRole: user.role,
          workflowKey: 'STAFF_INSTRUCTIONAL_PIPELINE',
          title: `${targetClass.name}: ${pipeTopic.trim()}`.slice(0, 150),
          orgDomain: permissions.orgDomain,
          status: hasFailures ? 'PARTIAL' : 'COMPLETED',
          stepsCompleted: completedCount,
          totalSteps: steps.length,
          steps,
          summary: `Published Drive resource, assessment, assignment (${completedCount}/${steps.length} steps).`,
        });
        await logAuditEvent({
          actorId: user.uid,
          actorName: user.displayName,
          actorRole: user.role,
          action: 'RUN_MULTI_FUNCTION_PIPELINE',
          targetCollection: 'workflowRuns',
          details: `Staff instructional pipeline for "${pipeTopic.trim()}" (${targetClass.name})`,
        });
        notify('Multi-function instructional pipeline completed!', 'success');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Pipeline failed.', 'error');
      } finally {
        setBusyKey(null);
      }
    };

    if (needsWorkspace || pipePublishNotice) {
      askConfirm({
        title: 'Run Chained Instructional Pipeline',
        description: `Create EduPulse Drive guide, assessment, assignment${
          pipePublishNotice ? ', SchoolConnect notice' : ''
        }${needsWorkspace ? ', and connected Google Workspace items' : ''} for ${targetClass.name}?`,
        confirmLabel: 'Run Pipeline',
        onConfirm: execute,
      });
    } else {
      await execute();
    }
  };

  const runBatchGrading = async () => {
    if (!permissions.canBatchGradeAndNotify) {
      notify('Active Staff status required for batch grading.', 'error');
      return;
    }
    if (pendingSubmissions.length === 0) {
      notify('No pending submissions match your filter.', 'info');
      return;
    }
    if (notifyViaGmail) {
      if (!permissions.canConnectWorkspaceTier2) {
        notify('School policy blocks restricted Gmail sending (Tier 2).', 'error');
        return;
      }
      if (!gmailRecipient.trim()) {
        notify('Enter a recipient email for the Gmail summary or uncheck Gmail dispatch.', 'error');
        return;
      }
    }

    const batchSlice = pendingSubmissions.slice(0, 12);
    askConfirm({
      title: 'Confirm Batch Grading & Student Notifications',
      description: `Grade ${batchSlice.length} pending student submission(s) (${
        gradeMode === 'AI_RUBRIC' ? 'AI rubric evaluation' : `uniform ${uniformScore} pts`
      }) and notify each student?`,
      confirmLabel: `Grade ${batchSlice.length} Submissions`,
      onConfirm: async () => {
        setBusyKey('batch_grade');
        const steps: WorkflowRunStep[] = [];
        try {
          const evalMap = new Map<string, { score: number; feedback: string }>();
          if (gradeMode === 'AI_RUBRIC') {
            if (!permissions.canUseAiStudio) {
              throw new Error('School policy disables Gemini AI Studio for AI rubric scoring.');
            }
            const sampleAsg = assignments.find((a) => a.id === batchSlice[0].assignmentId);
            const aiEval = await callServerAI<{
              evaluations: Array<{ id: string; suggestedScore: number; feedback: string }>;
            }>('/api/ai/multi-function', {
              workflowMode: 'batch_grade_feedback',
              assignmentTitle: sampleAsg?.title || 'Class Assignment',
              maxScore: sampleAsg?.maxScore || 100,
              submissions: batchSlice.map((s) => ({
                id: s.id,
                studentName: s.studentName,
                content: s.content,
              })),
            });
            (aiEval.evaluations || []).forEach((ev) =>
              evalMap.set(ev.id, { score: ev.suggestedScore, feedback: ev.feedback })
            );
            steps.push({
              label: 'AI Rubric Scoring Completed',
              status: 'COMPLETED',
              detail: `${evalMap.size} evaluations generated`,
            });
          } else {
            batchSlice.forEach((s) =>
              evalMap.set(s.id, {
                score: Math.max(0, Math.min(1000, Number(uniformScore) || 80)),
                feedback: uniformFeedback.trim() || 'Graded via batch queue.',
              })
            );
            steps.push({
              label: 'Uniform Rubric Applied',
              status: 'COMPLETED',
              detail: `${batchSlice.length} submissions scored at ${uniformScore}`,
            });
          }

          let gradedCount = 0;
          for (const sub of batchSlice) {
            const ev = evalMap.get(sub.id) || {
              score: Math.max(0, Math.min(100, Number(uniformScore) || 80)),
              feedback: uniformFeedback.trim() || 'Graded.',
            };
            await updateRecord('submissions', sub.id, {
              score: ev.score,
              feedback: ev.feedback,
              status: 'GRADED',
              gradedBy: user.uid,
            });
            await createRecord('notifications', {
              recipientId: sub.studentId,
              type: 'GRADE',
              title: 'Assignment Graded',
              body: `Score: ${ev.score} — ${ev.feedback.slice(0, 180)}`,
              read: false,
              linkTab: 'assignments',
            });
            gradedCount += 1;
          }
          steps.push({
            label: 'Submissions Graded & Students Notified',
            status: 'COMPLETED',
            detail: `${gradedCount} records updated`,
          });

          if (notifyViaGmail && gmailRecipient.trim()) {
            try {
              await sendGmailMessage({
                to: gmailRecipient.trim(),
                subject: `EduPulse Batch Grading Report (${gradedCount} graded)`,
                body: `Educator ${user.displayName} completed batch grading for ${gradedCount} student submission(s) on ${todayIso()}.\n\nStudents notified: ${batchSlice
                  .map((s) => s.studentName)
                  .join(', ')}.`,
              });
              steps.push({
                label: 'Gmail Parent/Coordinator Summary Sent',
                status: 'COMPLETED',
                detail: gmailRecipient.trim(),
              });
            } catch (err: unknown) {
              steps.push({
                label: 'Gmail Summary Dispatch',
                status: 'FAILED',
                detail: err instanceof Error ? err.message : 'Gmail Tier 2 consent required',
              });
            }
          }

          setLiveSteps(steps);
          await logWorkflowRun({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            workflowKey: 'BATCH_GRADING_AND_NOTIFY',
            title: `Batch Graded ${gradedCount} Submissions`,
            orgDomain: permissions.orgDomain,
            status: steps.some((s) => s.status === 'FAILED') ? 'PARTIAL' : 'COMPLETED',
            stepsCompleted: steps.filter((s) => s.status === 'COMPLETED').length,
            totalSteps: steps.length,
            steps,
            summary: `Graded ${gradedCount} submission(s) and dispatched in-app student grade notifications.`,
          });
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'BATCH_GRADE_SUBMISSIONS',
            targetCollection: 'submissions',
            details: `Batch graded ${gradedCount} submissions (${gradeMode})`,
          });
          notify(`Batch graded ${gradedCount} submission(s) & notified students!`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Batch grading failed.', 'error');
        } finally {
          setBusyKey(null);
        }
      },
    });
  };

  const runAttendanceFinalizer = () => {
    if (!permissions.canBatchGradeAndNotify || !activeAttendanceSession) {
      notify('Select an attendance session with Active Staff status.', 'error');
      return;
    }
    askConfirm({
      title: 'Finalize SmartAttend Session & Notify Absentees',
      description: `Close session "${activeAttendanceSession.className}" (${activeAttendanceSession.sessionDate}), mark ${missingSessionStudents.length} unchecked enrolled student(s) as ABSENT, and send attendance notifications?`,
      confirmLabel: 'Finalize Roster',
      onConfirm: async () => {
        setBusyKey('batch_attend');
        const steps: WorkflowRunStep[] = [];
        try {
          for (const en of missingSessionStudents) {
            await createRecord(
              'attendanceRecords',
              {
                sessionId: activeAttendanceSession.id,
                classId: activeAttendanceSession.classId,
                className: activeAttendanceSession.className,
                studentId: en.studentId,
                studentName: en.studentName,
                status: 'ABSENT',
                method: 'TEACHER_MANUAL',
                markedBy: user.uid,
                sessionDate: activeAttendanceSession.sessionDate,
              },
              `${activeAttendanceSession.id}_${en.studentId}`
            );
            await createRecord('notifications', {
              recipientId: en.studentId,
              type: 'ATTENDANCE',
              title: `Attendance Marked ABSENT — ${activeAttendanceSession.className}`,
              body: `Session ${activeAttendanceSession.sessionDate} was finalized without a QR scan. Contact ${user.displayName} if excused.`,
              read: false,
              linkTab: 'attendance',
            });
          }
          steps.push({
            label: 'Unchecked Roster Marked ABSENT & Notified',
            status: 'COMPLETED',
            detail: `${missingSessionStudents.length} student(s)`,
          });

          if (activeAttendanceSession.status === 'OPEN') {
            await toggleSecureAttendanceSessionStatus(user, activeAttendanceSession, 'CLOSED');
            steps.push({
              label: 'QR Session Closed',
              status: 'COMPLETED',
              detail: activeAttendanceSession.className,
            });
          }

          setLiveSteps(steps);
          await logWorkflowRun({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            workflowKey: 'BATCH_ATTENDANCE_FINALIZE',
            title: `SmartAttend Finalized: ${activeAttendanceSession.className}`,
            orgDomain: permissions.orgDomain,
            status: 'COMPLETED',
            stepsCompleted: steps.length,
            totalSteps: steps.length,
            steps,
            summary: `Marked ${missingSessionStudents.length} absent and notified students.`,
          });
          notify(
            `Finalized ${activeAttendanceSession.className}: ${missingSessionStudents.length} absent notified.`,
            'success'
          );
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Attendance finalizer failed.', 'error');
        } finally {
          setBusyKey(null);
        }
      },
    });
  };

  const runStudentStudyBundle = async () => {
    if (!permissions.canUseAiStudio) {
      notify('AI Studio is disabled by your school policy.', 'error');
      return;
    }
    if (studyTopic.trim().length < 2) {
      notify('Enter a revision topic first.', 'error');
      return;
    }
    const needsWs = studyPushTask || studyExportDoc || studyPushCal;
    if (needsWs && !hasToken) {
      notify('Connect Google Workspace Tier 1 Core first to sync Tasks/Docs/Calendar.', 'info');
      setSubTab('workspace');
      return;
    }

    const execute = async () => {
      setBusyKey('student_bundle');
      const steps: WorkflowRunStep[] = [];
      try {
        const res = await callServerAI<{
          bundle: {
            studyPlanTitle: string;
            steps: string[];
            taskTitle: string;
            taskNotes: string;
            summaryDocMarkdown: string;
          };
        }>('/api/ai/multi-function', {
          workflowMode: 'student_study_bundle',
          topic: studyTopic.trim(),
          subject: studySubject,
          targetDate: studyTargetDate,
        });
        const b = res.bundle;
        steps.push({ label: 'AI StudyFlow Bundle Created', status: 'COMPLETED', detail: b.studyPlanTitle });

        await createRecord('studyPlans', {
          studentId: user.uid,
          title: b.studyPlanTitle.slice(0, 150),
          subject: studySubject.slice(0, 75),
          targetDate: studyTargetDate,
          dailyMinutes: 45,
          pomodoroMinutes: 25,
          completed: false,
          steps: b.steps.slice(0, 10),
        });
        steps.push({ label: 'Saved to StudyFlow Plans', status: 'COMPLETED', detail: `${b.steps.length} steps` });

        if (studyPushTask) {
          try {
            await createGoogleTask({
              title: b.taskTitle,
              notes: b.taskNotes,
              dueDate: studyTargetDate,
            });
            steps.push({ label: 'Synced to Google Tasks', status: 'COMPLETED', detail: b.taskTitle });
          } catch (err: unknown) {
            steps.push({
              label: 'Google Tasks Sync',
              status: 'FAILED',
              detail: err instanceof Error ? err.message : 'Tasks scope error',
            });
          }
        }
        if (studyExportDoc) {
          try {
            const docRes = await exportToGoogleDoc({
              title: b.studyPlanTitle,
              bodyText: b.summaryDocMarkdown,
            });
            steps.push({ label: 'Google Doc Revision Sheet Created', status: 'COMPLETED', detail: docRes.url });
          } catch (err: unknown) {
            steps.push({
              label: 'Google Doc Export',
              status: 'FAILED',
              detail: err instanceof Error ? err.message : 'Docs scope error',
            });
          }
        }
        if (studyPushCal) {
          try {
            await pushEventToGoogleCalendar({
              summary: `[StudyFlow] ${b.studyPlanTitle}`,
              date: studyTargetDate,
              description: b.taskNotes,
            });
            steps.push({ label: 'Google Calendar Study Block Added', status: 'COMPLETED', detail: studyTargetDate });
          } catch (err: unknown) {
            steps.push({
              label: 'Google Calendar Sync',
              status: 'FAILED',
              detail: err instanceof Error ? err.message : 'Calendar error',
            });
          }
        }

        setLiveSteps(steps);
        await logWorkflowRun({
          actorId: user.uid,
          actorName: user.displayName,
          actorRole: user.role,
          workflowKey: 'STUDENT_STUDYFLOW_BUNDLE',
          title: b.studyPlanTitle.slice(0, 150),
          orgDomain: permissions.orgDomain,
          status: steps.some((s) => s.status === 'FAILED') ? 'PARTIAL' : 'COMPLETED',
          stepsCompleted: steps.filter((s) => s.status === 'COMPLETED').length,
          totalSteps: steps.length,
          steps,
          summary: `Created StudyFlow plan for ${studyTopic.trim()} (${studySubject}).`,
        });
        notify('StudyFlow multi-function bundle executed cleanly!', 'success');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'StudyFlow bundle failed.', 'error');
      } finally {
        setBusyKey(null);
      }
    };

    if (needsWs) {
      askConfirm({
        title: 'Sync StudyFlow Bundle to Google Workspace',
        description: `Generate your StudyFlow plan and create selected items in Google Tasks / Docs / Calendar?`,
        confirmLabel: 'Generate & Sync',
        onConfirm: execute,
      });
    } else {
      await execute();
    }
  };

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://edupulse.edu';

  return (
    <div className="space-y-6">
      {/* Header & Live Policy Ribbon */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <MemphisIllustration
              scene="actions"
              className="hidden h-20 w-28 shrink-0 sm:block"
              imgClassName="h-full w-full object-cover bg-white"
            />
            <div>
              <div className="flex items-center gap-2">
                <Layers className={`h-5 w-5 ${palette.primaryText}`} />
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Multi-Function Action Engine & Policy Center
                </h2>
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {permissions.policySummary}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { id: 'workflows', label: 'Chained Workflows', icon: Play },
                { id: 'policy', label: 'Account Policy & Simulator', icon: Sliders },
                { id: 'workspace', label: 'Workspace Verification & Org Trust', icon: ShieldCheck },
                { id: 'runs', label: `Run History (${workflowRuns.length})`, icon: Activity },
              ] as Array<{ id: HubSubTab; label: string; icon: React.FC<{ className?: string }> }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-semibold transition ${
                  subTab === t.id
                    ? `${palette.primaryBg} text-white shadow-xs`
                    : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <t.icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Execution Progress Banner */}
      {liveSteps.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Latest Multi-Function Execution Trace
            </span>
            <button
              type="button"
              onClick={() => setLiveSteps([])}
              className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {liveSteps.map((st, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 rounded-xl border border-slate-200/80 px-3 py-2 dark:border-slate-800"
              >
                {st.status === 'COMPLETED' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : st.status === 'FAILED' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                ) : (
                  <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">{st.label}</div>
                  <div className="truncate text-[11px] text-slate-500">{st.detail || st.status}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 1: CHAINED WORKFLOWS */}
      {subTab === 'workflows' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {isStaff && (
            <>
              {/* Staff Chained Instructional Pipeline */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Chained Instructional Pipeline
                    </h3>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">AI · Drive · Forms · Calendar</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  Generate a lesson guide, assessment quiz, applied assignment, Drive resource, and class notice in one audited workflow.
                </p>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <select
                    value={pipeClassId}
                    onChange={(e) => setPipeClassId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    {classes.length === 0 && <option value="">No classes yet</option>}
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.gradeLevel})
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={pipeDate}
                    onChange={(e) => setPipeDate(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={pipeTopic}
                    onChange={(e) => setPipeTopic(e.target.value)}
                    placeholder="Unit or lesson topic (e.g. Cellular Respiration)"
                    className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <textarea
                    rows={2}
                    value={pipeDirectives}
                    onChange={(e) => setPipeDirectives(e.target.value)}
                    placeholder="Optional exact teacher instructions (grading focus, difficulty, language)..."
                    className="sm:col-span-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div className="grid gap-2 rounded-xl border border-slate-200/80 p-3 sm:grid-cols-2 dark:border-slate-800">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={pipePublishNotice}
                      onChange={(e) => setPipePublishNotice(e.target.checked)}
                    />
                    <span>Post SchoolConnect notice</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!permissions.canConnectWorkspaceTier1}
                      checked={pipeIncludeDoc}
                      onChange={(e) => setPipeIncludeDoc(e.target.checked)}
                    />
                    <span>Export Google Doc (Tier 1)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!permissions.canConnectWorkspaceTier1}
                      checked={pipeIncludeForm}
                      onChange={(e) => setPipeIncludeForm(e.target.checked)}
                    />
                    <span>Create Google Form Quiz (Tier 1)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!permissions.canConnectWorkspaceTier1}
                      checked={pipeIncludeCalendar}
                      onChange={(e) => setPipeIncludeCalendar(e.target.checked)}
                    />
                    <span>Sync Google Calendar (Tier 1)</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={busyKey === 'staff_pipeline' || !permissions.canUseAiStudio}
                  onClick={runStaffPipeline}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    {busyKey === 'staff_pipeline'
                      ? 'Executing Chained Pipeline...'
                      : 'Execute Multi-Function Pipeline'}
                  </span>
                </button>
              </div>

              {/* Batch Grading & Parent/Student Notifications */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className={`h-4 w-4 ${palette.primaryText}`} />
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Batch Grading & Notification Queue
                    </h3>
                  </div>
                  <span className="font-mono font-bold text-amber-600 tabular-nums dark:text-amber-400">
                    {pendingSubmissions.length} pending
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <select
                    value={gradeClassId}
                    onChange={(e) => setGradeClassId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">All Pending Classes ({submissions.filter((s) => s.status !== 'GRADED').length})</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={gradeMode}
                    onChange={(e) => setGradeMode(e.target.value as 'AI_RUBRIC' | 'UNIFORM')}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="AI_RUBRIC">AI Rubric Evaluation + Feedback</option>
                    <option value="UNIFORM">Uniform Score + Custom Note</option>
                  </select>
                </div>

                {gradeMode === 'UNIFORM' && (
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={uniformScore}
                      onChange={(e) => setUniformScore(Number(e.target.value))}
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      value={uniformFeedback}
                      onChange={(e) => setUniformFeedback(e.target.value)}
                      placeholder="Batch feedback..."
                      className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                )}

                <div className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!permissions.canConnectWorkspaceTier2}
                      checked={notifyViaGmail}
                      onChange={(e) => setNotifyViaGmail(e.target.checked)}
                    />
                    <span>
                      Also send Gmail coordinator/parent summary (Tier 2
                      {!permissions.canConnectWorkspaceTier2 ? ' — blocked by policy' : ''})
                    </span>
                  </label>
                  {notifyViaGmail && (
                    <input
                      type="email"
                      value={gmailRecipient}
                      onChange={(e) => setGmailRecipient(e.target.value)}
                      placeholder="parent-or-coordinator@school.edu"
                      className="w-full rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                    />
                  )}
                </div>

                <button
                  type="button"
                  disabled={busyKey === 'batch_grade' || pendingSubmissions.length === 0}
                  onClick={runBatchGrading}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {busyKey === 'batch_grade'
                      ? 'Grading & Dispatching...'
                      : `Batch Grade (${Math.min(12, pendingSubmissions.length)}) & Notify Students`}
                  </span>
                </button>
              </div>

              {/* Batch SmartAttend Finalizer */}
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className={`h-4 w-4 ${palette.primaryText}`} />
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      SmartAttend Batch Finalizer & Absentee Notifier
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {missingSessionStudents.length} unchecked
                  </span>
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  Close an attendance QR session, automatically record remaining enrolled students as ABSENT, and send attendance notices.
                </p>
                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  {attendanceSessions.length === 0 && <option value="">No SmartAttend sessions yet</option>}
                  {attendanceSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.className} · {s.sessionDate} ({s.status})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busyKey === 'batch_attend' || !activeAttendanceSession}
                  onClick={runAttendanceFinalizer}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {busyKey === 'batch_attend'
                      ? 'Finalizing Roster...'
                      : `Finalize Session & Notify ${missingSessionStudents.length} Absent`}
                  </span>
                </button>
              </div>
            </>
          )}

          {/* Student StudyFlow Multi-Function Bundle (available for Students & Staff testing) */}
          <div
            className={`space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900 ${
              isStaff ? 'lg:col-span-6' : 'lg:col-span-12'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  StudyFlow Multi-Function Revision Bundle
                </h3>
              </div>
              <span className="font-mono text-[10px] text-slate-500">AI · StudyFlow · Tasks · Docs</span>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              Build a 5-step StudyFlow revision plan and optionally push directly to Google Tasks, Google Docs, and Google Calendar.
            </p>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                value={studyTopic}
                onChange={(e) => setStudyTopic(e.target.value)}
                placeholder="Topic (e.g. Osmosis & Diffusion)"
                className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="date"
                value={studyTargetDate}
                onChange={(e) => setStudyTargetDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={studySubject}
                onChange={(e) => setStudySubject(e.target.value)}
                placeholder="Subject"
                className="sm:col-span-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex flex-wrap gap-4 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!permissions.canConnectWorkspaceTier1}
                  checked={studyPushTask}
                  onChange={(e) => setStudyPushTask(e.target.checked)}
                />
                <span>Push Google Task</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!permissions.canConnectWorkspaceTier1}
                  checked={studyExportDoc}
                  onChange={(e) => setStudyExportDoc(e.target.checked)}
                />
                <span>Export Revision Google Doc</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!permissions.canConnectWorkspaceTier1}
                  checked={studyPushCal}
                  onChange={(e) => setStudyPushCal(e.target.checked)}
                />
                <span>Add Google Calendar Deadline</span>
              </label>
            </div>
            <button
              type="button"
              disabled={busyKey === 'student_bundle' || !permissions.canUseAiStudio}
              onClick={runStudentStudyBundle}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <Play className="h-3.5 w-3.5" />
              <span>
                {busyKey === 'student_bundle'
                  ? 'Building StudyFlow Bundle...'
                  : 'Create StudyFlow Multi-Function Bundle'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: ACCOUNT POLICY & LIVE PERMISSION SIMULATOR */}
      {subTab === 'policy' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Live Detected Account & School Policy
                </h3>
              </div>
              <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                {permissions.effectiveStatus}
              </span>
            </div>

            <div className="grid gap-2.5 rounded-xl bg-slate-50 p-3.5 dark:bg-slate-950">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Account Classification</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {permissions.accountKind}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Verified Auth Provider</span>
                <span className="font-mono text-slate-900 dark:text-white">{permissions.authProvider}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Organization Domain</span>
                <span className="font-mono text-slate-900 dark:text-white">{permissions.orgDomain}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Matched Partner School</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {permissions.matchedSchool
                    ? `${permissions.matchedSchool.name} (${permissions.matchedSchool.code})`
                    : 'Network Default'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Enforced School Policy</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {permissions.policyMode}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Portal Access (Always Active)', ok: permissions.canAccessPortal },
                { label: 'Gemini AI Studio', ok: permissions.canUseAiStudio },
                { label: 'Multi-Function Workflows', ok: permissions.canRunMultiWorkflows },
                { label: 'Batch Grade & Notify', ok: permissions.canBatchGradeAndNotify },
                { label: 'Workspace Tier 1 (Core)', ok: permissions.canConnectWorkspaceTier1 },
                { label: 'Workspace Tier 2 (Gmail/Chat)', ok: permissions.canConnectWorkspaceTier2 },
              ].map((perm) => (
                <div
                  key={perm.label}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                    perm.ok
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/25 dark:text-emerald-300'
                      : 'border-rose-200 bg-rose-50/60 text-rose-800 dark:border-rose-900/40 dark:bg-rose-950/25 dark:text-rose-300'
                  }`}
                >
                  <span className="truncate pr-2 font-medium">{perm.label}</span>
                  {perm.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Role & Status Permission Simulator */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Role & Status Permission Simulator
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSimRole(user.role);
                  setSimStatus(user.status);
                  setSimPolicy(permissions.policyMode);
                }}
                className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                Reset to Live Session
              </button>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              Preview how status gates, roles, and school organization policies dynamically control Workspace scopes, AI Studio, and batch workflows.
            </p>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <select
                value={simRole}
                onChange={(e) => setSimRole(e.target.value as UserRole)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="STUDENT">Role: STUDENT</option>
                <option value="TEACHER">Role: TEACHER</option>
                <option value="ADMINISTRATOR">Role: ADMINISTRATOR</option>
              </select>
              <select
                value={simStatus}
                onChange={(e) => setSimStatus(e.target.value as AccountStatus)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="ACTIVE">Status: ACTIVE</option>
                <option value="PENDING">Status: PENDING</option>
                <option value="SUSPENDED">Status: SUSPENDED</option>
              </select>
              <select
                value={simPolicy}
                onChange={(e) => setSimPolicy(e.target.value as SchoolPolicyMode)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="ALWAYS_ACTIVE_FULL">ALWAYS_ACTIVE_FULL</option>
                <option value="ORG_WORKSPACE_TIERED">ORG_WORKSPACE_TIERED</option>
                <option value="RESTRICTED_EXTERNAL_COMMS">RESTRICTED_EXTERNAL_COMMS</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                Simulated Output: {simulatedPermissions.policySummary}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                <span>Portal Access: {simulatedPermissions.canAccessPortal ? 'ALLOWED' : 'BLOCKED'}</span>
                <span>AI Studio: {simulatedPermissions.canUseAiStudio ? 'ALLOWED' : 'BLOCKED'}</span>
                <span>Teacher/Admin Batch: {simulatedPermissions.canBatchGradeAndNotify ? 'ALLOWED' : 'BLOCKED'}</span>
                <span>Tier 1 Workspace: {simulatedPermissions.canConnectWorkspaceTier1 ? 'ALLOWED' : 'BLOCKED'}</span>
                <span>Tier 2 Gmail/Chat: {simulatedPermissions.canConnectWorkspaceTier2 ? 'ALLOWED' : 'BLOCKED'}</span>
                <span>Manage Policies: {simulatedPermissions.canManagePolicies ? 'ALLOWED' : 'BLOCKED'}</span>
              </div>
              {simulatedPermissions.restrictions.length > 0 && (
                <ul className="mt-2.5 space-y-1 border-t border-slate-200 pt-2 text-[11px] text-amber-700 dark:border-slate-800 dark:text-amber-300">
                  {simulatedPermissions.restrictions.map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              )}
            </div>

            {user.role === 'ADMINISTRATOR' && (
              <button
                type="button"
                onClick={() => onNavigateTab('users')}
                className="inline-flex items-center gap-1.5 font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                <span>Open Users & Schools Governance to edit live school policies</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: GOOGLE OAUTH VERIFICATION & ORG ADMIN TRUST CENTER */}
      {subTab === 'workspace' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Least-Privilege Workspace OAuth Tiers
                </h3>
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {hasToken ? `${connectedGroups.length} group(s) active` : 'On-demand incremental'}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              Sign-in requests basic identity only (`openid`, `email`, `profile`). Connect Tier 1 Core scopes without restricted Gmail/Chat permissions, or optionally grant Tier 2 for staff notices and Spaces. Private Notes sync natively to Google Docs, Tasks, and Drive (Google Keep API requires Workspace Enterprise domain-wide delegation).
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyKey === 'connect_tier1' || !permissions.canConnectWorkspaceTier1}
                onClick={() => handleConnectTier('tier1')}
                className={`rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {busyKey === 'connect_tier1'
                  ? 'Connecting Tier 1...'
                  : 'Connect Tier 1 Core (Drive · Docs · Sheets · Slides · Meet · Contacts · Forms · Calendar · Tasks · Classroom)'}
              </button>
              <button
                type="button"
                disabled={busyKey === 'connect_calendar_gmail' || !permissions.canConnectWorkspaceTier2}
                onClick={() => handleConnectTier('calendar_gmail')}
                className="rounded-xl border border-slate-200 px-3.5 py-2 font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Connect Tier 2: Gmail Comms
              </button>
              <button
                type="button"
                disabled={busyKey === 'connect_chat' || !permissions.canConnectWorkspaceTier2}
                onClick={() => handleConnectTier('chat')}
                className="rounded-xl border border-slate-200 px-3.5 py-2 font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Connect Tier 2: Google Chat
              </button>
            </div>

            <div className="space-y-2 pt-1">
              {GOOGLE_WORKSPACE_SCOPE_CATALOG.map((item) => {
                const isConnected = connectedGroups.includes(item.group) || connectedGroups.includes('all');
                return (
                  <div
                    key={item.group}
                    className="rounded-xl border border-slate-200/80 px-3 py-2.5 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{item.title}</span>
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                          isConnected
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : item.tier === 'TIER_1_CORE'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {isConnected ? 'CONNECTED' : item.tier === 'TIER_1_CORE' ? 'TIER 1 CORE' : 'TIER 2 OPTIONAL'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{item.purpose}</p>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      {item.scopes.map((s) => s.replace('https://www.googleapis.com/auth/', '')).join(' · ')}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Institutional Trust &amp; Legal Compliance Endpoints
            </h3>
            <p className="text-slate-500 dark:text-slate-400">
              Share these public policy endpoints with your school administration when reviewing EduPulse campus governance and Google Workspace app trust settings.
            </p>

            <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 dark:bg-slate-950">
              <div className="grid gap-1.5">
                {[
                  { label: 'Privacy Policy', url: orgPolicyStatus?.legalUrls?.privacy || `${originUrl}/privacy` },
                  { label: 'Terms of Service', url: orgPolicyStatus?.legalUrls?.terms || `${originUrl}/terms` },
                  { label: 'Acceptable Use', url: orgPolicyStatus?.legalUrls?.aup || `${originUrl}/aup` },
                ].map((link) => (
                  <div key={link.label} className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">{link.label}</span>
                    <div className="flex items-center gap-2">
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="max-w-[210px] truncate font-mono text-[11px] text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {link.url}
                      </a>
                      <button
                        type="button"
                        onClick={() => copyText(link.url, link.label)}
                        aria-label={`Copy ${link.label}`}
                        className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-white">
                Organization Workspace Admin Onboarding
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-slate-600 dark:text-slate-300">
                <li>Open Google Workspace Admin Console &rarr; Security &rarr; API controls &rarr; App access control.</li>
                <li>Locate <strong>EduPulse</strong> under Configured Apps and set Access to <strong>Trusted</strong> for faculty &amp; student OUs.</li>
                <li>Keep campus Privacy Policy &amp; Terms aligned for institutional compliance audits.</li>
              </ol>
              {user.role === 'ADMINISTRATOR' && (
                <div className="flex flex-wrap gap-3 pt-2">
                  <a
                    href={GOOGLE_ADMIN_APP_ACCESS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Workspace Admin App Access</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: AUDITED WORKFLOW RUNS */}
      {subTab === 'runs' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Multi-Function Execution Log ({workflowRuns.length})
            </h3>
            <span className="font-mono text-[11px] text-slate-500">Immutable Firestore trail</span>
          </div>
          <div className="mt-4 space-y-2.5">
            {workflowRuns.length === 0 ? (
              <p className="py-6 text-center text-slate-400">
                No multi-function workflow runs recorded yet. Execute a chained workflow or batch queue to see live step logs here.
              </p>
            ) : (
              workflowRuns.map((run) => (
                <div
                  key={run.id}
                  className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-white">{run.title}</div>
                    <div className="flex items-center gap-2 font-mono text-[10px]">
                      <span className="text-slate-500">
                        {run.stepsCompleted}/{run.totalSteps} steps
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 font-bold ${
                          run.status === 'COMPLETED'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : run.status === 'PARTIAL'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {run.status}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{run.summary}</p>
                  <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                    {run.actorName} ({run.actorRole}) · {run.orgDomain || 'edupulse.edu'} · {run.workflowKey}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
