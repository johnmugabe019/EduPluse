import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarPlus,
  CheckSquare,
  ExternalLink,
  FileText,
  HardDrive,
  ImagePlus,
  ListTodo,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  RotateCw,
  Save,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { callServerAI, callServerAIStream, connectWorkspaceScopes } from '../lib/firebase';
import { optimizeScanImageDataUrl } from '../lib/imageOptimizer';
import { formatBytesLabel } from '../lib/fileUpload';
import {
  createPrivateNote,
  createRecord,
  createStudentTodo,
  deletePrivateNote,
  updatePrivateNote,
} from '../lib/firestoreService';
import { computeBufferFingerprint, saveBlobToVault } from '../lib/hopeDriveVault';
import { todayIso } from '../lib/holidays';
import { isPersonalDomain } from '../lib/policyEngine';
import { RolePalette, ToastKind } from '../lib/roleTheme';
import {
  createGoogleTask,
  exportToGoogleDoc,
  pushEventToGoogleCalendar,
} from '../lib/workspace';
import { PrivateNote, PrivateNoteCategory, UserProfile } from '../types/academic';
import { CorporateMemphisCharacterScene } from './MemphisIllustration';

const CATEGORY_OPTIONS: Array<{ value: PrivateNoteCategory; label: string }> = [
  { value: 'QUICK_PAD', label: 'Quick Pad' },
  { value: 'STUDY', label: 'Study Note' },
  { value: 'CLASS_PREP', label: 'Class Prep' },
  { value: 'ADMIN_NOTE', label: 'Private Memo' },
];

type NoteWorkspaceTab = 'editor' | 'chat' | 'schedule' | 'study';

interface NoteImageAttachment {
  id: string;
  name: string;
  dataUrl: string;
}

interface NoteDiagramAttachment {
  id: string;
  title: string;
  svg: string;
}

interface NoteChatTurn {
  role: 'user' | 'assistant';
  text: string;
  diagramSvg?: string;
  suggestedActions?: string[];
}

interface NoteScheduleBlock {
  title: string;
  date: string;
  time: string;
  category: string;
  notes: string;
  leadMinutes: number;
  recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
}

interface SmartAssistReply {
  assist?: {
    summary: string;
    keyTakeaways: string[];
    flashcards: Array<{ front: string; back: string }>;
    extractedTodos: string[];
  };
}

function sanitizeDiagramSvg(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed.toLowerCase().includes('<svg')) return '';
  let clean = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/on[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript:/gi, '');
  if (!/xmlns\s*=/i.test(clean)) {
    clean = clean.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return clean;
}

function svgToSafeImageSrc(svgMarkup: string): string {
  const sanitized = sanitizeDiagramSvg(svgMarkup);
  if (!sanitized) return '';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitized)}`;
}

async function compressNoteImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(32, Math.round((img.width || maxDim) * scale));
    canvas.height = Math.max(32, Math.round((img.height || maxDim) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable on this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let out = canvas.toDataURL('image/jpeg', 0.72);
    if (out.length > 52_000) {
      out = canvas.toDataURL('image/jpeg', 0.52);
    }
    if (out.length > 55_000) {
      throw new Error('Image is still too large after compression. Choose a smaller screenshot or photo.');
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeReminderTriggerIso(targetDate: string, timeHm: string, leadMinutes: number): string {
  const safeTime = /^\d{2}:\d{2}$/.test(timeHm.trim()) ? timeHm.trim() : '09:00';
  const dt = new Date(`${targetDate}T${safeTime}:00`);
  if (Number.isNaN(dt.getTime())) {
    return new Date(Date.now() + 30 * 60_000).toISOString();
  }
  return new Date(dt.getTime() - Math.max(0, leadMinutes) * 60_000).toISOString();
}

export const PrivateNotesPadDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  palette: RolePalette;
  notes: PrivateNote[];
  notify: (message: string, kind?: ToastKind) => void;
}> = ({ open, onClose, user, palette, notes, notify }) => {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<NoteWorkspaceTab>('editor');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCat, setFilterCat] = useState<'ALL' | PrivateNoteCategory>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<PrivateNoteCategory>(
    user.role === 'ADMINISTRATOR'
      ? 'ADMIN_NOTE'
      : user.role === 'TEACHER'
      ? 'CLASS_PREP'
      : 'QUICK_PAD'
  );
  const [subjectTag, setSubjectTag] = useState('');
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  // Media & Diagrams attached inside note
  const [images, setImages] = useState<NoteImageAttachment[]>([]);
  const [diagrams, setDiagrams] = useState<NoteDiagramAttachment[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Study AI (Summary, Flip Flashcards, Extracted To-Do)
  const [aiLoading, setAiLoading] = useState(false);
  const [assistResult, setAssistResult] = useState<SmartAssistReply['assist'] | null>(null);
  const [flippedCardIndices, setFlippedCardIndices] = useState<Record<number, boolean>>({});

  // Notes Chat AI
  const [chatHistory, setChatHistory] = useState<NoteChatTurn[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  // Schedule AI -> Calendar & Bell Reminder
  const [schedulePrompt, setSchedulePrompt] = useState('');
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleSummary, setScheduleSummary] = useState('');
  const [scheduleEvents, setScheduleEvents] = useState<NoteScheduleBlock[]>([]);
  const [addingScheduleIdx, setAddingScheduleIdx] = useState<number | null>(null);

  // Export state
  const [exportingDrive, setExportingDrive] = useState(false);
  const [exportingDocs, setExportingDocs] = useState(false);
  const [exportingTask, setExportingTask] = useState(false);
  const [lastGoogleDocUrl, setLastGoogleDocUrl] = useState<string | null>(null);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedId) || null,
    [notes, selectedId]
  );

  const filteredNotes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...notes]
      .filter((n) => (filterCat === 'ALL' ? true : n.category === filterCat))
      .filter(
        (n) =>
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          (n.subjectTag || '').toLowerCase().includes(q)
      )
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [notes, filterCat, searchTerm]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const serializeMedia = (list: NoteImageAttachment[]) => JSON.stringify(list).slice(0, 178000);
  const serializeDiagrams = (list: NoteDiagramAttachment[]) => JSON.stringify(list).slice(0, 58000);

  const loadNote = (note: PrivateNote) => {
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setCategory(note.category);
    setSubjectTag(note.subjectTag || '');
    setPinned(note.pinned);
    setFlippedCardIndices({});
    setChatHistory([]);
    setScheduleEvents([]);
    setScheduleSummary('');
    setLastGoogleDocUrl(null);

    try {
      const parsedMedia = note.mediaJson ? (JSON.parse(note.mediaJson) as NoteImageAttachment[]) : [];
      setImages(Array.isArray(parsedMedia) ? parsedMedia.filter((m) => m?.dataUrl) : []);
    } catch {
      setImages([]);
    }

    try {
      const parsedDiagrams = note.diagramsJson
        ? (JSON.parse(note.diagramsJson) as NoteDiagramAttachment[])
        : [];
      setDiagrams(Array.isArray(parsedDiagrams) ? parsedDiagrams.filter((d) => d?.svg) : []);
    } catch {
      setDiagrams([]);
    }

    if (note.aiSummary || note.flashcardsJson) {
      try {
        const cards = note.flashcardsJson
          ? (JSON.parse(note.flashcardsJson) as Array<{ front: string; back: string }>)
          : [];
        setAssistResult({
          summary: note.aiSummary || '',
          keyTakeaways: [],
          flashcards: Array.isArray(cards) ? cards : [],
          extractedTodos: [],
        });
      } catch {
        setAssistResult(null);
      }
    } else {
      setAssistResult(null);
    }
  };

  const resetDraft = () => {
    setSelectedId(null);
    setTitle('');
    setContent('');
    setSubjectTag('');
    setPinned(false);
    setImages([]);
    setDiagrams([]);
    setAssistResult(null);
    setFlippedCardIndices({});
    setChatHistory([]);
    setScheduleEvents([]);
    setScheduleSummary('');
    setLastGoogleDocUrl(null);
  };

  const persistAttachmentsIfSelected = async (
    noteId: string,
    nextImages = images,
    nextDiagrams = diagrams
  ) => {
    await updatePrivateNote(noteId, {
      mediaJson: serializeMedia(nextImages),
      diagramsJson: serializeDiagrams(nextDiagrams),
    });
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!content.trim()) {
      notify('Write note content before saving.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (selectedId) {
        await updatePrivateNote(selectedId, {
          title: title.trim() || 'Private Note',
          content,
          category,
          pinned,
          subjectTag,
          mediaJson: serializeMedia(images),
          diagramsJson: serializeDiagrams(diagrams),
          ...(assistResult?.summary ? { aiSummary: assistResult.summary } : {}),
          ...(assistResult?.flashcards?.length
            ? { flashcardsJson: JSON.stringify(assistResult.flashcards) }
            : {}),
        });
        notify('Private note updated.', 'success');
      } else {
        const newId = await createPrivateNote(user.uid, {
          title: title.trim() || 'Private Note',
          content,
          category,
          pinned,
          subjectTag,
        });
        if (images.length > 0 || diagrams.length > 0 || assistResult) {
          await updatePrivateNote(newId, {
            ...(images.length > 0 ? { mediaJson: serializeMedia(images) } : {}),
            ...(diagrams.length > 0 ? { diagramsJson: serializeDiagrams(diagrams) } : {}),
            ...(assistResult?.summary ? { aiSummary: assistResult.summary } : {}),
            ...(assistResult?.flashcards?.length
              ? { flashcardsJson: JSON.stringify(assistResult.flashcards) }
              : {}),
          }).catch(() => {});
        }
        setSelectedId(newId);
        notify('Saved to your private notes pad.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (noteId: string) => {
    try {
      await deletePrivateNote(noteId);
      if (selectedId === noteId) resetDraft();
      notify('Private note deleted.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to delete note.', 'error');
    }
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Select a PNG, JPG, or WebP image file.', 'error');
      return;
    }
    if (images.length >= 3) {
      notify('Maximum 3 inline images per private note. Remove one before adding another.', 'error');
      return;
    }
    setUploadingImage(true);
    try {
      const compressed = await compressNoteImage(file);
      const nextImages: NoteImageAttachment[] = [
        ...images,
        {
          id: `img_${Date.now().toString(36)}`,
          name: file.name.slice(0, 60),
          dataUrl: compressed,
        },
      ];
      setImages(nextImages);
      if (selectedId) {
        await persistAttachmentsIfSelected(selectedId, nextImages, diagrams);
      }
      notify(`Inserted image "${file.name}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not insert image.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemoveImage = async (imgId: string) => {
    const next = images.filter((i) => i.id !== imgId);
    setImages(next);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, next, diagrams).catch(() => {});
    }
  };

  const handleInsertDiagram = async (svgRaw: string, diagramTitle = 'AI Concept Diagram') => {
    const clean = sanitizeDiagramSvg(svgRaw);
    if (!clean) {
      notify('No valid SVG diagram returned.', 'error');
      return;
    }
    const nextDiagrams: NoteDiagramAttachment[] = [
      ...diagrams.slice(-2),
      {
        id: `diag_${Date.now().toString(36)}`,
        title: diagramTitle.slice(0, 80),
        svg: clean,
      },
    ];
    setDiagrams(nextDiagrams);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, nextDiagrams).catch(() => {});
    }
    notify('Diagram attached to note.', 'success');
  };

  const handleRemoveDiagram = async (diagId: string) => {
    const next = diagrams.filter((d) => d.id !== diagId);
    setDiagrams(next);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, next).catch(() => {});
    }
  };

  const handleRunSmartAssist = async () => {
    if (content.trim().length < 10) {
      notify('Write at least 10 characters to generate flashcards & tasks.', 'error');
      return;
    }
    setAiLoading(true);
    try {
      const res = await callServerAI<SmartAssistReply>(
        '/api/ai/note-smart-assist',
        {
          title: title.trim() || 'Private Study Note',
          content: content.trim(),
        },
        { suppressGlobalVideo: true, cacheTtlMs: 45_000 }
      );
      if (res.assist) {
        setAssistResult(res.assist);
        setFlippedCardIndices({});
        setWorkspaceTab('study');
        if (selectedId) {
          await updatePrivateNote(selectedId, {
            aiSummary: res.assist.summary,
            flashcardsJson: JSON.stringify(res.assist.flashcards || []),
          }).catch(() => {});
        }
        notify('Study flashcards, takeaways, and To-Do tasks ready.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Note Assist failed.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSendNoteChat = async (customPrompt?: string, mode: 'chat' | 'diagram' = 'chat') => {
    const msg = (customPrompt ?? chatInput).trim();
    if (!msg) return;
    if (!customPrompt) setChatInput('');

    const userTurn: NoteChatTurn = { role: 'user', text: msg };
    const nextHistory = [...chatHistory, userTurn];
    setChatHistory(nextHistory);
    setChatBusy(true);

    const wantsDiagram = mode === 'diagram' || /\b(diagram|flowchart|mind ?map|visual|chart|svg)\b/i.test(msg);
    let streamedAssistantStarted = false;

    try {
      const compactImg = images[0]?.dataUrl
        ? await optimizeScanImageDataUrl(images[0].dataUrl, { maxDim: 896, quality: 0.7 })
        : undefined;

      if (!wantsDiagram) {
        await callServerAIStream(
          '/api/ai/note-chat-stream',
          {
            noteTitle: title.trim() || 'Private Note',
            noteContent: content.trim(),
            message: msg,
            history: chatHistory.slice(-6).map((h) => ({ role: h.role, text: h.text })),
            ...(compactImg ? { imageDataUrl: compactImg } : {}),
          },
          {
            suppressGlobalVideo: true,
            taskLabel: 'Streaming Notes AI...',
            onDelta: (delta) => {
              if (!delta) return;
              if (!streamedAssistantStarted) {
                streamedAssistantStarted = true;
                setChatHistory((prev) => [...prev, { role: 'assistant', text: delta }]);
              } else {
                setChatHistory((prev) => {
                  const copy = [...prev];
                  const lastIdx = copy.length - 1;
                  if (lastIdx >= 0 && copy[lastIdx].role === 'assistant') {
                    copy[lastIdx] = { ...copy[lastIdx], text: copy[lastIdx].text + delta };
                  }
                  return copy;
                });
              }
            },
          }
        );
        if (streamedAssistantStarted) {
          return;
        }
      }

      const res = await callServerAI<{
        reply: string;
        suggestedActions?: string[];
        diagramSvg?: string;
      }>(
        '/api/ai/note-chat',
        {
          noteTitle: title.trim() || 'Private Note',
          noteContent: content.trim(),
          message: msg,
          mode,
          history: chatHistory.slice(-8).map((h) => ({ role: h.role, text: h.text })),
          ...(compactImg ? { imageDataUrl: compactImg } : {}),
        },
        { suppressGlobalVideo: true }
      );

      const cleanDiagram = res.diagramSvg ? sanitizeDiagramSvg(res.diagramSvg) : '';
      setChatHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply || 'Done.',
          suggestedActions: Array.isArray(res.suggestedActions) ? res.suggestedActions : [],
          diagramSvg: cleanDiagram || undefined,
        },
      ]);
    } catch (err: unknown) {
      if (!streamedAssistantStarted) {
        setChatHistory((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: err instanceof Error ? err.message : 'Notes Chat AI failed right now.',
          },
        ]);
      } else {
        notify(err instanceof Error ? err.message : 'Notes Chat stream interrupted.', 'error');
      }
    } finally {
      setChatBusy(false);
    }
  };

  const handleGenerateSchedule = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!content.trim() && !schedulePrompt.trim()) {
      notify('Write a note or enter scheduling instructions first.', 'error');
      return;
    }
    setScheduleBusy(true);
    try {
      const res = await callServerAI<{
        schedule?: { summary: string; events: NoteScheduleBlock[] };
      }>(
        '/api/ai/note-schedule',
        {
          noteTitle: title.trim() || 'Study Note Schedule',
          noteContent: content.trim(),
          prompt: schedulePrompt.trim() || undefined,
          today: todayIso(),
        },
        { suppressGlobalVideo: true, cacheTtlMs: 45_000 }
      );
      if (res.schedule) {
        setScheduleSummary(res.schedule.summary || '');
        setScheduleEvents(Array.isArray(res.schedule.events) ? res.schedule.events : []);
        notify(`Generated ${res.schedule.events?.length || 0} calendar schedule items.`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Schedule generator failed.', 'error');
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleAddScheduleBlock = async (
    block: NoteScheduleBlock,
    idx: number,
    alsoGoogle = false
  ) => {
    setAddingScheduleIdx(idx);
    try {
      const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(block.date) ? block.date : todayIso();
      const triggerAtIso = computeReminderTriggerIso(safeDate, block.time, block.leadMinutes || 15);
      await createRecord('calendarNotes', {
        ownerId: user.uid,
        date: safeDate,
        title: block.title.slice(0, 120),
        details: `${block.time} · ${block.notes}`.slice(0, 950),
      });
      await createRecord('calendarReminders', {
        ownerId: user.uid,
        title: block.title.slice(0, 140),
        notes: (block.notes || title || 'Scheduled from Private Notes').slice(0, 800),
        targetDate: safeDate,
        triggerAtIso,
        leadMinutes: Math.max(0, Math.min(10080, Number(block.leadMinutes) || 15)),
        linkedItemType: 'NOTE',
        ...(selectedId ? { linkedItemId: selectedId } : {}),
        channelInApp: true,
        channelBrowser: typeof Notification !== 'undefined' && Notification.permission === 'granted',
        soundEnabled: true,
        ringtone: user.notifPrefs?.bellRingtone || 'brass_school_bell',
        volumePct:
          typeof user.notifPrefs?.bellVolumePct === 'number' ? user.notifPrefs.bellVolumePct : 140,
        repeatUntilDismissed: user.notifPrefs?.bellRepeat ?? true,
        recurrence: block.recurrence || 'NONE',
        status: 'SCHEDULED',
      });
      if (alsoGoogle) {
        try {
          await pushEventToGoogleCalendar({
            summary: block.title,
            date: safeDate,
            time: block.time,
            leadMinutes: block.leadMinutes,
            description: block.notes,
          });
        } catch (gErr: unknown) {
          if (gErr instanceof Error && gErr.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('calendar');
            await pushEventToGoogleCalendar({
              summary: block.title,
              date: safeDate,
              time: block.time,
              leadMinutes: block.leadMinutes,
              description: block.notes,
            });
          } else {
            throw gErr;
          }
        }
      }
      notify(
        alsoGoogle
          ? `Added "${block.title}" to Calendar, Bell Alarm & Google Calendar.`
          : `Added "${block.title}" to Calendar & Bell Alarm.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to add scheduled reminder.', 'error');
    } finally {
      setAddingScheduleIdx(null);
    }
  };

  const handleAddToTodo = async (taskTitle: string) => {
    const clean = taskTitle.trim().slice(0, 180);
    if (!clean) return;
    try {
      await createStudentTodo(user.uid, {
        schoolId: user.schoolId,
        title: clean,
        subjectTag: subjectTag.trim() || undefined,
        priority: 'MEDIUM',
        sourceNoteId: selectedId || undefined,
      });
      notify(`Added "${clean.slice(0, 42)}" to To-Do List.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create To-Do item.', 'error');
    }
  };

  const handleExportHopeDrive = async () => {
    if (!content.trim() && images.length === 0 && diagrams.length === 0) {
      notify('Add note text, an image, or a diagram before exporting.', 'error');
      return;
    }
    setExportingDrive(true);
    try {
      const safeTitle = (title.trim() || 'Private Study Note').slice(0, 120);
      const bodyParagraphs = escapeHtml(content)
        .split(/\n{2,}/)
        .map((p) => `<p style="margin:0 0 14px;line-height:1.7;">${p.replace(/\n/g, '<br/>')}</p>`)
        .join('');
      const imagesMarkup =
        images.length > 0
          ? `<h2 style="margin:24px 0 12px;font-size:16px;color:#0f172a;">Attached Visuals</h2><div style="display:grid;gap:14px;">${images
              .map(
                (img) =>
                  `<figure style="margin:0;padding:12px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;"><img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" style="max-width:100%;height:auto;border-radius:8px;" /><figcaption style="margin-top:6px;font-size:12px;color:#64748b;">${escapeHtml(img.name)}</figcaption></figure>`
              )
              .join('')}</div>`
          : '';
      const diagramsMarkup =
        diagrams.length > 0
          ? `<h2 style="margin:24px 0 12px;font-size:16px;color:#0f172a;">Diagrams &amp; Concept Maps</h2><div style="display:grid;gap:14px;">${diagrams
              .map((diag) => {
                const src = svgToSafeImageSrc(diag.svg);
                return src
                  ? `<figure style="margin:0;padding:14px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;"><img src="${src}" alt="${escapeHtml(diag.title)}" style="max-width:100%;height:auto;" /><figcaption style="margin-top:6px;font-size:12px;color:#64748b;">${escapeHtml(diag.title)}</figcaption></figure>`
                  : '';
              })
              .join('')}</div>`
          : '';
      const summaryMarkup = assistResult?.summary
        ? `<div style="margin:20px 0;padding:14px 16px;border-left:4px solid #4f46e5;background:#eef2ff;border-radius:8px;color:#1e1b4b;"><strong>AI Summary:</strong> ${escapeHtml(assistResult.summary)}</div>`
        : '';

      const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(safeTitle)}</title></head>
<body style="margin:0;padding:32px;background:linear-gradient(135deg,#f8fafc 0%,#eef2ff 100%);font-family:system-ui,-apple-system,sans-serif;color:#1e293b;">
  <article style="max-width:780px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;padding:32px;box-shadow:0 12px 30px rgba(15,23,42,0.06);">
    <div style="font-size:12px;font-weight:700;color:#4f46e5;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(
      CATEGORY_OPTIONS.find((c) => c.value === category)?.label || 'Private Note'
    )}${subjectTag.trim() ? ` · ${escapeHtml(subjectTag.trim())}` : ''}</div>
    <h1 style="margin:6px 0 8px;font-size:26px;color:#0f172a;">${escapeHtml(safeTitle)}</h1>
    <div style="font-size:12px;color:#64748b;margin-bottom:20px;">Author: ${escapeHtml(user.displayName)} · Exported ${escapeHtml(todayIso())}</div>
    ${summaryMarkup}
    ${bodyParagraphs}
    ${imagesMarkup}
    ${diagramsMarkup}
  </article>
</body>
</html>`;

      const buffer = new TextEncoder().encode(htmlDoc).buffer;
      const localBlobKey = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const contentHash = await computeBufferFingerprint(buffer);
      await saveBlobToVault({
        key: localBlobKey,
        name: `${safeTitle}.html`,
        mimeType: 'text/html',
        sizeBytes: buffer.byteLength,
        contentHash,
        buffer,
        textPreview: content.slice(0, 2000),
      });
      await createRecord('driveSavedCopies', {
        ownerId: user.uid,
        ownerName: user.displayName,
        sourceNetworkId: 'private_notes_pad',
        sourceNetworkName: 'Private Notes Pad',
        sourceItemId: selectedId || `note_${Date.now().toString(36)}`,
        title: `${safeTitle}.html`.slice(0, 160),
        fileType: 'HTML',
        mimeType: 'text/html',
        localBlobKey,
        contentHash,
        sizeBytes: buffer.byteLength,
        sizeLabel: formatBytesLabel(buffer.byteLength),
        summaryNotes: content.slice(0, 4900),
        offlinePinned: true,
      });
      notify(`Exported "${safeTitle}" with visuals to Hope Drive Saved Vault!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to export note to Hope Drive.', 'error');
    } finally {
      setExportingDrive(false);
    }
  };

  const handleExportGoogleDoc = async () => {
    if (!content.trim()) {
      notify('Write note text before exporting to Google Docs.', 'error');
      return;
    }
    setExportingDocs(true);
    const docPayload = {
      title: title.trim() || 'EduPulse Private Note',
      bodyText: [
        title.trim() || 'EduPulse Private Note',
        subjectTag.trim() ? `Subject: ${subjectTag.trim()}` : '',
        '',
        content.trim(),
        assistResult?.summary ? `\nAI Summary:\n${assistResult.summary}` : '',
        assistResult?.extractedTodos?.length
          ? `\nAction Items:\n- ${assistResult.extractedTodos.join('\n- ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
    try {
      let exported: { documentId: string; title: string; url: string };
      try {
        exported = await exportToGoogleDoc(docPayload);
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('docs_forms');
          exported = await exportToGoogleDoc(docPayload);
        } else {
          throw err;
        }
      }
      setLastGoogleDocUrl(exported.url);
      notify(`Exported "${exported.title}" to Google Docs.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not export to Google Docs.', 'error');
    } finally {
      setExportingDocs(false);
    }
  };

  const handleSyncNoteToGoogleTask = async () => {
    const taskTitle = (title.trim() || content.trim().split('\n')[0] || 'EduPulse Study Note').slice(
      0,
      140
    );
    if (!taskTitle) {
      notify('Add a note title or text before creating a Google Task.', 'error');
      return;
    }
    setExportingTask(true);
    const taskInput = {
      title: taskTitle,
      notes: [
        subjectTag.trim() ? `[${subjectTag.trim()}]` : '',
        content.trim().slice(0, 1200),
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
    try {
      try {
        await createGoogleTask(taskInput);
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('tasks');
          await createGoogleTask(taskInput);
        } else {
          throw err;
        }
      }
      notify(`Added "${taskTitle.slice(0, 40)}" to Google Tasks.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not sync note to Google Tasks.', 'error');
    } finally {
      setExportingTask(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Private Notes Pad"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-[540px] flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${palette.softBg}`}>
              <StickyNote className={`h-4 w-4 ${palette.primaryText}`} />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Private Notes Studio &amp; AI Pad
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Owner-only private workspace · Images, Chat AI, Schedule &amp; Export
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Private Notes Pad"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-navigation + Export Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'editor', label: 'Note & Media', icon: StickyNote },
                { id: 'chat', label: 'Chat AI', icon: MessageSquare },
                { id: 'schedule', label: 'Schedule AI', icon: CalendarPlus },
                { id: 'study', label: 'Flashcards', icon: Sparkles },
              ] as Array<{ id: NoteWorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }>
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWorkspaceTab(t.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    workspaceTab === t.id
                      ? `${palette.primaryBg} text-white shadow-2xs`
                      : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={exportingDrive}
              onClick={() => void handleExportHopeDrive()}
              title="Export formatted note with background, images & diagrams to Hope Drive"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <HardDrive className="h-3 w-3 text-blue-600" />
              <span>{exportingDrive ? 'Saving...' : 'Hope Drive'}</span>
            </button>
            <button
              type="button"
              disabled={exportingDocs || !content.trim()}
              onClick={() => void handleExportGoogleDoc()}
              title="Export note to a new Google Doc"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileText className="h-3 w-3 text-emerald-600" />
              <span>{exportingDocs ? 'Exporting...' : 'Google Docs'}</span>
            </button>
            <button
              type="button"
              disabled={exportingTask || (!title.trim() && !content.trim())}
              onClick={() => void handleSyncNoteToGoogleTask()}
              title="Sync note action item to Google Tasks (Google Keep requires Workspace Enterprise delegation)"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <CheckSquare className="h-3 w-3 text-indigo-600" />
              <span>{exportingTask ? 'Syncing...' : 'Google Tasks'}</span>
            </button>
          </div>
        </div>

        <div className="border-b border-slate-100 bg-slate-50/40 px-5 py-1.5 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-400">
          Workspace sync: export notes to Google Docs, Google Tasks, or Hope Drive (Google Keep API requires Workspace Enterprise domain-wide delegation).
        </div>

        {lastGoogleDocUrl && (
          <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span>Google Doc created successfully.</span>
            <a
              href={lastGoogleDocUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold underline"
            >
              <span>Open Doc</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* TAB 1: Editor + Media Attachments */}
          {workspaceTab === 'editor' && (
            <form
              onSubmit={handleSave}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {selectedNote ? 'Editing Note' : 'New Private Note'}
                </span>
                <div className="flex items-center gap-1.5">
                  {selectedNote && (
                    <button
                      type="button"
                      onClick={resetDraft}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Plus className="h-3 w-3" />
                      <span>New</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPinned((p) => !p)}
                    title={pinned ? 'Unpin note' : 'Pin note to top'}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      pinned
                        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
                    <span>{pinned ? 'Pinned' : 'Pin'}</span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title (e.g., Biology cell respiration or term plan)"
                maxLength={140}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PrivateNoteCategory)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={subjectTag}
                  onChange={(e) => setSubjectTag(e.target.value)}
                  placeholder="Tag / Subject"
                  maxLength={60}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>

              <textarea
                rows={6}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write study notes, formulas, dates for AI scheduling, or paste concepts..."
                maxLength={8000}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />

              {/* Attached Images & Visual Diagrams */}
              {(images.length > 0 || diagrams.length > 0) && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  {images.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {images.map((img) => (
                        <div
                          key={img.id}
                          className="group relative overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            className="h-28 w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRemoveImage(img.id)}
                            aria-label={`Remove ${img.name}`}
                            className="absolute right-1.5 top-1.5 rounded-md bg-slate-950/75 p-1 text-white hover:bg-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                          <div className="truncate bg-white/95 px-2 py-1 text-[10px] text-slate-600 dark:bg-slate-900/95 dark:text-slate-300">
                            {img.name}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {diagrams.length > 0 && (
                    <div className="space-y-2">
                      {diagrams.map((diag) => {
                        const src = svgToSafeImageSrc(diag.svg);
                        if (!src) return null;
                        return (
                          <div
                            key={diag.id}
                            className="rounded-lg border border-indigo-200/80 bg-indigo-50/30 p-2 dark:border-indigo-900/50 dark:bg-indigo-950/20"
                          >
                            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                              <span>{diag.title}</span>
                              <button
                                type="button"
                                onClick={() => void handleRemoveDiagram(diag.id)}
                                className="text-rose-600 hover:underline"
                              >
                                Remove
                              </button>
                            </div>
                            <img
                              src={src}
                              alt={diag.title}
                              className="max-h-48 w-full rounded bg-white object-contain p-1"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={handlePickImage}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-fuchsia-600" />
                    <span>{uploadingImage ? 'Adding...' : 'Insert Image'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRunSmartAssist}
                    disabled={aiLoading || content.trim().length < 10}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{aiLoading ? 'Analyzing...' : 'Flashcards & Tasks'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddToTodo(title.trim() || content.split('\n')[0] || 'Review private note')}
                    disabled={!content.trim()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <ListTodo className="h-3.5 w-3.5" />
                    <span>To-Do</span>
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={saving || !content.trim()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving...' : selectedNote ? 'Update' : 'Save Note'}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: Notes Chat AI & Diagram Generator */}
          {workspaceTab === 'chat' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <MessageSquare className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Notes Chat AI &amp; Diagram Studio</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ask questions about “{title.trim() || 'your note'}” or generate an SVG diagram to insert inside it.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={chatBusy}
                  onClick={() =>
                    void handleSendNoteChat(
                      `Create a clear visual study diagram summarizing "${title.trim() || 'this note'}".`,
                      'diagram'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Wand2 className="h-3 w-3" />
                  <span>Generate Diagram</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Explain these notes step by step',
                  'Quiz me with 3 exam questions',
                  'Find gaps or formulas missing from this note',
                ].map((qPrompt) => (
                  <button
                    key={qPrompt}
                    type="button"
                    disabled={chatBusy}
                    onClick={() => void handleSendNoteChat(qPrompt, 'chat')}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {qPrompt}
                  </button>
                ))}
              </div>

              <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                {chatHistory.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-slate-400">
                    Start chatting with AI using your note text and attached image as live context.
                  </p>
                ) : (
                  chatHistory.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl p-2.5 ${
                        turn.role === 'user'
                          ? 'ml-6 bg-slate-900 text-white dark:bg-slate-800'
                          : 'mr-4 border border-indigo-100 bg-indigo-50/50 text-slate-800 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-slate-100'
                      }`}
                    >
                      <div className="whitespace-pre-wrap leading-relaxed">{turn.text}</div>
                      {turn.diagramSvg && (
                        <div className="mt-2 space-y-1.5 rounded-lg border border-indigo-200 bg-white p-2 dark:border-indigo-800">
                          <img
                            src={svgToSafeImageSrc(turn.diagramSvg)}
                            alt="Generated Note Diagram"
                            className="max-h-48 w-full object-contain"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleInsertDiagram(
                                turn.diagramSvg!,
                                `${title.trim() || 'Note'} Visual Diagram`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Insert Diagram into Note</span>
                          </button>
                        </div>
                      )}
                      {turn.suggestedActions && turn.suggestedActions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {turn.suggestedActions.map((act, aIdx) => (
                            <button
                              key={aIdx}
                              type="button"
                              onClick={() => void handleAddToTodo(act)}
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200"
                            >
                              + To-Do: {act}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {chatBusy && (
                  <div className="mr-4 space-y-1.5 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-2.5 text-[11px] text-indigo-800 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-200">
                    <span>Scanning note &amp; streaming response...</span>
                    <div className="scan-sweep-bar h-1.5 w-full bg-indigo-100 dark:bg-slate-800" />
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendNoteChat();
                }}
                className="flex gap-2"
              >
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask about your note, simplify a concept, or request a diagram..."
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={chatBusy || !chatInput.trim()}
                  className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{chatBusy ? '...' : 'Ask'}</span>
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: Schedule-to-Calendar Generator */}
          {workspaceTab === 'schedule' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <CalendarPlus className="h-3.5 w-3.5 text-rose-600" />
                  <span>Schedule-to-Calendar &amp; Bell Alarm Generator</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Turn this note into real calendar blocks and ringing bell reminders using your saved volume &amp; ringtone.
                </p>
              </div>

              <form onSubmit={handleGenerateSchedule} className="space-y-2">
                <input
                  value={schedulePrompt}
                  onChange={(e) => setSchedulePrompt(e.target.value)}
                  placeholder='Optional instructions (e.g., "Spread revision over 3 evenings at 18:00")'
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={scheduleBusy}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{scheduleBusy ? 'Building Schedule...' : 'Generate Calendar Schedule from Note'}</span>
                </button>
              </form>

              {scheduleSummary && (
                <p className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                  {scheduleSummary}
                </p>
              )}

              {scheduleEvents.length > 0 && (
                <div className="space-y-2">
                  {scheduleEvents.map((ev, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{ev.title}</span>
                        <span className="font-mono text-[11px] font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          {ev.date} · {ev.time}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {ev.category} · {ev.leadMinutes}m warning · {ev.recurrence}
                      </div>
                      {ev.notes && (
                        <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{ev.notes}</p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={addingScheduleIdx === idx}
                          onClick={() => void handleAddScheduleBlock(ev, idx, false)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          <Bell className="h-3 w-3" />
                          <span>{addingScheduleIdx === idx ? 'Adding...' : 'Add Calendar + Bell'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={addingScheduleIdx === idx}
                          onClick={() => void handleAddScheduleBlock(ev, idx, true)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
                        >
                          + Google Calendar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Interactive Flip Flashcards & Extracted To-Dos */}
          {workspaceTab === 'study' && (
            <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900 dark:text-indigo-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Study Flashcards &amp; Action Tasks</span>
                </span>
                <button
                  type="button"
                  disabled={aiLoading || content.trim().length < 10}
                  onClick={() => void handleRunSmartAssist()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>{aiLoading ? 'Generating...' : assistResult ? 'Refresh AI Aids' : 'Generate Aids'}</span>
                </button>
              </div>

              {!assistResult ? (
                <p className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-300">
                  Click <strong>Generate Aids</strong> above to summarize this note, build clickable study flashcards, and extract To-Do items.
                </p>
              ) : (
                <>
                  {assistResult.summary && (
                    <p className="rounded-lg border border-indigo-200/70 bg-white p-2.5 leading-relaxed text-slate-700 dark:border-indigo-900/40 dark:bg-slate-900 dark:text-slate-200">
                      {assistResult.summary}
                    </p>
                  )}

                  {assistResult.flashcards.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        Interactive Flashcards (click card to flip)
                      </div>
                      {assistResult.flashcards.map((card, i) => {
                        const flipped = Boolean(flippedCardIndices[i]);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() =>
                              setFlippedCardIndices((prev) => ({ ...prev, [i]: !prev[i] }))
                            }
                            className={`w-full rounded-lg border p-3 text-left transition ${
                              flipped
                                ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30'
                                : 'border-indigo-200/70 bg-white hover:border-indigo-400 dark:border-indigo-900/40 dark:bg-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              <span>{flipped ? 'Answer' : `Card ${i + 1} · Question`}</span>
                              <span>Click to flip</span>
                            </div>
                            <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                              {flipped ? card.back : card.front}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {assistResult.extractedTodos.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        Extracted Action Items
                      </div>
                      {assistResult.extractedTodos.map((task, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <span className="text-slate-700 dark:text-slate-200">{task}</span>
                          <button
                            type="button"
                            onClick={() => void handleAddToTodo(task)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckSquare className="h-3 w-3" />
                            <span>Add</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Saved Notes Filter & List (Always visible below) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Saved Notes ({filteredNotes.length})
              </h3>
              <select
                value={filterCat}
                onChange={(e) => setFilterCat(e.target.value as 'ALL' | PrivateNoteCategory)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="ALL">All Types</option>
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search private notes..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            {filteredNotes.length === 0 ? (
              <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <CorporateMemphisCharacterScene
                  pose="notes"
                  domainBrand={{
                    schoolName: user.schoolName,
                    domain: user.orgDomain,
                    isCustomDomain: Boolean(user.orgDomain && !isPersonalDomain(user.orgDomain)),
                  }}
                  className="mb-3 h-28 w-48"
                />
                <span>
                  No private notes yet. Write a quick note above — only your signed-in account can read or edit these entries.
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredNotes.map((note) => {
                  const isActive = selectedId === note.id;
                  return (
                    <div
                      key={note.id}
                      onClick={() => {
                        loadNote(note);
                        setWorkspaceTab('editor');
                      }}
                      className={`cursor-pointer rounded-xl border p-3 transition ${
                        isActive
                          ? `${palette.softBg} ${palette.softBorder}`
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {note.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-500" />}
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {note.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            {CATEGORY_OPTIONS.find((c) => c.value === note.category)?.label || note.category}
                            {note.subjectTag ? ` · ${note.subjectTag}` : ''}
                            {note.mediaJson && note.mediaJson !== '[]' ? ' · Images' : ''}
                            {note.diagramsJson && note.diagramsJson !== '[]' ? ' · Diagrams' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(note.id);
                          }}
                          aria-label={`Delete ${note.title}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {note.content}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
