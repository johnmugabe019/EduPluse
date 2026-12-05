import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileCheck2,
  MapPin,
  Plus,
  RefreshCw,
  Sparkles,
  StickyNote,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  callServerAI,
  connectWorkspaceScopes,
  db,
  handleFirestoreError,
  OperationType,
} from '../../lib/firebase';
import { createRecord, deleteRecord, updateRecord } from '../../lib/firestoreService';
import { getRwandaPublicHolidays, toIsoDate, todayIso } from '../../lib/holidays';
import { formatReminderCountdown } from '../../lib/pastPapersCatalog';
import { BELL_RINGTONE_CATALOG, playBellOnce } from '../../lib/bellAudio';
import {
  createGoogleMeetSpace,
  GoogleCalendarEventItem,
  GoogleMeetSpaceInfo,
  listGoogleCalendarEvents,
  pushEventToGoogleCalendar,
} from '../../lib/workspace';
import { ModuleContextProps } from '../../lib/roleTheme';
import { MemphisIllustration } from '../MemphisIllustration';
import {
  Announcement,
  Assessment,
  Assignment,
  BellRingtoneId,
  CalendarNote,
  CalendarReminder,
  SchoolEvent,
  Submission,
  TimetableSlot,
} from '../../types/academic';

type LayerKey = 'events' | 'assignments' | 'reminders' | 'holidays' | 'announcements' | 'notes';

interface DayItem {
  id: string;
  layer: LayerKey;
  title: string;
  subtitle?: string;
  badge: string;
  dotColor: string;
  sourceEvent?: SchoolEvent;
  sourceNote?: CalendarNote;
  sourceAssignment?: Assignment;
  sourceReminder?: CalendarReminder;
}

interface AIProposedBlock {
  title: string;
  date: string;
  time: string;
  leadMinutes: number;
  recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
  details: string;
  category: string;
}

interface AICalendarPlan {
  summary: string;
  riskAlerts: string[];
  proposedBlocks: AIProposedBlock[];
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function computeTriggerIso(targetDate: string, timeHm: string, leadMinutes: number): string {
  const safeTime = /^\d{2}:\d{2}$/.test(timeHm.trim()) ? timeHm.trim() : '09:00';
  const target = new Date(`${targetDate}T${safeTime}:00`);
  if (Number.isNaN(target.getTime())) {
    return new Date(Date.now() + 15 * 60_000).toISOString();
  }
  const triggerMs = target.getTime() - Math.max(0, leadMinutes) * 60_000;
  return new Date(triggerMs).toISOString();
}

export const CalendarView: React.FC<
  ModuleContextProps & {
    events: SchoolEvent[];
    assignments: Assignment[];
    assessments?: Assessment[];
    submissions: Submission[];
    announcements: Announcement[];
    notes: CalendarNote[];
    reminders: CalendarReminder[];
    timetables?: TimetableSlot[];
    onOpenTimetable?: () => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  events,
  assignments,
  assessments = [],
  submissions,
  announcements,
  notes,
  reminders,
  timetables = [],
  onOpenTimetable,
}) => {
  const today = todayIso();
  const initialDate = new Date();
  const [cursorYear, setCursorYear] = useState(initialDate.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(initialDate.getMonth());
  const [selectedDate, setSelectedDate] = useState(today);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    events: true,
    assignments: true,
    reminders: true,
    holidays: true,
    announcements: true,
    notes: true,
  });

  // Live 15-second tick for real-time reminder countdowns
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Google Calendar & Meet sync state
  const [gEvents, setGEvents] = useState<GoogleCalendarEventItem[]>([]);
  const [gLoading, setGLoading] = useState(false);
  const [gError, setGError] = useState<string | null>(null);
  const [meetRoom, setMeetRoom] = useState<GoogleMeetSpaceInfo | null>(null);
  const [creatingMeet, setCreatingMeet] = useState(false);

  // Real-time Notification Reminder Composer state
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(today);
  const [remTime, setRemTime] = useState('16:00');
  const [remLeadMinutes, setRemLeadMinutes] = useState<number>(15);
  const [remRecurrence, setRemRecurrence] = useState<CalendarReminder['recurrence']>('NONE');
  const [remNotes, setRemNotes] = useState('');
  const [remLinkedType, setRemLinkedType] = useState<CalendarReminder['linkedItemType']>('NOTE');
  const [remLinkedId, setRemLinkedId] = useState<string>('');
  const [remChannelInApp, setRemChannelInApp] = useState(true);
  const [remChannelBrowser, setRemChannelBrowser] = useState(true);
  const [remSoundEnabled, setRemSoundEnabled] = useState(true);
  const [bellRingtone, setBellRingtone] = useState<BellRingtoneId>(
    () => user.notifPrefs?.bellRingtone || 'brass_school_bell'
  );
  const [bellVolumePct, setBellVolumePct] = useState<number>(() =>
    typeof user.notifPrefs?.bellVolumePct === 'number' ? user.notifPrefs.bellVolumePct : 140
  );
  const [bellRepeatUntilDismissed, setBellRepeatUntilDismissed] = useState<boolean>(
    () => user.notifPrefs?.bellRepeat ?? true
  );
  const [savingBellPrefs, setSavingBellPrefs] = useState(false);
  const [savingReminder, setSavingReminder] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    const prefs = user.notifPrefs;
    if (!prefs) return;
    if (prefs.bellRingtone) setBellRingtone(prefs.bellRingtone);
    if (typeof prefs.bellVolumePct === 'number') setBellVolumePct(prefs.bellVolumePct);
    if (typeof prefs.bellRepeat === 'boolean') setBellRepeatUntilDismissed(prefs.bellRepeat);
  }, [user.notifPrefs]);

  // AI Calendar Studio state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPlan, setAiPlan] = useState<AICalendarPlan | null>(null);

  // New Private Note form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteDetails, setNoteDetails] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Staff New Event form
  const [showEventModal, setShowEventModal] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evCategory, setEvCategory] = useState<SchoolEvent['category']>('Academics');
  const [evDate, setEvDate] = useState(selectedDate);
  const [evTime, setEvTime] = useState('09:00 AM');
  const [evLocation, setEvLocation] = useState('Main Hall');
  const [evDesc, setEvDesc] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);

  // Local RSVP state tracker
  const [rsvpState, setRsvpState] = useState<Record<string, 'Going' | 'Maybe' | 'Not Going'>>({});

  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
  const holidays = useMemo(() => getRwandaPublicHolidays(cursorYear), [cursorYear]);

  const submissionMap = useMemo(() => {
    const map = new Map<string, Submission>();
    submissions.forEach((s) => map.set(s.assignmentId, s));
    return map;
  }, [submissions]);

  const sortedReminders = useMemo(
    () =>
      [...reminders].sort(
        (a, b) => new Date(a.triggerAtIso).getTime() - new Date(b.triggerAtIso).getTime()
      ),
    [reminders]
  );

  const activeUpcomingReminders = useMemo(
    () => sortedReminders.filter((r) => r.status !== 'DISMISSED'),
    [sortedReminders]
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, DayItem[]>();
    const pushItem = (dateKey: string, item: DayItem) => {
      if (!dateKey) return;
      const arr = map.get(dateKey) || [];
      arr.push(item);
      map.set(dateKey, arr);
    };

    if (layers.holidays) {
      holidays.forEach((h) => {
        pushItem(h.date, {
          id: `hol_${h.date}_${h.name}`,
          layer: 'holidays',
          title: h.name,
          subtitle: h.tentative ? 'Rwanda National Holiday (Lunar / Tentative)' : 'Rwanda Public Holiday',
          badge: 'Holiday',
          dotColor: 'bg-emerald-500',
        });
      });
    }

    if (layers.events) {
      events.forEach((ev) => {
        pushItem(ev.date, {
          id: `ev_${ev.id}`,
          layer: 'events',
          title: ev.title,
          subtitle: `${ev.time || 'All day'} · ${ev.location} · ${ev.organizer}`,
          badge: ev.category,
          dotColor:
            ev.category === 'Urgent'
              ? 'bg-rose-500'
              : ev.category === 'School Holiday'
              ? 'bg-emerald-500'
              : 'bg-blue-600',
          sourceEvent: ev,
        });
      });
    }

    if (layers.assignments) {
      assignments.forEach((asg) => {
        const sub = submissionMap.get(asg.id);
        const statusText =
          user.role === 'STUDENT'
            ? sub
              ? `Status: ${sub.status}${typeof sub.score === 'number' ? ` (${sub.score}/${asg.maxScore})` : ''}`
              : 'Not yet submitted'
            : `${asg.className || 'Class'} · Max ${asg.maxScore} pts`;
        pushItem(asg.dueDate.slice(0, 10), {
          id: `asg_${asg.id}`,
          layer: 'assignments',
          title: `Due: ${asg.title}`,
          subtitle: `${asg.className || 'Class'} · ${statusText}`,
          badge: sub ? 'Submitted' : 'Deadline',
          dotColor: sub ? 'bg-teal-500' : 'bg-amber-500',
          sourceAssignment: asg,
        });
      });
    }

    if (layers.reminders) {
      reminders.forEach((rem) => {
        if (rem.status === 'DISMISSED') return;
        const countdown = formatReminderCountdown(rem.triggerAtIso, nowTick);
        pushItem(rem.targetDate.slice(0, 10), {
          id: `rem_${rem.id}`,
          layer: 'reminders',
          title: `Alarm: ${rem.title}`,
          subtitle: `${countdown} · ${rem.leadMinutes === 0 ? 'Exact time' : `${rem.leadMinutes}m lead`} · ${rem.recurrence} · ${rem.status}`,
          badge: rem.status === 'TRIGGERED' ? 'Fired' : 'Reminder',
          dotColor: rem.status === 'TRIGGERED' ? 'bg-emerald-500' : 'bg-rose-500',
          sourceReminder: rem,
        });
      });
    }

    if (layers.announcements) {
      announcements.forEach((ann) => {
        if (ann.expiresAt) {
          pushItem(ann.expiresAt.slice(0, 10), {
            id: `ann_${ann.id}`,
            layer: 'announcements',
            title: ann.title,
            subtitle: ann.message.slice(0, 90),
            badge: ann.priority,
            dotColor: ann.priority === 'Urgent' ? 'bg-rose-500' : 'bg-violet-500',
          });
        }
      });
    }

    if (layers.notes) {
      notes.forEach((n) => {
        pushItem(n.date, {
          id: `note_${n.id}`,
          layer: 'notes',
          title: n.title,
          subtitle: n.details || 'Private personal note',
          badge: 'Private Note',
          dotColor: 'bg-slate-500',
          sourceNote: n,
        });
      });
    }

    return map;
  }, [layers, holidays, events, assignments, reminders, announcements, notes, submissionMap, user.role, nowTick]);

  const monthCells = useMemo(() => {
    const first = new Date(cursorYear, cursorMonth, 1);
    const startOffset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const cells: Array<{ date: string; day: number; inMonth: boolean }> = [];

    for (let i = startOffset - 1; i >= 0; i -= 1) {
      const dt = new Date(cursorYear, cursorMonth, -i);
      cells.push({
        date: toIsoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()),
        day: dt.getDate(),
        inMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({
        date: toIsoDate(cursorYear, cursorMonth + 1, d),
        day: d,
        inMonth: true,
      });
    }
    while (cells.length % 7 !== 0) {
      const idx = cells.length - (startOffset + daysInMonth) + 1;
      const dt = new Date(cursorYear, cursorMonth + 1, idx);
      cells.push({
        date: toIsoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()),
        day: dt.getDate(),
        inMonth: false,
      });
    }
    return cells;
  }, [cursorYear, cursorMonth]);

  const selectedItems = itemsByDate.get(selectedDate) || [];
  const monthLabel = new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const handleRequestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      notify('Browser desktop notifications are unavailable in this environment.', 'info');
      return;
    }
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        notify('Real-time browser desktop notifications enabled.', 'success');
      } else {
        notify('Browser notifications denied; in-app bell alerts & chimes remain active.', 'info');
      }
    } catch {
      notify('Unable to request browser notification permission.', 'error');
    }
  };

  const handleSaveBellPrefs = async () => {
    setSavingBellPrefs(true);
    try {
      await updateRecord('users', user.uid, {
        notifPrefs: {
          assignments: user.notifPrefs?.assignments ?? true,
          announcements: user.notifPrefs?.announcements ?? true,
          grades: user.notifPrefs?.grades ?? true,
          attendance: user.notifPrefs?.attendance ?? true,
          calendar: user.notifPrefs?.calendar ?? true,
          projects: user.notifPrefs?.projects ?? true,
          bellRingtone,
          bellVolumePct,
          bellRepeat: bellRepeatUntilDismissed,
        },
      });
      notify(
        `Saved bell defaults: ${BELL_RINGTONE_CATALOG.find((b) => b.id === bellRingtone)?.label || 'School Bell'} at ${bellVolumePct}% volume.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save bell defaults.', 'error');
    } finally {
      setSavingBellPrefs(false);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    setSavingReminder(true);
    try {
      const triggerAtIso = computeTriggerIso(remDate, remTime, remLeadMinutes);
      await createRecord('calendarReminders', {
        ownerId: user.uid,
        title: remTitle.trim().slice(0, 140),
        ...(remNotes.trim() ? { notes: remNotes.trim().slice(0, 800) } : {}),
        targetDate: remDate,
        triggerAtIso,
        leadMinutes: remLeadMinutes,
        ...(remLinkedType ? { linkedItemType: remLinkedType } : {}),
        ...(remLinkedId ? { linkedItemId: remLinkedId } : {}),
        channelInApp: remChannelInApp,
        channelBrowser: remChannelBrowser,
        soundEnabled: remSoundEnabled,
        ringtone: bellRingtone,
        volumePct: bellVolumePct,
        repeatUntilDismissed: bellRepeatUntilDismissed,
        recurrence: remRecurrence,
        status: 'SCHEDULED',
      });
      setRemTitle('');
      setRemNotes('');
      setRemLinkedId('');
      setSelectedDate(remDate);
      notify('Real-time calendar bell reminder scheduled.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to schedule reminder.', 'error');
    } finally {
      setSavingReminder(false);
    }
  };

  const handleSnoozeReminder = async (rem: CalendarReminder, minutes = 15) => {
    try {
      const nextIso = new Date(Date.now() + minutes * 60_000).toISOString();
      await updateRecord('calendarReminders', rem.id, {
        triggerAtIso: nextIso,
        targetDate: nextIso.slice(0, 10),
        status: 'SNOOZED',
      });
      notify(`Snoozed "${rem.title}" for ${minutes} minutes.`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to snooze reminder.', 'error');
    }
  };

  const handleDismissReminder = async (rem: CalendarReminder) => {
    try {
      await updateRecord('calendarReminders', rem.id, { status: 'DISMISSED' });
      notify(`Dismissed "${rem.title}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to dismiss reminder.', 'error');
    }
  };

  const prefillReminderFromItem = (
    title: string,
    targetDate: string,
    linkedType: CalendarReminder['linkedItemType'],
    linkedId: string,
    notesText?: string
  ) => {
    setRemTitle(title.slice(0, 140));
    setRemDate(targetDate.slice(0, 10) || selectedDate);
    setRemTime('09:00');
    setRemLeadMinutes(60);
    setRemLinkedType(linkedType);
    setRemLinkedId(linkedId);
    setRemNotes(notesText || '');
    notify(`Loaded "${title}" into Real-Time Reminder Composer below.`, 'info');
  };

  const handleRunAICalendarAssist = async (mode: 'natural_language' | 'analyze_week') => {
    setAiBusy(true);
    try {
      const data = await callServerAI<{ plan?: AICalendarPlan }>('/api/ai/calendar-assist', {
        mode,
        prompt:
          mode === 'natural_language'
            ? aiPrompt.trim() || 'Schedule a focused study reminder tomorrow at 16:30.'
            : '',
        today,
        events: events.slice(0, 20).map((e) => ({
          title: e.title,
          date: e.date,
          time: e.time,
          category: e.category,
        })),
        assignments: assignments.slice(0, 20).map((a) => ({
          title: a.title,
          dueDate: a.dueDate,
          className: a.className,
        })),
        assessments: assessments.slice(0, 20).map((q) => ({
          title: q.title,
          scheduledDate: q.scheduledDate,
          type: q.type,
        })),
        reminders: activeUpcomingReminders.slice(0, 20).map((r) => ({
          title: r.title,
          targetDate: r.targetDate,
          status: r.status,
        })),
      });
      if (data.plan) {
        setAiPlan(data.plan);
        notify('AI Calendar Studio generated your schedule & risk analysis.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Calendar Studio failed.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAcceptAIBlock = async (block: AIProposedBlock, alsoGoogle = false) => {
    try {
      const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(block.date) ? block.date : selectedDate;
      const triggerAtIso = computeTriggerIso(safeDate, block.time, block.leadMinutes);
      await createRecord('calendarNotes', {
        ownerId: user.uid,
        date: safeDate,
        title: block.title.slice(0, 120),
        details: `${block.time} · ${block.details}`.slice(0, 950),
      });
      await createRecord('calendarReminders', {
        ownerId: user.uid,
        title: block.title.slice(0, 140),
        notes: block.details.slice(0, 800),
        targetDate: safeDate,
        triggerAtIso,
        leadMinutes: Math.max(0, Math.min(10080, Number(block.leadMinutes) || 15)),
        linkedItemType: 'AI_STUDY',
        channelInApp: true,
        channelBrowser: notifPermission === 'granted',
        soundEnabled: true,
        ringtone: bellRingtone,
        volumePct: bellVolumePct,
        repeatUntilDismissed: bellRepeatUntilDismissed,
        recurrence: block.recurrence || 'NONE',
        status: 'SCHEDULED',
      });
      if (alsoGoogle) {
        await pushEventToGoogleCalendar({
          summary: block.title,
          date: safeDate,
          time: block.time,
          leadMinutes: block.leadMinutes,
          description: block.details,
        });
      }
      setSelectedDate(safeDate);
      notify(
        alsoGoogle
          ? `Added "${block.title}" to Calendar, Real-Time Alarms, and Google Calendar.`
          : `Added "${block.title}" to Calendar & Real-Time Reminders.`,
        'success'
      );
    } catch (err: unknown) {
      notify(
        err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED'
          ? 'Saved to EduPulse! Reconnect Google Calendar to push external events.'
          : err instanceof Error
          ? err.message
          : 'Could not add AI schedule block.',
        'error'
      );
    }
  };

  const handleLoadGoogleCalendar = async () => {
    setGLoading(true);
    setGError(null);
    try {
      const list = await listGoogleCalendarEvents();
      setGEvents(list);
      notify(`Loaded ${list.length} events from your primary Google Calendar.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Calendar fetch failed.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        setGError('Google Calendar session token expired or missing. Reconnect Google Workspace below.');
      } else {
        setGError(msg);
      }
    } finally {
      setGLoading(false);
    }
  };

  const handleReconnectWorkspace = async () => {
    try {
      await connectWorkspaceScopes('calendar');
      await handleLoadGoogleCalendar();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to connect Google Calendar.', 'error');
    }
  };

  const handleCreateMeetSpace = () => {
    askConfirm({
      title: 'Create Instant Google Meet Room',
      description: 'Provision a live Google Meet space using your connected Google Workspace account?',
      confirmLabel: 'Create Google Meet',
      onConfirm: async () => {
        setCreatingMeet(true);
        try {
          let space: GoogleMeetSpaceInfo;
          try {
            space = await createGoogleMeetSpace({ accessType: 'TRUSTED' });
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('meet');
              space = await createGoogleMeetSpace({ accessType: 'TRUSTED' });
            } else {
              throw err;
            }
          }
          setMeetRoom(space);
          notify(
            space.meetingCode
              ? `Google Meet room ready (${space.meetingCode}).`
              : 'Google Meet room ready.',
            'success'
          );
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to create Google Meet room.', 'error');
        } finally {
          setCreatingMeet(false);
        }
      },
    });
  };

  const handlePushToGoogleCalendar = (ev: SchoolEvent) => {
    askConfirm({
      title: 'Sync Event to Google Calendar',
      description: `Add "${ev.title}" on ${ev.date} (${ev.location}) to your primary Google Calendar?`,
      confirmLabel: 'Add to Google Calendar',
      onConfirm: async () => {
        try {
          const created = await pushEventToGoogleCalendar({
            summary: ev.title,
            date: ev.date,
            endDate: ev.endDate,
            location: ev.location,
            description: ev.description,
          });
          notify(`Synced to Google Calendar (ID: ${created.id.slice(0, 8)}...)`, 'success');
          await handleLoadGoogleCalendar();
        } catch (err: unknown) {
          notify(
            err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED'
              ? 'Please reconnect Google Workspace to grant Calendar write access.'
              : err instanceof Error
              ? err.message
              : 'Failed to sync event.',
            'error'
          );
        }
      },
    });
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    setSavingNote(true);
    try {
      await createRecord('calendarNotes', {
        ownerId: user.uid,
        date: selectedDate,
        title: noteTitle.trim(),
        details: noteDetails.trim(),
      });
      setNoteTitle('');
      setNoteDetails('');
      notify('Private calendar note saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save note.', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleRsvp = async (eventId: string, status: 'Going' | 'Maybe' | 'Not Going') => {
    try {
      await setDoc(doc(db, 'events', eventId, 'rsvps', user.uid), {
        uid: user.uid,
        status,
        updatedAt: serverTimestamp(),
      });
      setRsvpState((prev) => ({ ...prev, [eventId]: status }));
      notify(`RSVP updated to "${status}".`, 'success');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `events/${eventId}/rsvps/${user.uid}`);
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to update RSVP right now.', 'error');
      }
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    setSavingEvent(true);
    try {
      await createRecord('events', {
        title: evTitle.trim(),
        category: evCategory,
        date: evDate,
        time: evTime.trim() || '09:00 AM',
        location: evLocation.trim() || 'EduPulse Partner Campus',
        description: evDesc.trim(),
        organizer: user.displayName,
        authorId: user.uid,
      });
      setShowEventModal(false);
      setEvTitle('');
      setEvDesc('');
      setSelectedDate(evDate);
      notify('School event published to calendar.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create event.', 'error');
    } finally {
      setSavingEvent(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const dt = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(dt.getFullYear());
    setCursorMonth(dt.getMonth());
  };

  return (
    <div className="space-y-6">
      {/* Header & Real-Time Notification Permission Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4">
          <MemphisIllustration
            scene="calendar"
            className="hidden h-20 w-28 shrink-0 sm:block"
            imgClassName="h-full w-full object-contain bg-white p-1"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              School Calendar, Real-Time Alarms &amp; AI Planner
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Live Countdown Reminders · AI Workload &amp; Risk Planner · School Events · Deadlines · Google Calendar Sync
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playBellOnce(bellRingtone, bellVolumePct);
              notify(
                `Previewing ${BELL_RINGTONE_CATALOG.find((b) => b.id === bellRingtone)?.label || 'School Bell'} at ${bellVolumePct}% volume.`,
                'info'
              );
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Volume2 className="h-3.5 w-3.5 text-cyan-500" />
            <span>Preview Bell ({bellVolumePct}%)</span>
          </button>

          {notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={handleRequestBrowserNotifications}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${
                notifPermission === 'granted'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>
                {notifPermission === 'granted' ? 'Browser Alerts Active' : 'Enable Desktop Alerts'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleLoadGoogleCalendar}
            disabled={gLoading}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${gLoading ? 'animate-spin' : ''}`} />
            <span>Sync Google Calendar</span>
          </button>

          {isStaff && (
            <button
              type="button"
              onClick={() => {
                setEvDate(selectedDate);
                setShowEventModal(true);
              }}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white transition ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New School Event</span>
            </button>
          )}
        </div>
      </div>

      {/* AI Calendar Studio: Natural-Language Reminder Creator + Week Risk & Revision Auto-Planner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              <span>AI Calendar Studio · Smart Reminders &amp; Workload Analyzer</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Type a schedule request in plain English or scan upcoming assignments &amp; exams for deadline risks and revision slots.
            </p>
          </div>
          <button
            type="button"
            disabled={aiBusy}
            onClick={() => void handleRunAICalendarAssist('analyze_week')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{aiBusy ? 'Analyzing...' : 'Analyze Week & Auto-Plan'}</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (aiPrompt.trim()) void handleRunAICalendarAssist('natural_language');
          }}
          className="mt-3 flex flex-wrap gap-2"
        >
          <input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder='Try: "Remind me to practice NESA S6 Physics past paper on Friday at 16:30 with 30m warning"'
            className="min-w-[260px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={aiBusy || !aiPrompt.trim()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
          >
            <span>AI Schedule</span>
          </button>
        </form>

        {aiPlan && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
            <div className="font-medium text-slate-700 dark:text-slate-200">{aiPlan.summary}</div>

            {aiPlan.riskAlerts.length > 0 && (
              <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
                <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Deadline &amp; Workload Risk Alerts</span>
                </div>
                {aiPlan.riskAlerts.map((alert, idx) => (
                  <div key={idx} className="text-[11px] text-amber-900 dark:text-amber-200">
                    · {alert}
                  </div>
                ))}
              </div>
            )}

            {aiPlan.proposedBlocks.length > 0 && (
              <div className="grid gap-2.5 md:grid-cols-2">
                {aiPlan.proposedBlocks.map((block, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{block.title}</span>
                        <span className="font-mono text-[11px] text-indigo-600 tabular-nums dark:text-indigo-400">
                          {block.date} · {block.time}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {block.category} · {block.leadMinutes}m warning · {block.recurrence}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{block.details}</p>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAcceptAIBlock(block, false)}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        + Add Reminder &amp; Note
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAcceptAIBlock(block, true)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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
      </div>

      {/* Weekly Campus Timetable Snapshot */}
      {(timetables.length > 0 || onOpenTimetable) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className={`h-4 w-4 ${palette.primaryText}`} />
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Weekly Class Timetable ({timetables.length} scheduled blocks)
              </h3>
            </div>
            {onOpenTimetable && (
              <button
                type="button"
                onClick={onOpenTimetable}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-blue-600 hover:bg-slate-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800"
              >
                {user.role === 'STUDENT' ? 'View Full Timetable' : 'Manage & Schedule Timetable'}
              </button>
            )}
          </div>
          {timetables.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {timetables
                .filter((slot) => !user.schoolId || user.role === 'ADMINISTRATOR' || slot.schoolId === user.schoolId)
                .slice(0, 4)
                .map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold text-blue-700 dark:text-blue-300">
                        {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}
                      </span>
                      {slot.publishedToCalendar && (
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Synced
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-semibold text-slate-900 dark:text-white">
                      {slot.courseTitle}
                    </div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      Room {slot.room} · {slot.cohort}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Layer Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: 'events', label: 'School Events', dot: 'bg-blue-600' },
            { key: 'assignments', label: 'Assignment Deadlines', dot: 'bg-amber-500' },
            { key: 'reminders', label: `Real-Time Reminders (${activeUpcomingReminders.length})`, dot: 'bg-rose-500' },
            { key: 'holidays', label: 'Rwanda Holidays', dot: 'bg-emerald-500' },
            { key: 'announcements', label: 'Notices', dot: 'bg-violet-500' },
            { key: 'notes', label: 'Private Notes', dot: 'bg-slate-500' },
          ] as Array<{ key: LayerKey; label: string; dot: string }>
        ).map((l) => (
          <button
            key={l.key}
            type="button"
            onClick={() => setLayers((prev) => ({ ...prev, [l.key]: !prev[l.key] }))}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              layers[l.key]
                ? 'border-slate-300 bg-white text-slate-800 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                : 'border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${l.dot}`} />
            <span>{l.label}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Month Grid */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{monthLabel}</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCursorYear(now.getFullYear());
                  setCursorMonth(now.getMonth());
                  setSelectedDate(today);
                  setRemDate(today);
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-1.5">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {monthCells.map((cell) => {
              const items = itemsByDate.get(cell.date) || [];
              const isSelected = cell.date === selectedDate;
              const isToday = cell.date === today;

              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(cell.date);
                    setRemDate(cell.date);
                  }}
                  className={`flex min-h-[76px] flex-col items-start justify-between rounded-xl border p-2 text-left transition ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                      : cell.inMonth
                      ? 'border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700'
                      : 'border-slate-100 bg-slate-50/60 opacity-45 dark:border-slate-900 dark:bg-slate-950/20'
                  }`}
                >
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      isToday
                        ? 'inline-flex h-5 w-5 items-center justify-center rounded-md bg-blue-600 text-white'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {cell.day}
                  </span>

                  <div className="mt-1 flex w-full flex-col gap-0.5 overflow-hidden">
                    {items.slice(0, 2).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-1 truncate text-[10px] text-slate-600 dark:text-slate-300"
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotColor}`} />
                        <span className="truncate">{item.title}</span>
                      </div>
                    ))}
                    {items.length > 2 && (
                      <span className="text-[10px] font-medium text-slate-400">+{items.length - 2} more</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Real-Time Reminders Queue & Composer */}
          <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
                <Bell className="h-4 w-4 text-rose-500" />
                <span>Real-Time Notification Reminders</span>
              </h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {activeUpcomingReminders.length} active
              </span>
            </div>

            <form
              onSubmit={handleCreateReminder}
              className="mt-3 grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <input
                required
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Reminder title (e.g. Submit Osmosis Lab or NESA Revision)"
                className="sm:col-span-5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <input
                type="date"
                required
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className="sm:col-span-3 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <input
                type="time"
                required
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <select
                value={remLeadMinutes}
                onChange={(e) => setRemLeadMinutes(Number(e.target.value))}
                className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value={0}>Exact time</option>
                <option value={15}>15m before</option>
                <option value={60}>1h before</option>
                <option value={1440}>1d before</option>
              </select>

              <select
                value={remRecurrence}
                onChange={(e) => setRemRecurrence(e.target.value as CalendarReminder['recurrence'])}
                className="sm:col-span-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="NONE">One-time alarm</option>
                <option value="DAILY">Repeat Daily</option>
                <option value="WEEKLY">Repeat Weekly</option>
              </select>

              <input
                value={remNotes}
                onChange={(e) => setRemNotes(e.target.value)}
                placeholder="Optional note or study checklist..."
                className="sm:col-span-6 rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />

              <button
                type="submit"
                disabled={savingReminder || !remTitle.trim()}
                className="sm:col-span-3 rounded-xl bg-rose-600 px-3 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {savingReminder ? 'Scheduling...' : 'Set Real-Time Alarm'}
              </button>

              {/* Bell Ringtone, Boosted Volume & Repeat Controls */}
              <div className="sm:col-span-12 grid gap-3 rounded-xl border border-slate-200/80 bg-white p-3 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Bell Ringtone ({BELL_RINGTONE_CATALOG.length} Tones)
                  </label>
                  <select
                    aria-label="Bell ringtone"
                    value={bellRingtone}
                    onChange={(e) => setBellRingtone(e.target.value as BellRingtoneId)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {BELL_RINGTONE_CATALOG.map((tone) => (
                      <option key={tone.id} value={tone.id} title={tone.description}>
                        {tone.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-5">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    <span>Volume Boost</span>
                    <span className="font-mono text-rose-600 tabular-nums dark:text-rose-400">
                      {bellVolumePct}%{bellVolumePct > 100 ? ' (Boosted)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Bell alarm volume"
                    min={0}
                    max={200}
                    step={5}
                    value={bellVolumePct}
                    onChange={(e) => setBellVolumePct(Number(e.target.value))}
                    className="w-full accent-rose-600"
                  />
                </div>

                <div className="sm:col-span-2 flex items-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => playBellOnce(bellRingtone, bellVolumePct)}
                    className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-cyan-500" />
                    <span>Preview</span>
                  </button>
                </div>
              </div>

              <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={remChannelInApp}
                      onChange={(e) => setRemChannelInApp(e.target.checked)}
                      className="rounded accent-rose-600"
                    />
                    <span>In-App Bell &amp; Live Toast</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={remChannelBrowser}
                      onChange={(e) => setRemChannelBrowser(e.target.checked)}
                      className="rounded accent-rose-600"
                    />
                    <span>Desktop &amp; Mobile Alert</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={remSoundEnabled}
                      onChange={(e) => setRemSoundEnabled(e.target.checked)}
                      className="rounded accent-rose-600"
                    />
                    <span>Audio Alarm</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={bellRepeatUntilDismissed}
                      onChange={(e) => setBellRepeatUntilDismissed(e.target.checked)}
                      className="rounded accent-rose-600"
                    />
                    <span>Repeat until dismissed</span>
                  </label>
                </div>
                <button
                  type="button"
                  disabled={savingBellPrefs}
                  onClick={() => void handleSaveBellPrefs()}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {savingBellPrefs ? 'Saving...' : 'Save Bell Defaults'}
                </button>
              </div>
            </form>

            {activeUpcomingReminders.length > 0 && (
              <div className="mt-3 space-y-2">
                {activeUpcomingReminders.slice(0, 8).map((rem) => {
                  const countdown = formatReminderCountdown(rem.triggerAtIso, nowTick);
                  const toneLabel =
                    BELL_RINGTONE_CATALOG.find((b) => b.id === (rem.ringtone || bellRingtone))?.label ||
                    'School Bell';
                  const vol = typeof rem.volumePct === 'number' ? rem.volumePct : bellVolumePct;
                  return (
                    <div
                      key={rem.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{rem.title}</span>
                          <span className="font-mono text-[11px] font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                            {countdown}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {rem.targetDate} · {rem.leadMinutes === 0 ? 'Exact time' : `${rem.leadMinutes}m lead`} ·{' '}
                          {toneLabel} ({vol}%) · {rem.recurrence}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSnoozeReminder(rem, 15)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                        >
                          Snooze +15m
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDismissReminder(rem)}
                          className="rounded-lg border border-emerald-300 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                        >
                          Done
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteRecord('calendarReminders', rem.id)}
                          aria-label={`Delete reminder ${rem.title}`}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:text-rose-600 dark:border-slate-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Selected Day Drawer + Google Calendar Live Agenda */}
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <CalendarIcon className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {selectedDate}
                </h3>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">{selectedItems.length} items</span>
            </div>

            <div className="mt-4 space-y-3">
              {selectedItems.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800">
                  No scheduled events, deadlines, or reminders on this day.
                </p>
              ) : (
                selectedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${item.dotColor}`} />
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">{item.title}</span>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500">{item.badge}</span>
                    </div>
                    {item.subtitle && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{item.subtitle}</p>
                    )}

                    {item.sourceAssignment && (
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        <span className="inline-flex items-center gap-1.5">
                          <FileCheck2 className="h-3.5 w-3.5" />
                          <span>Submission Window</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            prefillReminderFromItem(
                              item.sourceAssignment!.title,
                              item.sourceAssignment!.dueDate,
                              'ASSIGNMENT',
                              item.sourceAssignment!.id,
                              item.sourceAssignment!.description
                            )
                          }
                          className="font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        >
                          + Remind Me
                        </button>
                      </div>
                    )}

                    {item.sourceEvent && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                        <div className="flex items-center gap-1">
                          {(['Going', 'Maybe', 'Not Going'] as const).map((status) => (
                            <button
                              key={status}
                              type="button"
                              onClick={() => handleRsvp(item.sourceEvent!.id, status)}
                              className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                                rsvpState[item.sourceEvent!.id] === status
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {status}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              prefillReminderFromItem(
                                item.sourceEvent!.title,
                                item.sourceEvent!.date,
                                'EVENT',
                                item.sourceEvent!.id,
                                `${item.sourceEvent!.time || ''} · ${item.sourceEvent!.location}`
                              )
                            }
                            className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                          >
                            + Remind Me
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePushToGoogleCalendar(item.sourceEvent!)}
                            className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            + Google Calendar
                          </button>
                        </div>
                      </div>
                    )}

                    {item.sourceReminder && (
                      <div className="mt-2 flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSnoozeReminder(item.sourceReminder!, 15)}
                          className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          Snooze +15m
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDismissReminder(item.sourceReminder!)}
                          className="text-[11px] font-semibold text-emerald-600 hover:underline"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    {item.sourceNote && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteRecord('calendarNotes', item.sourceNote!.id);
                            notify('Note deleted.', 'info');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Add Private Note */}
            <form onSubmit={handleCreateNote} className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <StickyNote className="h-3.5 w-3.5" />
                <span>Add Private Note ({selectedDate})</span>
              </div>
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title (private to you)"
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <textarea
                rows={2}
                value={noteDetails}
                onChange={(e) => setNoteDetails(e.target.value)}
                placeholder="Optional study notes..."
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={savingNote || !noteTitle.trim()}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900"
              >
                {savingNote ? 'Saving...' : 'Save Private Note'}
              </button>
            </form>
          </div>

          {/* Google Calendar Live Feed */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Google Calendar &amp; Meet
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={creatingMeet}
                  onClick={handleCreateMeetSpace}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                >
                  <Video className="h-3 w-3" />
                  <span>{creatingMeet ? 'Creating...' : 'Create Meet Room'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadGoogleCalendar}
                  className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  Refresh
                </button>
              </div>
            </div>

            {meetRoom && meetRoom.meetingUri && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Google Meet Room {meetRoom.meetingCode ? `(${meetRoom.meetingCode})` : 'Ready'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(meetRoom.meetingUri).then(
                          () => notify('Copied Meet link to clipboard.', 'success'),
                          () => notify('Clipboard unavailable.', 'info')
                        );
                      }}
                      className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200"
                    >
                      Copy Link
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => {
                          setEvLocation(meetRoom.meetingUri);
                          setEvDesc((prev) =>
                            prev.includes(meetRoom.meetingUri)
                              ? prev
                              : `${prev ? `${prev}\n` : ''}Google Meet: ${meetRoom.meetingUri}`
                          );
                          setEvDate(selectedDate);
                          setShowEventModal(true);
                        }}
                        className="rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        Attach to Event
                      </button>
                    )}
                    <a
                      href={meetRoom.meetingUri}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-emerald-700 underline dark:text-emerald-300"
                    >
                      <span>Join</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                  {meetRoom.meetingUri}
                </div>
              </div>
            )}

            {gError && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                <p>{gError}</p>
                <button
                  type="button"
                  onClick={handleReconnectWorkspace}
                  className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                >
                  Connect Google Calendar
                </button>
              </div>
            )}

            {gEvents.length === 0 && !gError ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Click <strong>Sync Google Calendar</strong> above to pull upcoming meetings and class schedules from
                your Google Calendar.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {gEvents.slice(0, 5).map((ge) => (
                  <div
                    key={ge.id}
                    className="rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{ge.summary}</span>
                      {ge.htmlLink && (
                        <a
                          href={ge.htmlLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 hover:text-blue-700"
                          aria-label="Open in Google Calendar"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="h-3 w-3" />
                        {ge.start}
                      </span>
                      {ge.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {ge.location}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Staff New Event Modal */}
      {showEventModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setShowEventModal(false)}
        >
          <form
            onSubmit={handleCreateEvent}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Publish School Calendar Event
            </h3>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300">Event Title</label>
                <input
                  required
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  placeholder="e.g. Science Fair Opening Assembly"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300">Category</label>
                  <select
                    value={evCategory}
                    onChange={(e) => setEvCategory(e.target.value as SchoolEvent['category'])}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Academics">Academics</option>
                    <option value="Sports">Sports</option>
                    <option value="Clubs">Clubs</option>
                    <option value="School Holiday">School Holiday</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300">Date</label>
                  <input
                    type="date"
                    required
                    value={evDate}
                    onChange={(e) => setEvDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300">Time</label>
                  <input
                    value={evTime}
                    onChange={(e) => setEvTime(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300">Location</label>
                  <input
                    required
                    value={evLocation}
                    onChange={(e) => setEvLocation(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300">Description</label>
                <textarea
                  rows={3}
                  value={evDesc}
                  onChange={(e) => setEvDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{savingEvent ? 'Publishing...' : 'Publish Event'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
