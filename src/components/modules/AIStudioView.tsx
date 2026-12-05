import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  HardDriveUpload,
  Image as ImageIcon,
  Layers,
  Lock,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UploadCloud,
  Volume2,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import {
  AICitation,
  callServerAI,
  callServerAIStream,
  connectWorkspaceScopes,
  db,
  testServerAIDiagnostics,
} from '../../lib/firebase';
import {
  createRecord,
  deleteRecord,
  logAuditEvent,
  upsertGovernanceSettings,
} from '../../lib/firestoreService';
import { exportSvgAsPng, downloadTextFile } from '../../lib/exportUtils';
import { optimizeScanImageDataUrl } from '../../lib/imageOptimizer';
import { processDeviceFile } from '../../lib/fileUpload';
import { todayIso } from '../../lib/holidays';
import {
  createGoogleFormQuiz,
  exportToGoogleDoc,
  GoogleFormSummary,
  openGoogleDrivePicker,
  PickedDriveFile,
  readGoogleDocPlainText,
  uploadToGoogleDrive,
} from '../../lib/workspace';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  AIPrivilegeRule,
  AIStudioCreation,
  DriveResource,
  EffectivePermissions,
  QuizQuestion,
  SchoolClass,
} from '../../types/academic';
import { ImageLightboxModal } from '../ImageLightboxModal';
import { CorporateMemphisCharacterScene, MemphisIllustration } from '../MemphisIllustration';
import { isPersonalDomain } from '../../lib/policyEngine';

type StudioTab = 'studio_text' | 'studio_diagram' | 'socratic_tutor' | 'teacher_assistant';

type StaffTaskType =
  | 'custom_directive'
  | 'policy_memo'
  | 'staff_briefing'
  | 'board_report'
  | 'curriculum_blueprint'
  | 'lesson_plan'
  | 'differentiated'
  | 'rubric'
  | 'lab_protocol'
  | 'parent_update'
  | 'quiz'
  | 'exam'
  | 'assessment_rubric';

type OutputLength = 'concise' | 'standard' | 'comprehensive';

const STAFF_PRESETS: Array<{
  id: string;
  roleFocus: 'ADMINISTRATOR' | 'TEACHER';
  label: string;
  taskType: StaffTaskType;
  audience: string;
  length: OutputLength;
  topic: string;
  directives: string;
}> = [
  {
    id: 'admin_policy',
    roleFocus: 'ADMINISTRATOR',
    label: 'Campus Policy Memo',
    taskType: 'policy_memo',
    audience: 'Teachers & Staff',
    length: 'standard',
    topic: 'Term Academic Integrity & AI Usage Policy',
    directives:
      'Include clear sections: Purpose, Scope, Acceptable Use for Students vs Teachers, Enforcement Steps, and Effective Date. Use official EduPulse Inter-School Network leadership tone.',
  },
  {
    id: 'admin_briefing',
    roleFocus: 'ADMINISTRATOR',
    label: 'Monday Staff Briefing',
    taskType: 'staff_briefing',
    audience: 'Teachers & Staff',
    length: 'concise',
    topic: 'Weekly Faculty Operations & Attendance Focus',
    directives:
      'Structure as a 20-minute agenda with 4 timed bullet blocks: Devotional & Welcome, Academic Calendar Checkpoints, Student Attendance Follow-ups, and Department Action Items.',
  },
  {
    id: 'teacher_lesson',
    roleFocus: 'TEACHER',
    label: '45-Min Lesson Plan',
    taskType: 'lesson_plan',
    audience: 'Students',
    length: 'standard',
    topic: 'Interactive Concept Mastery & Guided Practice',
    directives:
      'Include measurable learning objectives, a 5-minute warm-up hook, step-by-step teacher modeling, tiered group activities (Foundation/Core/Extension), and a 3-question exit ticket.',
  },
  {
    id: 'teacher_rubric',
    roleFocus: 'TEACHER',
    label: 'Analytic Grading Rubric',
    taskType: 'rubric',
    audience: 'Students',
    length: 'standard',
    topic: 'Project & Essay Evaluation Rubric',
    directives:
      'Output a clean Markdown table with 4 criteria (Conceptual Accuracy, Evidence & Reasoning, Structure & Clarity, Originality) across Exemplary (4), Proficient (3), Developing (2), and Emerging (1).',
  },
  {
    id: 'teacher_quiz',
    roleFocus: 'TEACHER',
    label: 'Auto-Graded Class Quiz',
    taskType: 'quiz',
    audience: 'Students',
    length: 'standard',
    topic: 'Formative Unit Check-In Quiz',
    directives:
      'Create balanced recall and application questions with 4 distinct options each, clear explanations for review, and 2 points per question.',
  },
];

function deriveTutorLevel(className?: string): string {
  const clean = (className || '').toUpperCase();
  if (/(S4|S5|S6|10|11|12|UPPER)/.test(clean)) return 'Upper Secondary (S4-S6)';
  if (/(P1|P2|P3|P4|P5|P6|PRIMARY)/.test(clean)) return 'Primary Foundation';
  return 'Lower Secondary (S1-S3)';
}

function isAssessmentTask(task: StaffTaskType): boolean {
  return task === 'quiz' || task === 'exam' || task === 'assessment_rubric';
}

export const AIStudioView: React.FC<
  ModuleContextProps & {
    creations: AIStudioCreation[];
    classes: SchoolClass[];
    driveResources?: DriveResource[];
    aiPrivilege?: AIPrivilegeRule | null;
    permissions?: EffectivePermissions;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  creations,
  classes,
  driveResources = [],
  aiPrivilege = null,
  permissions,
}) => {
  const isAdmin = user.role === 'ADMINISTRATOR';
  const isStaff = user.role === 'TEACHER' || isAdmin;
  const isActiveStatus = user.status === 'ACTIVE';
  const isBlocked = aiPrivilege?.priorityTier === 'BLOCKED';
  const canRunAi = isActiveStatus && !isBlocked;
  const allowTutor = aiPrivilege?.allowTutor !== false;
  const allowDiagramSvg = aiPrivilege?.allowDiagramSvg !== false;
  const allowTeacherAssistant = aiPrivilege?.allowTeacherAssistant !== false;
  const allowQuizBuilder = aiPrivilege?.allowQuizBuilder !== false;
  const allowDocExport = aiPrivilege?.allowDocExport !== false;
  const resolvedPriorityTier = aiPrivilege?.priorityTier || (isAdmin ? 'EXECUTIVE' : 'STANDARD');
  const resolvedThinkingTier = aiPrivilege?.thinkingTier || 'MEDIUM';
  const resolvedRpm = aiPrivilege?.maxRequestsPerMinute ?? (isAdmin ? 60 : isStaff ? 45 : 30);
  const roleLabel = isAdmin ? 'Administrator' : user.role === 'TEACHER' ? 'Teacher' : 'Student';
  const userContextLabel = user.className || user.department || 'General Campus';

  const [activeTab, setActiveTab] = useState<StudioTab>(
    user.role === 'STUDENT' || !allowTeacherAssistant ? 'studio_text' : 'teacher_assistant'
  );

  // Top AI Command Bar state
  const [topPrompt, setTopPrompt] = useState('');
  const [topMode, setTopMode] = useState<'TEXT' | 'DIAGRAM_SVG'>('TEXT');
  const [topBusy, setTopBusy] = useState(false);
  const [topResultTitle, setTopResultTitle] = useState('');
  const [topResultText, setTopResultText] = useState('');
  const [topResultSvg, setTopResultSvg] = useState('');
  const [aiHealthBusy, setAiHealthBusy] = useState(false);
  const [aiHealthNote, setAiHealthNote] = useState<string | null>(null);

  // Campus-wide Administrator AI Directives (systemSettings/governance.aiStudioDirectives)
  const [campusDirectives, setCampusDirectives] = useState('');
  const [draftCampusDirectives, setDraftCampusDirectives] = useState('');
  const [showDirectiveEditor, setShowDirectiveEditor] = useState(false);
  const [savingDirectives, setSavingDirectives] = useState(false);

  // Shared Drive/Docs + Device + EduPulse Drive reference material state
  const [attachedFile, setAttachedFile] = useState<PickedDriveFile | null>(null);
  const [attachedImageDataUrl, setAttachedImageDataUrl] = useState('');
  const [lightboxImg, setLightboxImg] = useState<{ src: string; title: string } | null>(null);
  const [selectedEduDriveId, setSelectedEduDriveId] = useState('');
  const [referenceText, setReferenceText] = useState('');
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [loadingDevice, setLoadingDevice] = useState(false);
  const deviceFileInputRef = React.useRef<HTMLInputElement | null>(null);

  // AI Studio (Text & Diagram SVG)
  const [studioTitle, setStudioTitle] = useState('');
  const [studioSubject, setStudioSubject] = useState(
    user.department || (user.role === 'STUDENT' ? 'Mathematics & Sciences' : 'General Curriculum')
  );
  const [studioPrompt, setStudioPrompt] = useState('');
  const [studioDirectives, setStudioDirectives] = useState('');
  const [studioAudience, setStudioAudience] = useState(
    isAdmin ? 'Teachers & Staff' : 'Students'
  );
  const [studioLength, setStudioLength] = useState<OutputLength>('standard');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '1:1' | '3:4'>('16:9');
  const [studioOutput, setStudioOutput] = useState('');
  const [studioSvg, setStudioSvg] = useState('');
  const [studioBusy, setStudioBusy] = useState(false);

  // Socratic AI Tutor (Real-Time Streaming + Web Search Citations + Voice Input & TTS)
  const [tutorSubject, setTutorSubject] = useState(user.department || 'Mathematics');
  const [tutorLevel, setTutorLevel] = useState(deriveTutorLevel(user.className));
  const [tutorMode, setTutorMode] = useState('explain');
  const [tutorUseSearch, setTutorUseSearch] = useState(false);
  const [tutorInput, setTutorInput] = useState('');
  const [tutorMessages, setTutorMessages] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; imageUrl?: string; citations?: AICitation[] }>
  >([]);
  const [tutorBusy, setTutorBusy] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [transcribingVoice, setTranscribingVoice] = useState(false);
  const [playingTtsIdx, setPlayingTtsIdx] = useState<number | null>(null);
  const [loadingTtsIdx, setLoadingTtsIdx] = useState<number | null>(null);
  const tutorAbortRef = React.useRef<AbortController | null>(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const ttsAudioRef = React.useRef<HTMLAudioElement | null>(null);

  // Administrator & Teacher Command Studio + Quiz Review & Publish
  const [staffTask, setStaffTask] = useState<StaffTaskType>(
    isAdmin ? 'custom_directive' : 'lesson_plan'
  );
  const [staffTopic, setStaffTopic] = useState('');
  const [staffDirectives, setStaffDirectives] = useState('');
  const [staffGrade, setStaffGrade] = useState(user.className || (isAdmin ? 'All Campus' : 'S2'));
  const [staffAudience, setStaffAudience] = useState(isAdmin ? 'Teachers & Staff' : 'Students');
  const [staffLength, setStaffLength] = useState<OutputLength>('standard');
  const [staffDuration, setStaffDuration] = useState(45);
  const [staffCount, setStaffCount] = useState(5);
  const [staffText, setStaffText] = useState('');
  const [draftQuiz, setDraftQuiz] = useState<{
    title: string;
    instructions: string;
    rubricSummary?: string;
    questions: QuizQuestion[];
  } | null>(null);
  const [targetClassId, setTargetClassId] = useState(classes[0]?.id || '');
  const [staffBusy, setStaffBusy] = useState(false);
  const [savingToEduDrive, setSavingToEduDrive] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [createdFormQuiz, setCreatedFormQuiz] = useState<GoogleFormSummary | null>(null);

  useEffect(() => {
    if (!targetClassId && classes.length > 0) {
      setTargetClassId(classes[0].id);
    }
  }, [classes, targetClassId]);

  useEffect(() => {
    let cancelled = false;
    const loadDirectives = async () => {
      try {
        const snap = await getDoc(doc(db, 'systemSettings', 'governance'));
        if (!cancelled && snap.exists()) {
          const val = String(snap.data()?.aiStudioDirectives || '').trim();
          setCampusDirectives(val);
          setDraftCampusDirectives(val);
        }
      } catch {
        // Optional governance doc may not exist before first save
      }
    };
    loadDirectives();
    return () => {
      cancelled = true;
      tutorAbortRef.current?.abort();
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
    };
  }, []);

  const selectedTargetClass = useMemo(
    () => classes.find((c) => c.id === targetClassId) || null,
    [classes, targetClassId]
  );

  const visibleEduDriveResources = useMemo(() => {
    if (isAdmin) return driveResources.slice(0, 40);
    return driveResources
      .filter((r) => !targetClassId || r.classId === targetClassId || r.visibility === 'SCHOOL')
      .slice(0, 40);
  }, [driveResources, isAdmin, targetClassId]);

  const tutorStarters =
    user.role === 'STUDENT'
      ? [
          `Explain a key concept from ${user.className || 'my class'} ${tutorSubject} step by step.`,
          `Give me 3 practice problems on ${tutorSubject} without showing answers first.`,
          `Create a quick revision checklist for ${user.className || 'this term'} ${tutorSubject}.`,
        ]
      : [
          `Highlight common student misconceptions in ${user.department || tutorSubject} for ${staffGrade}.`,
          `Suggest Socratic check-in questions to ask before grading ${user.department || tutorSubject}.`,
          `Show a worked parallel example for mixed-ability learners.`,
        ];

  const handleSaveCampusDirectives = async () => {
    if (!isAdmin) return;
    setSavingDirectives(true);
    try {
      const cleanDirectives = draftCampusDirectives.trim().slice(0, 2000);
      await upsertGovernanceSettings(user, { aiStudioDirectives: cleanDirectives });
      setCampusDirectives(cleanDirectives);
      setShowDirectiveEditor(false);
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'UPDATE_AI_DIRECTIVES',
        targetCollection: 'systemSettings',
        targetId: 'governance',
        details: cleanDirectives
          ? `Updated campus-wide AI Studio directives (${cleanDirectives.length} chars)`
          : 'Cleared campus-wide AI Studio directives',
      });
      notify(
        cleanDirectives
          ? 'Campus Administrator AI Directives saved and enforced across AI Studio.'
          : 'Campus AI Directives cleared.',
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save Administrator AI Directives.', 'error');
    } finally {
      setSavingDirectives(false);
    }
  };

  const handleAttachEduDriveResource = (resourceId: string) => {
    setSelectedEduDriveId(resourceId);
    const res = driveResources.find((r) => r.id === resourceId);
    if (!res) return;
    const snippet = [
      `[Hope Drive Source: ${res.title} (${res.fileType}${res.className ? ` · ${res.className}` : ''})]`,
      res.summaryNotes || '',
    ]
      .filter(Boolean)
      .join('\n');
    setReferenceText((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
    if (!staffTopic && activeTab === 'teacher_assistant') {
      setStaffTopic(res.title);
    }
    if (!studioTitle && (activeTab === 'studio_text' || activeTab === 'studio_diagram')) {
      setStudioTitle(res.title);
    }
    notify(`Loaded "${res.title}" from Hope Drive into AI source context.`, 'success');
  };

  const handleCopyText = async (text: string, key: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
      notify('Copied to clipboard.', 'success');
    } catch {
      notify('Clipboard access unavailable in this browser.', 'error');
    }
  };

  const handleSaveOutputToEduDrive = async (title: string, bodyText: string) => {
    if (!isStaff || !bodyText.trim()) return;
    setSavingToEduDrive(true);
    try {
      const targetClass = selectedTargetClass || classes[0];
      const resolvedClassId = targetClass?.id || 'campus_general';
      const resolvedClassName = targetClass?.name || (isAdmin ? 'All Campus' : 'General');
      const sizeKb = Math.max(1, Math.round(new Blob([bodyText]).size / 1024));
      await createRecord('driveResources', {
        folderId: 'root',
        classId: resolvedClassId,
        className: resolvedClassName,
        title: (title || 'AI Studio Resource').slice(0, 155),
        fileType: 'DOC',
        sizeLabel: `${sizeKb} KB`,
        summaryNotes: bodyText.slice(0, 4900),
        visibility: targetClass ? 'CLASS' : 'SCHOOL',
        ownerId: user.uid,
        ownerName: user.displayName,
      });
      notify(`Saved "${(title || 'AI Studio Resource').slice(0, 60)}" to Hope Drive!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save to Hope Drive.', 'error');
    } finally {
      setSavingToEduDrive(false);
    }
  };

  const handlePickDriveFile = async () => {
    setLoadingDrive(true);
    try {
      const picked = await openGoogleDrivePicker('all');
      if (picked) {
        setAttachedFile(picked);
        if (picked.mimeType === 'application/vnd.google-apps.document') {
          try {
            const docData = await readGoogleDocPlainText(picked.id);
            setReferenceText(docData.text);
            if (!studioTitle) setStudioTitle(docData.title);
            notify(`Imported Google Doc "${docData.title}" into AI Studio context.`, 'success');
          } catch (docErr: unknown) {
            if (docErr instanceof Error && docErr.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('docs_forms');
              const docData = await readGoogleDocPlainText(picked.id);
              setReferenceText(docData.text);
              if (!studioTitle) setStudioTitle(docData.title);
              notify(`Imported Google Doc "${docData.title}" into AI Studio context.`, 'success');
            } else {
              throw docErr;
            }
          }
        } else {
          notify(`Attached Drive file "${picked.name}".`, 'success');
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to open Google Drive Picker.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes('picker_drive');
          notify('Google Drive Picker connected. Click Import from Google Drive / Docs again.', 'info');
        } catch (e: unknown) {
          notify(e instanceof Error ? e.message : 'Workspace connect cancelled.', 'error');
        }
      } else {
        notify(msg, 'error');
      }
    } finally {
      setLoadingDrive(false);
    }
  };

  const processAttachedReferenceFile = async (file: File) => {
    setLoadingDevice(true);
    try {
      const processed = await processDeviceFile(file, {
        preferDriveWhenLarge: true,
        maxTextChars: 12000,
      });
      setAttachedFile({
        id: processed.driveFileId || `device_${Date.now()}`,
        name: processed.name,
        mimeType: processed.mimeType,
        url: processed.url || '',
      });
      const rawInlineImg =
        processed.dataUrl?.startsWith('data:image/')
          ? processed.dataUrl
          : processed.url?.startsWith('data:image/')
          ? processed.url
          : '';
      if (rawInlineImg) {
        const compactImg = await optimizeScanImageDataUrl(rawInlineImg, { maxDim: 960, quality: 0.72 });
        setAttachedImageDataUrl(compactImg);
      } else if (processed.mimeType && !processed.mimeType.startsWith('image/')) {
        setAttachedImageDataUrl('');
      }
      if (processed.textContent) {
        setReferenceText((prev) =>
          prev.trim()
            ? `${prev.trim()}\n\n[Device File: ${processed.name}]\n${processed.textContent}`
            : `[Device File: ${processed.name}]\n${processed.textContent}`
        );
        if (!studioTitle) setStudioTitle(processed.name.replace(/\.[^.]+$/, ''));
        if (!staffTopic && activeTab === 'teacher_assistant') {
          setStaffTopic(processed.name.replace(/\.[^.]+$/, ''));
        }
        notify(`Loaded "${processed.name}" from your device into AI reference context.`, 'success');
      } else {
        notify(
          rawInlineImg
            ? `Attached optimized image "${processed.name}" for fast multimodal Gemini scan.`
            : processed.driveFileId
            ? `Uploaded "${processed.name}" to Google Drive and attached to AI Studio.`
            : `Attached "${processed.name}" (${processed.sizeLabel}) from your device.`,
          'success'
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to attach file from device.';
      if (msg.includes('Connect Google Drive')) {
        try {
          await connectWorkspaceScopes('picker_drive');
          const processed = await processDeviceFile(file, { preferDriveWhenLarge: true, maxTextChars: 12000 });
          setAttachedFile({
            id: processed.driveFileId || `device_${Date.now()}`,
            name: processed.name,
            mimeType: processed.mimeType,
            url: processed.url || '',
          });
          notify(`Uploaded "${processed.name}" to Google Drive.`, 'success');
          return;
        } catch (connErr: unknown) {
          notify(connErr instanceof Error ? connErr.message : msg, 'error');
          return;
        }
      }
      notify(msg, 'error');
    } finally {
      setLoadingDevice(false);
    }
  };

  const handleUploadDeviceReference = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processAttachedReferenceFile(file);
  };

  const handlePasteImageAttachment = async (e: React.ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const fileItem = Array.from(e.clipboardData?.items || []).find((it) => it.kind === 'file');
    if (!fileItem) return;
    const raw = fileItem.getAsFile();
    if (!raw || !raw.type.startsWith('image/')) return;
    e.preventDefault();
    const named = new File([raw], `pasted-image-${Date.now()}.png`, { type: raw.type || 'image/png' });
    await processAttachedReferenceFile(named);
  };

  const handleRunTopBar = async (e?: React.FormEvent, overridePrompt?: string, overrideMode?: 'TEXT' | 'DIAGRAM_SVG') => {
    if (e) e.preventDefault();
    const promptVal = (overridePrompt ?? topPrompt).trim();
    const modeVal = overrideMode ?? topMode;
    if (!canRunAi) {
      notify(
        isBlocked
          ? 'Your email AI Studio access is currently suspended by Admin AI Privilege Matrix.'
          : `AI Studio requires ACTIVE account status (current: ${user.status}).`,
        'error'
      );
      return;
    }
    if (modeVal === 'DIAGRAM_SVG' && !allowDiagramSvg) {
      notify('SVG Diagram generation is disabled for your email in the Admin AI Privilege Matrix.', 'error');
      return;
    }
    if (!promptVal) {
      notify('Enter a quick command or pick a preset above.', 'error');
      return;
    }
    setTopBusy(true);
    try {
      const res = await callServerAI<{ title: string; outputText: string; svgMarkup: string }>(
        '/api/ai/studio',
        {
          mode: modeVal,
          title: promptVal.slice(0, 72),
          subject: studioSubject,
          prompt: promptVal,
          referenceText,
          aspectRatio: '16:9',
          targetClassName: selectedTargetClass?.name || user.className || '',
          targetAudience: isAdmin ? 'Teachers & Staff' : 'Students',
          outputLength: 'concise',
          ...(attachedImageDataUrl ? { imageDataUrl: attachedImageDataUrl } : {}),
        },
        {
          suppressGlobalVideo: true,
          cacheTtlMs: attachedImageDataUrl ? 0 : 45_000,
        }
      );
      const cleanTitle = res.title || promptVal.slice(0, 72);
      setTopResultTitle(cleanTitle);
      setTopResultText(res.outputText || '');
      setTopResultSvg(res.svgMarkup || '');
      try {
        await createRecord('aiStudioCreations', {
          ownerId: user.uid,
          ownerRole: user.role,
          mode: modeVal,
          title: cleanTitle.slice(0, 140),
          prompt: promptVal.slice(0, 1800),
          outputText: (res.outputText || '').slice(0, 14000),
          ...(res.svgMarkup ? { svgMarkup: res.svgMarkup.slice(0, 29000) } : {}),
        });
      } catch {
        // Non-blocking history save
      }
      notify('Top AI Command Bar response ready.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Top AI Command Bar failed.', 'error');
    } finally {
      setTopBusy(false);
    }
  };

  const handleRunStudio = async (mode: 'TEXT' | 'DIAGRAM_SVG') => {
    if (!canRunAi) {
      notify(
        isBlocked
          ? 'Your email AI access is currently blocked in the Admin AI Privilege Matrix.'
          : `AI Studio requires ACTIVE account status (current: ${user.status}).`,
        'error'
      );
      return;
    }
    if (mode === 'DIAGRAM_SVG' && !allowDiagramSvg) {
      notify('SVG Diagram generation is disabled for your email policy tier.', 'error');
      return;
    }
    if (!studioPrompt.trim()) {
      notify('Enter a prompt describing what AI Studio should generate.', 'error');
      return;
    }
    setStudioBusy(true);
    try {
      const res = await callServerAI<{ title: string; outputText: string; svgMarkup: string }>(
        '/api/ai/studio',
        {
          mode,
          title: studioTitle,
          subject: studioSubject,
          prompt: studioPrompt,
          referenceText,
          aspectRatio,
          customDirectives: studioDirectives,
          targetClassName: selectedTargetClass?.name || user.className || '',
          targetAudience: studioAudience,
          outputLength: studioLength,
          ...(attachedImageDataUrl ? { imageDataUrl: attachedImageDataUrl } : {}),
        }
      );
      const resolvedTitle = res.title || studioTitle || 'AI Studio Creation';
      setStudioTitle(resolvedTitle);
      setStudioOutput(res.outputText || '');
      setStudioSvg(res.svgMarkup || '');

      try {
        await createRecord('aiStudioCreations', {
          ownerId: user.uid,
          ownerRole: user.role,
          mode,
          title: (resolvedTitle || studioPrompt).slice(0, 140),
          prompt: [studioPrompt, studioDirectives].filter(Boolean).join(' | ').slice(0, 1800),
          outputText: (res.outputText || '').slice(0, 14000),
          ...(res.svgMarkup ? { svgMarkup: res.svgMarkup.slice(0, 29000) } : {}),
        });
      } catch {
        // Non-blocking: display generated output even if library persistence has a transient error
      }
      notify(
        `Generated ${mode === 'DIAGRAM_SVG' ? 'educational visual diagram' : 'structured document'}!`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Studio generation failed.', 'error');
    } finally {
      setStudioBusy(false);
    }
  };

  const handleExportToGoogleDocs = (title: string, bodyText: string) => {
    if (!bodyText.trim()) return;
    askConfirm({
      title: 'Export to Google Docs',
      description: `Create a new Google Doc titled "${title || 'EduPulse Notes'}" inside your Google Drive?`,
      confirmLabel: 'Create Google Doc',
      onConfirm: async () => {
        try {
          const created = await exportToGoogleDoc({
            title: title || 'EduPulse Notes',
            bodyText,
          });
          notify(`Created Google Doc "${created.title}".`, 'success');
        } catch (err: unknown) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            try {
              await connectWorkspaceScopes('docs_forms');
              const created = await exportToGoogleDoc({
                title: title || 'EduPulse Notes',
                bodyText,
              });
              notify(`Created Google Doc "${created.title}".`, 'success');
            } catch (e: unknown) {
              notify(e instanceof Error ? e.message : 'Google Docs export cancelled.', 'error');
            }
          } else {
            notify(err instanceof Error ? err.message : 'Export failed.', 'error');
          }
        }
      },
    });
  };

  const handleUploadToDrive = (name: string, content: string, mimeType: string) => {
    askConfirm({
      title: 'Upload Asset to Google Drive',
      description: `Upload "${name}" directly to your Google Drive?`,
      confirmLabel: 'Upload to Drive',
      onConfirm: async () => {
        try {
          const uploaded = await uploadToGoogleDrive({ name, content, mimeType });
          notify(`Uploaded "${uploaded.name}" to Google Drive.`, 'success');
        } catch (err: unknown) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            try {
              await connectWorkspaceScopes('picker_drive');
              const uploaded = await uploadToGoogleDrive({ name, content, mimeType });
              notify(`Uploaded "${uploaded.name}" to Google Drive.`, 'success');
            } catch (e: unknown) {
              notify(e instanceof Error ? e.message : 'Drive upload cancelled.', 'error');
            }
          } else {
            notify(err instanceof Error ? err.message : 'Drive upload failed.', 'error');
          }
        }
      },
    });
  };

  const handleStopTutor = () => {
    tutorAbortRef.current?.abort();
    tutorAbortRef.current = null;
    setTutorBusy(false);
  };

  const handleToggleVoiceRecord = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      notify('Voice recording is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidates.find((c) => MediaRecorder.isTypeSupported(c)) || ''
          : '';
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);
      const effectiveMime = (recorder.mimeType || supportedMime || 'audio/mp4').split(';')[0];
      audioChunksRef.current = [];
      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) audioChunksRef.current.push(evt.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const audioBlob = new Blob(audioChunksRef.current, { type: effectiveMime });
        if (audioBlob.size < 250) {
          notify('Recording too short. Hold and speak clearly, then tap Stop.', 'info');
          return;
        }
        setTranscribingVoice(true);
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read audio recording.'));
            reader.readAsDataURL(audioBlob);
          });
          const res = await callServerAI<{ text?: string }>('/api/ai/voice', {
            action: 'transcribe',
            audioDataUrl: dataUrl,
            mimeType: effectiveMime,
          });
          if (res.text) {
            setTutorInput((prev) => (prev.trim() ? `${prev.trim()} ${res.text}` : res.text || ''));
            notify('Voice question transcribed.', 'success');
          } else {
            notify('No speech detected in recording.', 'info');
          }
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Voice transcription failed.', 'error');
        } finally {
          setTranscribingVoice(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Microphone permission denied.', 'error');
    }
  };

  const handleSpeakMessage = async (msgIdx: number, text: string) => {
    if (playingTtsIdx === msgIdx && ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
      setPlayingTtsIdx(null);
      return;
    }
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
      setPlayingTtsIdx(null);
    }
    setLoadingTtsIdx(msgIdx);
    try {
      const res = await callServerAI<{ audioBase64?: string; mimeType?: string }>('/api/ai/voice', {
        action: 'tts',
        text,
      });
      if (!res.audioBase64) throw new Error('Audio unavailable.');
      const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`);
      ttsAudioRef.current = audio;
      setPlayingTtsIdx(msgIdx);
      audio.onended = () => {
        setPlayingTtsIdx(null);
        ttsAudioRef.current = null;
      };
      audio.onerror = () => {
        setPlayingTtsIdx(null);
        ttsAudioRef.current = null;
      };
      await audio.play();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Read-aloud speech unavailable.', 'error');
      setPlayingTtsIdx(null);
    } finally {
      setLoadingTtsIdx(null);
    }
  };

  const handleSendTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRunAi || !allowTutor) {
      notify(
        !allowTutor
          ? 'Socratic Tutor access is disabled for your email in the AI Privilege Matrix.'
          : `AI Tutor requires ACTIVE account status (current: ${user.status}).`,
        'error'
      );
      return;
    }
    if (!tutorInput.trim() && !attachedImageDataUrl) return;
    const question = tutorInput.trim() || 'Explain and analyze this attached study image step by step.';
    const currentImage = attachedImageDataUrl;
    setTutorInput('');
    const userMsg = {
      role: 'user' as const,
      text: question,
      ...(currentImage ? { imageUrl: currentImage } : {}),
    };
    const priorHistory = [...tutorMessages, userMsg];
    const assistantIndex = priorHistory.length;
    setTutorMessages([...priorHistory, { role: 'assistant', text: '', citations: [] }]);
    setTutorBusy(true);

    const controller = new AbortController();
    tutorAbortRef.current = controller;

    try {
      await callServerAIStream(
        '/api/ai/tutor-stream',
        {
          prompt: question,
          subject: tutorSubject,
          level: tutorLevel,
          mode: tutorMode,
          useSearch: tutorUseSearch,
          materialContext: referenceText,
          history: priorHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          ...(currentImage ? { imageDataUrl: currentImage } : {}),
        },
        {
          signal: controller.signal,
          onDelta: (chunkText) => {
            setTutorMessages((prev) =>
              prev.map((m, idx) =>
                idx === assistantIndex ? { ...m, text: m.text + chunkText } : m
              )
            );
          },
          onCitations: (citations) => {
            setTutorMessages((prev) =>
              prev.map((m, idx) => (idx === assistantIndex ? { ...m, citations } : m))
            );
          },
        }
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        notify('Tutor response stopped.', 'info');
      } else {
        notify(err instanceof Error ? err.message : 'AI Tutor failed to respond.', 'error');
        setTutorMessages((prev) =>
          prev.filter((m, idx) => !(idx === assistantIndex && !m.text.trim()))
        );
      }
    } finally {
      tutorAbortRef.current = null;
      setTutorBusy(false);
    }
  };

  const handleRunStaffAssistant = async () => {
    if (!canRunAi || !isStaff || !allowTeacherAssistant) {
      notify(
        !allowTeacherAssistant
          ? 'Teacher/Admin Command Studio is disabled for your email in the AI Privilege Matrix.'
          : 'Command Studio requires an ACTIVE Teacher or Administrator account.',
        'error'
      );
      return;
    }
    if (isAssessmentTask(staffTask) && !allowQuizBuilder) {
      notify('Quiz & Assessment AI Builder is disabled for your email in the AI Privilege Matrix.', 'error');
      return;
    }
    if (!staffTopic.trim() && !staffDirectives.trim() && !referenceText.trim()) {
      notify('Enter a topic, exact instructions, or attach source material.', 'error');
      return;
    }
    setStaffBusy(true);
    try {
      const resolvedClassLabel = selectedTargetClass?.name || staffGrade || 'Campus-Wide';
      if (isAssessmentTask(staffTask)) {
        const res = await callServerAI<{
          draft: {
            title: string;
            instructions: string;
            rubricSummary?: string;
            questions: QuizQuestion[];
          };
        }>('/api/ai/teacher', {
          taskType: staffTask,
          topic: staffTopic || staffDirectives.slice(0, 120),
          gradeLevel: staffGrade,
          targetClassName: resolvedClassLabel,
          targetAudience: staffAudience,
          outputLength: staffLength,
          questionCount: staffCount,
          sourceMaterial: referenceText,
          customDirectives: staffDirectives,
        });
        const safeQuestions = Array.isArray(res?.draft?.questions)
          ? res.draft.questions.map((q) => ({
              ...q,
              options: Array.isArray(q.options) && q.options.length > 0 ? q.options : ['True', 'False'],
              points: Number(q.points) > 0 ? Number(q.points) : 2,
            }))
          : [];
        if (safeQuestions.length === 0) {
          throw new Error('AI did not return valid questions. Please refine your prompt and try again.');
        }
        const normalizedDraft = {
          title: res.draft?.title || staffTopic || 'AI Assessment Draft',
          instructions: res.draft?.instructions || 'Answer all questions carefully.',
          rubricSummary: res.draft?.rubricSummary || '',
          questions: safeQuestions,
        };
        setDraftQuiz(normalizedDraft);
        setCreatedFormQuiz(null);
        try {
          const previewSummary = safeQuestions
            .map((q, i) => `${i + 1}. ${q.question} [${q.correctAnswer}] (${q.points} pts)`)
            .join('\n');
          await createRecord('aiStudioCreations', {
            ownerId: user.uid,
            ownerRole: user.role,
            mode: 'QUIZ',
            title: normalizedDraft.title.slice(0, 140),
            prompt: [staffTopic, staffDirectives].filter(Boolean).join(' | ').slice(0, 1800) || 'AI Quiz Draft',
            outputText: `${normalizedDraft.instructions}\n\n${previewSummary}`.slice(0, 14000),
          });
        } catch {
          // Non-blocking library persistence
        }
        notify('Generated editable assessment draft. Review all questions before publishing.', 'success');
      } else {
        const res = await callServerAI<{ text: string }>('/api/ai/teacher', {
          taskType: staffTask,
          topic: staffTopic || staffDirectives.slice(0, 120),
          gradeLevel: staffGrade,
          targetClassName: resolvedClassLabel,
          targetAudience: staffAudience,
          outputLength: staffLength,
          durationMinutes: staffDuration,
          sourceMaterial: referenceText,
          customDirectives: staffDirectives,
        });
        const output = res.text || '';
        setDraftQuiz(null);
        setStaffText(output);
        if (output.trim()) {
          try {
            await createRecord('aiStudioCreations', {
              ownerId: user.uid,
              ownerRole: user.role,
              mode: staffTask === 'lesson_plan' ? 'LESSON_PLAN' : 'TEXT',
              title: (staffTopic || `${staffTask.replace(/_/g, ' ')} Draft`).slice(0, 140),
              prompt: [staffTopic, staffDirectives].filter(Boolean).join(' | ').slice(0, 1800) || staffTask,
              outputText: output.slice(0, 14000),
            });
          } catch {
            // Non-blocking library persistence
          }
        }
        notify('Generated output matching your exact instructions and saved to Library.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Command Studio failed.', 'error');
    } finally {
      setStaffBusy(false);
    }
  };

  const handlePublishQuizToClass = async () => {
    if (!draftQuiz || !targetClassId) {
      notify('Select a target class first.', 'error');
      return;
    }
    const cls = classes.find((c) => c.id === targetClassId);
    const totalPoints = draftQuiz.questions.reduce((acc, q) => acc + (Number(q.points) || 1), 0) || 10;
    try {
      await createRecord('assessments', {
        classId: targetClassId,
        className: cls?.name || 'Class',
        teacherId: user.uid,
        title: draftQuiz.title || staffTopic || 'AI-Assisted Quiz',
        ...(draftQuiz.instructions ? { description: draftQuiz.instructions.slice(0, 1900) } : {}),
        ...(draftQuiz.rubricSummary ? { rubricSummary: draftQuiz.rubricSummary.slice(0, 1900) } : {}),
        type: staffTask === 'exam' ? 'EXAM' : 'QUIZ',
        scheduledDate: todayIso(),
        durationMinutes: Math.max(10, Number(staffDuration) || 30),
        maxScore: totalPoints,
        questions: draftQuiz.questions.map((q) => ({
          ...q,
          options: Array.isArray(q.options) && q.options.length > 0 ? q.options : ['True', 'False'],
        })),
        published: true,
        resultsApproved: false,
      });
      setDraftQuiz(null);
      notify(`Assessment published to ${cls?.name || 'selected class'}!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to publish assessment.', 'error');
    }
  };

  const handleExportQuizToGoogleForm = () => {
    if (!draftQuiz) return;
    askConfirm({
      title: 'Create Google Form Quiz',
      description: `Export "${draftQuiz.title}" (${draftQuiz.questions.length} graded questions) to a live Google Forms quiz?`,
      confirmLabel: 'Create Google Form',
      onConfirm: async () => {
        try {
          const runCreate = () =>
            createGoogleFormQuiz({
              title: draftQuiz.title || 'EduPulse Quiz',
              description: draftQuiz.instructions || 'Generated via EduPulse AI Studio',
              questions: draftQuiz.questions,
            });
          let form: GoogleFormSummary;
          try {
            form = await runCreate();
          } catch (err: unknown) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('docs_forms');
              form = await runCreate();
            } else {
              throw err;
            }
          }
          setCreatedFormQuiz(form);
          notify(`Created Google Form quiz "${form.title}"!`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to create Google Form quiz.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Pinned Top AI Command Bar & Per-Email Priority Status */}
      <div className="glass-card border border-blue-200/70 p-4 dark:border-blue-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Zap className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span>Quick AI Studio Command Bar</span>
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
              {user.email}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span
              className={`rounded-lg px-2 py-0.5 font-bold ${
                isBlocked
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : resolvedPriorityTier === 'EXECUTIVE' || resolvedPriorityTier === 'PRIORITY'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
              }`}
            >
              Tier: {resolvedPriorityTier}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Reasoning: {resolvedThinkingTier} · Quota: {resolvedRpm}/min
            </span>
            {permissions?.matchedSchool?.name && (
              <span className="text-slate-500 dark:text-slate-400">
                · {permissions.matchedSchool.name}
              </span>
            )}
            <button
              type="button"
              disabled={aiHealthBusy}
              onClick={async () => {
                setAiHealthBusy(true);
                try {
                  const diag = await testServerAIDiagnostics();
                  setAiHealthNote(`${diag.model} · ${diag.latencyMs}ms OK`);
                  notify(`Live Gemini engine ready (${diag.latencyMs}ms).`, 'success');
                } catch (err: unknown) {
                  const msg = err instanceof Error ? err.message : 'Diagnostics failed.';
                  setAiHealthNote(msg);
                  notify(msg, 'error');
                } finally {
                  setAiHealthBusy(false);
                }
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {aiHealthBusy ? 'Checking AI...' : aiHealthNote || 'Run AI Diagnostics'}
            </button>
          </div>
        </div>

        <form onSubmit={(e) => handleRunTopBar(e)} className="flex flex-wrap gap-2 text-xs">
          <input
            value={topPrompt}
            onChange={(e) => setTopPrompt(e.target.value)}
            disabled={!canRunAi}
            placeholder={
              isBlocked
                ? 'AI access suspended for this email in Admin Governance...'
                : 'Ask Gemini anything quickly (summarize notes, draft 3 questions, explain concept, or sketch a diagram)...'
            }
            className="glass-input min-w-[220px] flex-1 rounded-xl px-3.5 py-2.5 text-slate-900 dark:text-white"
          />
          <select
            value={topMode}
            onChange={(e) => setTopMode(e.target.value as 'TEXT' | 'DIAGRAM_SVG')}
            className="glass-input rounded-xl px-3 py-2 text-slate-800 dark:text-slate-200"
          >
            <option value="TEXT">Text / Guide</option>
            {allowDiagramSvg && <option value="DIAGRAM_SVG">SVG Diagram</option>}
          </select>
          <button
            type="submit"
            disabled={!canRunAi || topBusy || !topPrompt.trim()}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{topBusy ? 'Running...' : 'Run AI'}</span>
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="font-semibold text-slate-500 dark:text-slate-400">Instant Commands:</span>
          <button
            type="button"
            disabled={!canRunAi || topBusy}
            onClick={() => {
              const p = referenceText.trim()
                ? 'Summarize the attached reference notes into 5 concise key takeaways and 2 study checks.'
                : `Summarize core principles of ${studioSubject} into 5 memorable exam checkpoints.`;
              setTopPrompt(p);
              setTopMode('TEXT');
              handleRunTopBar(undefined, p, 'TEXT');
            }}
            className="glass-input rounded-lg px-2.5 py-1 font-semibold text-slate-700 hover:brightness-95 disabled:opacity-50 dark:text-slate-200"
          >
            Summarize Notes
          </button>
          <button
            type="button"
            disabled={!canRunAi || topBusy}
            onClick={() => {
              const p = `Write 3 short formative check-in questions with brief answers for ${studioSubject} (${userContextLabel}).`;
              setTopPrompt(p);
              setTopMode('TEXT');
              handleRunTopBar(undefined, p, 'TEXT');
            }}
            className="glass-input rounded-lg px-2.5 py-1 font-semibold text-slate-700 hover:brightness-95 disabled:opacity-50 dark:text-slate-200"
          >
            3 Practice Questions
          </button>
          {allowDiagramSvg && (
            <button
              type="button"
              disabled={!canRunAi || topBusy}
              onClick={() => {
                const p = `Create a clean labeled educational concept diagram for ${studioSubject}.`;
                setTopPrompt(p);
                setTopMode('DIAGRAM_SVG');
                handleRunTopBar(undefined, p, 'DIAGRAM_SVG');
              }}
              className="glass-input rounded-lg px-2.5 py-1 font-semibold text-slate-700 hover:brightness-95 disabled:opacity-50 dark:text-slate-200"
            >
              Quick Concept Diagram
            </button>
          )}
          <span className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">
            Access:{' '}
            {[
              allowTutor ? 'Tutor' : null,
              allowDiagramSvg ? 'Diagrams' : null,
              isStaff && allowTeacherAssistant ? 'Staff Studio' : null,
              isStaff && allowQuizBuilder ? 'Quiz Builder' : null,
              allowDocExport ? 'Docs Export' : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Restricted'}
          </span>
        </div>

        {topBusy && (
          <div className="mt-3 space-y-1.5 rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-200">
            <span className="font-medium">Scanning context &amp; generating quick answer...</span>
            <div className="scan-sweep-bar h-1.5 w-full bg-blue-100 dark:bg-slate-800" />
          </div>
        )}

        {(topResultText || topResultSvg) && (
          <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-white/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-slate-900 dark:text-white">{topResultTitle || 'Quick AI Result'}</strong>
              <div className="flex flex-wrap gap-2">
                {topResultText && (
                  <button
                    type="button"
                    onClick={() => handleCopyText(topResultText, 'topbar')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <ClipboardCopy className="h-3 w-3" />
                    <span>{copiedId === 'topbar' ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
                {isStaff && topResultText && (
                  <button
                    type="button"
                    disabled={savingToEduDrive}
                    onClick={() => handleSaveOutputToEduDrive(topResultTitle || 'Quick AI Guide', topResultText)}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                  >
                    <HardDriveUpload className="h-3 w-3" />
                    <span>Save to Drive</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setStudioTitle(topResultTitle);
                    setStudioOutput(topResultText);
                    setStudioSvg(topResultSvg);
                    setActiveTab(topResultSvg ? 'studio_diagram' : 'studio_text');
                  }}
                  className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  Open in Full Studio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTopResultText('');
                    setTopResultSvg('');
                  }}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              </div>
            </div>
            {topResultSvg && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(topResultSvg)}`}
                  alt="Generated Educational Diagram"
                  className="max-h-96 w-full object-contain"
                />
              </div>
            )}
            {topResultText && (
              <div className="max-h-44 overflow-y-auto whitespace-pre-wrap text-slate-700 dark:text-slate-200">
                {topResultText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Header, Active Status Strip & Workspace Source Bar */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <MemphisIllustration
            scene="teaching"
            className="hidden h-20 w-32 shrink-0 md:block"
            imgClassName="h-full w-full object-cover"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {isStaff ? 'AI Command Studio & Assistant' : 'Multimodal AI Studio & Assistant'}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Status:{' '}
                <strong className={isActiveStatus ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                  {user.status}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>Role: {roleLabel}</span>
              <span aria-hidden="true">·</span>
              <span>Context: {userContextLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                {user.role === 'STUDENT'
                  ? 'Academic Integrity Tutor & Revision Guides'
                  : user.role === 'TEACHER'
                  ? 'Follows Teacher Directives · Lesson, Rubric & Quiz Studio'
                  : 'Follows Administrator Mandates · Executive & Campus Studio'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={deviceFileInputRef}
            type="file"
            accept=".txt,.md,.csv,.tsv,.xlsx,.xls,.xlsm,.ods,.json,.form.json,.pdf,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.ts,.tsx,.py"
            onChange={handleUploadDeviceReference}
            className="hidden"
          />
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowDirectiveEditor((prev) => !prev)}
              className="glass-input inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:brightness-95 dark:text-slate-200 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{showDirectiveEditor ? 'Hide Campus Mandate' : 'Admin AI Mandates'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={loadingDevice}
            onClick={() => deviceFileInputRef.current?.click()}
            className="glass-input inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:brightness-95 disabled:opacity-50 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{loadingDevice ? 'Reading File...' : 'Upload File / Image'}</span>
          </button>
          <button
            type="button"
            disabled={loadingDrive}
            onClick={handlePickDriveFile}
            className="glass-input inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:brightness-95 disabled:opacity-50 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <FolderOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>{loadingDrive ? 'Opening Picker...' : 'Import from Google Drive / Docs'}</span>
          </button>
          {attachedImageDataUrl && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs dark:border-emerald-800/50 dark:bg-emerald-950/30">
              <button
                type="button"
                onClick={() =>
                  setLightboxImg({ src: attachedImageDataUrl, title: attachedFile?.name || 'Attached Image' })
                }
                className="group relative h-8 w-10 overflow-hidden rounded-lg border border-slate-200 bg-white"
                title="Preview attached image"
              >
                <img src={attachedImageDataUrl} alt="Attached AI context" className="h-full w-full object-cover" />
                {(topBusy || studioBusy || tutorBusy) && <span aria-hidden="true" className="scan-beam-line" />}
                <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100">
                  <ZoomIn className="h-3 w-3 text-white" />
                </span>
              </button>
              <span className="max-w-[140px] truncate font-semibold text-emerald-800 dark:text-emerald-300">
                {attachedFile?.name || 'Image Context'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAttachedImageDataUrl('');
                  setAttachedFile(null);
                }}
                aria-label="Remove attached image"
                className="rounded p-0.5 text-slate-500 hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {attachedFile && !attachedImageDataUrl && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Attached: {attachedFile.name}
            </span>
          )}
        </div>
      </div>

      {/* Campus Administrator Mandate Editor (Admin) or Active Notice (Teachers/Students) */}
      {isAdmin && showDirectiveEditor && (
        <div className="glass-card space-y-3 border border-emerald-300/60 p-5 dark:border-emerald-700/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Campus-Wide Administrator AI Directives
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Rules saved here are automatically enforced across every Teacher, Student, and Staff AI Studio generation.
              </p>
            </div>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {draftCampusDirectives.length}/2000 chars
            </span>
          </div>
          <textarea
            rows={3}
            maxLength={2000}
            value={draftCampusDirectives}
            onChange={(e) => setDraftCampusDirectives(e.target.value)}
            placeholder="Example: Align all S1-S6 materials with the Rwanda REB competency curriculum, use British English spelling, include EduPulse Inter-School academic integrity values where appropriate, and include clear step-by-step worked examples."
            className="glass-input w-full rounded-xl p-3 text-xs text-slate-900 dark:text-white"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDraftCampusDirectives(campusDirectives);
                setShowDirectiveEditor(false);
              }}
              className="glass-input rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingDirectives}
              onClick={handleSaveCampusDirectives}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{savingDirectives ? 'Saving...' : 'Save & Enforce Directives'}</span>
            </button>
          </div>
        </div>
      )}

      {campusDirectives && !showDirectiveEditor && (
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 border border-emerald-300/50 px-4 py-3 text-xs dark:border-emerald-700/40">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <span className="font-semibold text-slate-900 dark:text-white">
                Active Administrator AI Directives:{' '}
              </span>
              <span className="text-slate-600 dark:text-slate-300">{campusDirectives}</span>
            </div>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowDirectiveEditor(true)}
              className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400 whitespace-nowrap"
            >
              Edit Mandate
            </button>
          )}
        </div>
      )}

      {(!isActiveStatus || isBlocked) && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs font-medium text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            {isBlocked
              ? `AI Studio access for ${user.email} is currently set to BLOCKED in the Administrator AI Privilege Matrix.`
              : `AI tools are locked because your EduPulse account status is ${user.status}. Contact an Administrator to activate AI access.`}
          </span>
        </div>
      )}

      {/* Mode Switch Tabs */}
      <div className="flex flex-wrap gap-2">
        {isStaff && allowTeacherAssistant && (
          <button
            type="button"
            onClick={() => setActiveTab('teacher_assistant')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              activeTab === 'teacher_assistant'
                ? `${palette.primaryBg} border-transparent text-white`
                : 'glass-card border-slate-200 text-slate-700 dark:border-slate-800 dark:text-slate-300'
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>{isAdmin ? 'Admin & Teacher Command Studio' : 'Teacher AI Command Studio'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('studio_text')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
            activeTab === 'studio_text'
              ? `${palette.primaryBg} border-transparent text-white`
              : 'glass-card border-slate-200 text-slate-700 dark:border-slate-800 dark:text-slate-300'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>{user.role === 'STUDENT' ? 'Study Guide Studio' : 'AI Text & Docs Studio'}</span>
        </button>
        {allowDiagramSvg && (
          <button
            type="button"
            onClick={() => setActiveTab('studio_diagram')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              activeTab === 'studio_diagram'
                ? `${palette.primaryBg} border-transparent text-white`
                : 'glass-card border-slate-200 text-slate-700 dark:border-slate-800 dark:text-slate-300'
            }`}
          >
            <ImageIcon className="h-4 w-4" />
            <span>AI Visual Diagram &amp; Poster Studio</span>
          </button>
        )}
        {allowTutor && (
          <button
            type="button"
            onClick={() => setActiveTab('socratic_tutor')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              activeTab === 'socratic_tutor'
                ? `${palette.primaryBg} border-transparent text-white`
                : 'glass-card border-slate-200 text-slate-700 dark:border-slate-800 dark:text-slate-300'
            }`}
          >
            <BookOpenCheck className="h-4 w-4" />
            <span>{user.role === 'STUDENT' ? 'Socratic AI Tutor' : 'Pedagogy & Concept Tutor'}</span>
          </button>
        )}
      </div>

      {/* 1. Administrator & Teacher Command Studio */}
      {activeTab === 'teacher_assistant' && isStaff && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="glass-card space-y-4 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {isAdmin ? 'Administrator & Teacher Generator' : 'Teacher Command Generator'}
              </h3>
              <span className="font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                {roleLabel}
              </span>
            </div>

            {/* Role-calibrated 1-click presets */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Quick Directives Presets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STAFF_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setStaffTask(preset.taskType);
                      setStaffAudience(preset.audience);
                      setStaffLength(preset.length);
                      setStaffTopic(preset.topic);
                      setStaffDirectives(preset.directives);
                    }}
                    className={`glass-input rounded-lg px-2.5 py-1 text-[11px] font-semibold transition hover:brightness-95 ${
                      preset.roleFocus === user.role
                        ? 'text-slate-800 dark:text-teal-200'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Command Mode</label>
                <select
                  value={staffTask}
                  onChange={(e) => setStaffTask(e.target.value as StaffTaskType)}
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                >
                  <optgroup label="Administrator & Leadership Studio">
                    <option value="custom_directive">Custom Instruction Mode (Follow Verbatim)</option>
                    <option value="policy_memo">Official Policy / Operational Memo</option>
                    <option value="staff_briefing">Faculty &amp; Staff Briefing Agenda</option>
                    <option value="board_report">Executive / Board Report</option>
                    <option value="curriculum_blueprint">Term Curriculum Blueprint</option>
                  </optgroup>
                  <optgroup label="Teacher Classroom & Assessment Studio">
                    <option value="lesson_plan">Structured Lesson Plan</option>
                    <option value="differentiated">Differentiated Tiered Learning Tasks</option>
                    <option value="rubric">Analytic Grading Rubric Table</option>
                    <option value="lab_protocol">STEM Lab Activity &amp; Safety Protocol</option>
                    <option value="parent_update">Parent &amp; Guardian Class Update</option>
                    <option value="quiz">Interactive Quiz Draft (Editable &amp; Publishable)</option>
                    <option value="exam">Formal Term Exam Draft (Editable &amp; Publishable)</option>
                    <option value="assessment_rubric">Rubric-Backed Assessment Draft</option>
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Topic, Document Title, or Agenda Focus
                </label>
                <input
                  value={staffTopic}
                  onChange={(e) => setStaffTopic(e.target.value)}
                  placeholder={
                    isAdmin
                      ? 'e.g. Term 2 Academic Excellence & Staff Guidelines'
                      : 'e.g. Photosynthesis & Leaf Structure'
                  }
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Exact Instructions &amp; Directives (AI Follows Verbatim)
                </label>
                <textarea
                  rows={4}
                  value={staffDirectives}
                  onChange={(e) => setStaffDirectives(e.target.value)}
                  placeholder="Specify exact sections, tone, policies, question style, language, or grading criteria you require..."
                  className="glass-input mt-1 w-full rounded-xl p-2.5 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-slate-600 dark:text-slate-300">Target Class / Scope</label>
                  <select
                    value={targetClassId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setTargetClassId(id);
                      const found = classes.find((c) => c.id === id);
                      if (found) setStaffGrade(found.gradeLevel || found.name);
                    }}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">All Campus / Custom Grade</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-medium text-slate-600 dark:text-slate-300">Grade / Level</label>
                  <input
                    value={staffGrade}
                    onChange={(e) => setStaffGrade(e.target.value)}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-slate-600 dark:text-slate-300">Target Audience</label>
                  <select
                    value={staffAudience}
                    onChange={(e) => setStaffAudience(e.target.value)}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="Students">Students</option>
                    <option value="Teachers & Staff">Teachers &amp; Staff</option>
                    <option value="Parents & Guardians">Parents &amp; Guardians</option>
                    <option value="School Leadership / Board">School Leadership / Board</option>
                  </select>
                </div>
                <div>
                  <label className="font-medium text-slate-600 dark:text-slate-300">Detail Depth</label>
                  <select
                    value={staffLength}
                    onChange={(e) => setStaffLength(e.target.value as OutputLength)}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="concise">Concise Summary</option>
                    <option value="standard">Standard Detail</option>
                    <option value="comprehensive">Comprehensive</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {isAssessmentTask(staffTask) ? (
                  <div>
                    <label className="font-medium text-slate-600 dark:text-slate-300">Questions</label>
                    <input
                      type="number"
                      min={2}
                      max={20}
                      value={staffCount}
                      onChange={(e) => setStaffCount(Number(e.target.value))}
                      className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="font-medium text-slate-600 dark:text-slate-300">Duration (mins)</label>
                    <input
                      type="number"
                      min={10}
                      max={240}
                      value={staffDuration}
                      onChange={(e) => setStaffDuration(Number(e.target.value))}
                      className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                <div>
                  <label className="font-medium text-slate-600 dark:text-slate-300">
                    Hope Drive Source ({visibleEduDriveResources.length})
                  </label>
                  <select
                    value={selectedEduDriveId}
                    onChange={(e) => handleAttachEduDriveResource(e.target.value)}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">Attach Hope Drive file...</option>
                    {visibleEduDriveResources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.fileType})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Reference Context (Optional / Imported from Drive)
                </label>
                <textarea
                  rows={2}
                  value={referenceText}
                  onChange={(e) => setReferenceText(e.target.value)}
                  placeholder="Paste syllabus notes, policy excerpts, or attach a Hope Drive / Google Doc..."
                  className="glass-input mt-1 w-full rounded-xl p-2.5 text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="button"
                disabled={
                  !isActiveStatus ||
                  staffBusy ||
                  (!staffTopic.trim() && !staffDirectives.trim() && !referenceText.trim())
                }
                onClick={handleRunStaffAssistant}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {staffBusy
                    ? 'Generating with Gemini 4 Hydrogen...'
                    : isAssessmentTask(staffTask)
                    ? 'Generate Editable Assessment'
                    : 'Generate Exact Output'}
                </span>
              </button>
            </div>
          </div>

          <div className="glass-card p-5 lg:col-span-7">
            {draftQuiz ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
                  <div>
                    <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Editable Assessment Draft ({draftQuiz.questions.length} questions)
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Review and edit any item before publishing to a class or Google Forms.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={targetClassId}
                      onChange={(e) => setTargetClassId(e.target.value)}
                      className="glass-input rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    {allowDocExport && (
                      <button
                        type="button"
                        onClick={handleExportQuizToGoogleForm}
                        className="glass-input inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200 whitespace-nowrap"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                        <span>Export to Google Forms</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handlePublishQuizToClass}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Publish to Class</span>
                    </button>
                  </div>
                </div>

                {createdFormQuiz && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs text-violet-900 dark:border-violet-900/50 dark:bg-violet-950/30 dark:text-violet-200">
                    <span>
                      Google Form Quiz Ready: <strong>{createdFormQuiz.title}</strong> ({createdFormQuiz.itemsCount} questions)
                    </span>
                    {createdFormQuiz.responderUri && (
                      <a
                        href={createdFormQuiz.responderUri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold underline"
                      >
                        <span>Open Responder Link</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                )}

                <input
                  value={draftQuiz.title}
                  onChange={(e) => setDraftQuiz({ ...draftQuiz, title: e.target.value })}
                  className="glass-input w-full rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-white"
                />

                {draftQuiz.rubricSummary && (
                  <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-xs text-slate-700 dark:text-teal-200">
                    <strong>Rubric Summary:</strong> {draftQuiz.rubricSummary}
                  </div>
                )}

                <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
                  {draftQuiz.questions.map((q, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-xs dark:border-white/10 dark:bg-slate-950/50"
                    >
                      <input
                        value={q.question}
                        onChange={(e) => {
                          const next = [...draftQuiz.questions];
                          next[idx] = { ...q, question: e.target.value };
                          setDraftQuiz({ ...draftQuiz, questions: next });
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {(q.options || []).map((opt, oi) => (
                          <div
                            key={oi}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                          >
                            {opt}
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                        <span>Answer: {q.correctAnswer}</span>
                        <span>{q.points} pts</span>
                      </div>
                      {q.rubricCriteria && (
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Rubric: {q.rubricCriteria}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
                  <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Draft Workspace
                  </h4>
                  {staffText && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyText(staffText, 'staff')}
                        className="glass-input inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200"
                      >
                        {copiedId === 'staff' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                        <span>{copiedId === 'staff' ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingToEduDrive}
                        onClick={() =>
                          handleSaveOutputToEduDrive(
                            staffTopic || `${staffTask.replace(/_/g, ' ')} Output`,
                            staffText
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        <HardDriveUpload className="h-3.5 w-3.5" />
                        <span>{savingToEduDrive ? 'Saving...' : 'Save to Hope Drive'}</span>
                      </button>
                      {allowDocExport && (
                        <button
                          type="button"
                          onClick={() => handleExportToGoogleDocs(staffTopic || 'AI Studio Draft', staffText)}
                          className="glass-input rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200"
                        >
                          Export to Google Docs
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${(staffTopic || staffTask || 'draft').replace(/\s+/g, '-')}.md`,
                            staffText
                          )
                        }
                        className="glass-input rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200"
                      >
                        Download .MD
                      </button>
                    </div>
                  )}
                </div>
                <textarea
                  rows={20}
                  value={staffText}
                  onChange={(e) => setStaffText(e.target.value)}
                  placeholder="Your generated memo, briefing, lesson plan, rubric, or custom deliverable appears here. Edit freely, save to Hope Drive, or export to Google Docs."
                  className="glass-input mt-3 w-full rounded-xl p-3.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2 & 3. Multimodal AI Studio (Text OR Interactive SVG Diagram/Poster) */}
      {(activeTab === 'studio_text' || activeTab === 'studio_diagram') && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="glass-card space-y-4 p-5 lg:col-span-5">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {activeTab === 'studio_diagram'
                ? 'Visual Diagram & Educational Poster Studio'
                : 'Structured Text & Study Document Studio'}
            </h3>
            <div className="space-y-3 text-xs">
              <input
                value={studioTitle}
                onChange={(e) => setStudioTitle(e.target.value)}
                placeholder="Creation Title (e.g. Plant Osmosis & Water Transport)"
                className="glass-input w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={studioSubject}
                  onChange={(e) => setStudioSubject(e.target.value)}
                  placeholder="Subject"
                  className="glass-input rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                />
                {activeTab === 'studio_diagram' ? (
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as '16:9' | '1:1' | '3:4')}
                    className="glass-input rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="16:9">16:9 Slide / Banner</option>
                    <option value="1:1">1:1 Square Card</option>
                    <option value="3:4">3:4 Poster</option>
                  </select>
                ) : (
                  <select
                    value={studioLength}
                    onChange={(e) => setStudioLength(e.target.value as OutputLength)}
                    className="glass-input rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="concise">Concise</option>
                    <option value="standard">Standard</option>
                    <option value="comprehensive">Comprehensive</option>
                  </select>
                )}
              </div>

              {isStaff && (
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={studioAudience}
                    onChange={(e) => setStudioAudience(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="Students">Audience: Students</option>
                    <option value="Teachers & Staff">Audience: Staff</option>
                    <option value="Parents & Guardians">Audience: Parents</option>
                    <option value="School Leadership / Board">Audience: Leadership</option>
                  </select>
                  <select
                    value={selectedEduDriveId}
                    onChange={(e) => handleAttachEduDriveResource(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">Hope Drive Context...</option>
                    {visibleEduDriveResources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <textarea
                rows={4}
                value={studioPrompt}
                onChange={(e) => setStudioPrompt(e.target.value)}
                placeholder={
                  activeTab === 'studio_diagram'
                    ? 'Describe the labeled science diagram, mind map, or EduPulse inter-school poster you want...'
                    : 'Describe the study guide, flashcards, lab briefing, or structured document to generate...'
                }
                className="glass-input w-full rounded-xl p-3 text-slate-900 dark:text-white"
              />

              {isStaff && (
                <textarea
                  rows={2}
                  value={studioDirectives}
                  onChange={(e) => setStudioDirectives(e.target.value)}
                  placeholder="Optional exact directives (required sections, formatting rules, tone, or policy criteria)..."
                  className="glass-input w-full rounded-xl p-2.5 text-slate-900 dark:text-white"
                />
              )}

              <button
                type="button"
                disabled={!canRunAi || studioBusy || !studioPrompt.trim()}
                onClick={() => handleRunStudio(activeTab === 'studio_diagram' ? 'DIAGRAM_SVG' : 'TEXT')}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {studioBusy
                    ? 'Generating...'
                    : activeTab === 'studio_diagram'
                    ? 'Generate Vector Diagram'
                    : 'Generate Structured Document'}
                </span>
              </button>
            </div>
          </div>

          <div className="glass-card space-y-4 p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {studioTitle || 'Studio Preview'}
              </h4>
              <div className="flex flex-wrap gap-2">
                {studioSvg && (
                  <>
                    <button
                      type="button"
                      onClick={() => exportSvgAsPng(studioSvg, `${(studioTitle || 'diagram').replace(/\s+/g, '-')}.png`)}
                      className="glass-input inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PNG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUploadToDrive(
                          `${studioTitle || 'diagram'}.svg`,
                          studioSvg,
                          'image/svg+xml'
                        )
                      }
                      className="glass-input inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200"
                    >
                      <UploadCloud className="h-3.5 w-3.5" />
                      <span>Save SVG to Drive</span>
                    </button>
                  </>
                )}
                {studioOutput && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopyText(studioOutput, 'studio')}
                      className="glass-input inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200"
                    >
                      {copiedId === 'studio' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                      <span>{copiedId === 'studio' ? 'Copied' : 'Copy'}</span>
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        disabled={savingToEduDrive}
                        onClick={() => handleSaveOutputToEduDrive(studioTitle || 'AI Studio Guide', studioOutput)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        <HardDriveUpload className="h-3.5 w-3.5" />
                        <span>Save to Hope Drive</span>
                      </button>
                    )}
                    {allowDocExport && (
                      <button
                        type="button"
                        onClick={() => handleExportToGoogleDocs(studioTitle || 'AI Studio Guide', studioOutput)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        <span>Export to Google Docs</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {studioSvg && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(studioSvg)}`}
                  alt="Generated Visual Studio Diagram"
                  className="max-h-[420px] w-full object-contain"
                />
              </div>
            )}

            <div className="max-h-[400px] overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-800 dark:bg-slate-950/70 dark:text-slate-200">
              {studioOutput || 'Your generated content or labeled diagram will render here ready for Hope Drive, Google Docs, or Drive export.'}
            </div>
          </div>
        </div>
      )}

      {/* 4. Socratic AI Tutor */}
      {activeTab === 'socratic_tutor' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="glass-card space-y-4 p-5 lg:col-span-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Tutor Configuration
            </h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Subject</label>
                <input
                  value={tutorSubject}
                  onChange={(e) => setTutorSubject(e.target.value)}
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Grade Level</label>
                <select
                  value={tutorLevel}
                  onChange={(e) => setTutorLevel(e.target.value)}
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                >
                  <option>Lower Secondary (S1-S3)</option>
                  <option>Upper Secondary (S4-S6)</option>
                  <option>Primary Foundation</option>
                </select>
              </div>
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Learning Mode</label>
                <select
                  value={tutorMode}
                  onChange={(e) => setTutorMode(e.target.value)}
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                >
                  <option value="explain">Concept Explanation</option>
                  <option value="math_steps">Step-by-Step Math Guidance</option>
                  <option value="revision_notes">Revision Flashcards</option>
                  <option value="practice_quiz">Self-Test Practice Quiz</option>
                  <option value="summarize">Summarize Uploaded Study Doc</option>
                </select>
              </div>
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">
                  Study Context (Optional / Imported from Drive)
                </label>
                <textarea
                  rows={4}
                  value={referenceText}
                  onChange={(e) => setReferenceText(e.target.value)}
                  placeholder="Paste chapter notes or import a Google Doc..."
                  className="glass-input mt-1 w-full rounded-xl p-2.5 text-slate-900 dark:text-white"
                />
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                  <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Web-Grounded Research Citations</span>
                </span>
                <input
                  type="checkbox"
                  checked={tutorUseSearch}
                  onChange={(e) => setTutorUseSearch(e.target.checked)}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            </div>
          </div>

          <div className="glass-card flex h-[540px] flex-col lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 px-5 py-3 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300">
              <span>
                {user.role === 'STUDENT'
                  ? `Academic Integrity Mode Active (${user.className || 'Student'}) · Real-Time Streaming`
                  : `Educator Coach Mode Active (${roleLabel}${user.department ? ` · ${user.department}` : ''}) · Streaming`}
              </span>
              {tutorUseSearch && (
                <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400">
                  <Globe className="h-3 w-3" />
                  <span>Live Web Grounding On</span>
                </span>
              )}
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {tutorMessages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <CorporateMemphisCharacterScene
                    pose="ai_tutor"
                    domainBrand={{
                      schoolName: user.schoolName,
                      domain: user.orgDomain,
                      isCustomDomain: Boolean(user.orgDomain && !isPersonalDomain(user.orgDomain)),
                    }}
                    className="mb-3 h-32 w-56"
                  />
                  <p className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Ask your EduPulse AI Tutor anything about {tutorSubject}
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-300">
                    Tailored automatically for your active {roleLabel.toLowerCase()} profile ({userContextLabel}). Supports streaming answers, voice questions, read-aloud TTS, and web citations:
                  </p>
                  <div className="mt-4 flex max-w-lg flex-col gap-2">
                    {tutorStarters.map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        disabled={!isActiveStatus}
                        onClick={() => setTutorInput(starter)}
                        className="glass-input rounded-xl px-3.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:brightness-95 disabled:opacity-50 dark:text-slate-200"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                tutorMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-2xl p-4 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'ml-8 bg-blue-600 text-white'
                        : 'mr-8 border border-slate-200 bg-slate-50/90 text-slate-800 dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-200'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase opacity-75">
                        {m.role === 'user' ? user.displayName : 'EduPulse Tutor'}
                      </span>
                      {m.role === 'assistant' && m.text.trim().length > 4 && (
                        <button
                          type="button"
                          disabled={loadingTtsIdx === idx}
                          onClick={() => void handleSpeakMessage(idx, m.text)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {playingTtsIdx === idx ? (
                            <>
                              <Square className="h-2.5 w-2.5 text-rose-600" />
                              <span>Stop Audio</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                              <span>{loadingTtsIdx === idx ? 'Loading...' : 'Listen'}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    {m.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setLightboxImg({ src: m.imageUrl!, title: 'Tutor Question Image' })}
                        className="mb-2 block overflow-hidden rounded-xl border border-white/20 bg-white"
                      >
                        <img src={m.imageUrl} alt="Attached study visual" className="max-h-44 object-contain" />
                      </button>
                    )}
                    <div className="whitespace-pre-wrap">
                      {m.text || (tutorBusy && idx === tutorMessages.length - 1 ? 'Scanning & streaming step-by-step...' : '')}
                    </div>
                    {tutorBusy && idx === tutorMessages.length - 1 && (
                      <div className="scan-sweep-bar mt-2 h-1.5 w-full bg-blue-100 dark:bg-slate-800" />
                    )}
                    {m.citations && m.citations.length > 0 && (
                      <div className="mt-3 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Verified Sources
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {m.citations.map((c, cIdx) => (
                            <a
                              key={cIdx}
                              href={c.uri}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
                            >
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                              <span className="max-w-[180px] truncate">{c.title}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={handleSendTutor}
              className="space-y-2 border-t border-slate-900/10 p-4 dark:border-white/10"
            >
              {attachedImageDataUrl && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs dark:border-emerald-800/50 dark:bg-emerald-950/30">
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxImg({ src: attachedImageDataUrl, title: attachedFile?.name || 'Attached Image' })
                    }
                    className="flex items-center gap-2 text-left"
                  >
                    <img
                      src={attachedImageDataUrl}
                      alt="Tutor attachment preview"
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white object-cover"
                    />
                    <span className="max-w-[200px] truncate font-semibold text-emerald-800 dark:text-emerald-300">
                      {attachedFile?.name || 'Attached screenshot'}
                    </span>
                    <ZoomIn className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachedImageDataUrl('');
                      setAttachedFile(null);
                    }}
                    aria-label="Remove tutor image"
                    className="rounded p-1 text-slate-500 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                <button
                  type="button"
                  disabled={!isActiveStatus || loadingDevice}
                  onClick={() => deviceFileInputRef.current?.click()}
                  title="Attach study photo or file"
                  className="glass-input inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-700 hover:brightness-95 disabled:opacity-50 dark:text-slate-200 whitespace-nowrap"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="hidden sm:inline">Image</span>
                </button>
                <button
                  type="button"
                  disabled={!isActiveStatus || transcribingVoice || tutorBusy}
                  onClick={() => void handleToggleVoiceRecord()}
                  title={isRecordingVoice ? 'Stop voice recording' : 'Ask by voice'}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition ${
                    isRecordingVoice
                      ? 'bg-rose-600 text-white'
                      : 'glass-input text-slate-700 hover:brightness-95 dark:text-slate-200'
                  } disabled:opacity-50`}
                >
                  {isRecordingVoice ? (
                    <>
                      <Square className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Stop Mic</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="hidden sm:inline">{transcribingVoice ? 'Transcribing...' : 'Voice'}</span>
                    </>
                  )}
                </button>
                <input
                  value={tutorInput}
                  onChange={(e) => setTutorInput(e.target.value)}
                  onPaste={handlePasteImageAttachment}
                  disabled={!isActiveStatus}
                  placeholder={
                    isActiveStatus
                      ? 'Ask a conceptual question, speak with Voice, or paste a screenshot...'
                      : `AI disabled (${user.status})`
                  }
                  className="glass-input min-w-0 flex-1 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white"
                />
                {tutorBusy ? (
                  <button
                    type="button"
                    onClick={handleStopTutor}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!isActiveStatus || (!tutorInput.trim() && !attachedImageDataUrl)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 ${palette.primaryBg}`}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Ask Tutor</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Saved AI Studio History */}
      <div className="glass-card p-5">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
          My Saved AI Studio Library ({creations.length})
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {creations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generated memos, lesson plans, quizzes, study guides, and SVG diagrams are automatically saved here.
            </p>
          ) : (
            creations.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white/40 p-4 text-xs dark:border-white/10 dark:bg-slate-950/40"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{c.title}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteRecord('aiStudioCreations', c.id);
                          notify('Creation deleted.', 'info');
                        } catch (err: unknown) {
                          notify(err instanceof Error ? err.message : 'Unable to delete creation.', 'error');
                        }
                      }}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label="Delete creation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">{c.mode}</div>
                  <p className="mt-2 line-clamp-2 text-slate-600 dark:text-slate-300">{c.prompt}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (c.mode === 'DIAGRAM_SVG') {
                      setStudioTitle(c.title);
                      setStudioPrompt(c.prompt);
                      setStudioOutput(c.outputText || '');
                      setStudioSvg(c.svgMarkup || '');
                      setActiveTab('studio_diagram');
                    } else if (isStaff && (c.mode === 'LESSON_PLAN' || c.mode === 'QUIZ')) {
                      setStaffTopic(c.title);
                      setStaffText(c.outputText || '');
                      setDraftQuiz(null);
                      setActiveTab('teacher_assistant');
                    } else {
                      setStudioTitle(c.title);
                      setStudioPrompt(c.prompt);
                      setStudioOutput(c.outputText || '');
                      setStudioSvg(c.svgMarkup || '');
                      setActiveTab('studio_text');
                    }
                  }}
                  className="mt-3 text-left font-semibold text-blue-600 hover:underline dark:text-teal-400"
                >
                  Open in Studio
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {lightboxImg && (
        <ImageLightboxModal
          src={lightboxImg.src}
          title={lightboxImg.title}
          onClose={() => setLightboxImg(null)}
        />
      )}
    </div>
  );
};
