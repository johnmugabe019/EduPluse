import React, { useState } from 'react';
import {
  AlertCircle,
  Bot,
  CalendarPlus,
  ExternalLink,
  Mail,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import {
  callServerAI,
  connectWorkspaceScopes,
  getConnectedWorkspaceGroups,
  getWorkspaceAccessToken,
} from '../../lib/firebase';
import { createRecord, deleteRecord } from '../../lib/firestoreService';
import { todayIso } from '../../lib/holidays';
import {
  createGoogleMeetSpace,
  GmailSummary,
  GoogleChatMessage,
  GoogleChatSpace,
  GoogleContactItem,
  listChatMessages,
  listChatSpaces,
  listGoogleContacts,
  listRecentGmailMessages,
  searchGoogleContactsAndDirectory,
  sendChatMessage,
  sendGmailMessage,
} from '../../lib/workspace';
import { ModuleContextProps } from '../../lib/roleTheme';
import { MemphisIllustration } from '../MemphisIllustration';
import { Announcement, SchoolClass, SchoolEvent } from '../../types/academic';

export const NoticeBotAndComms: React.FC<
  ModuleContextProps & {
    announcements: Announcement[];
    events: SchoolEvent[];
    classes: SchoolClass[];
  }
> = ({ user, palette, notify, askConfirm, announcements, events, classes }) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';

  // Announcement composer
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<Announcement['audience']>('everyone');
  const [targetClassId, setTargetClassId] = useState('');
  const [priority, setPriority] = useState<Announcement['priority']>('Normal');
  const [expiresAt, setExpiresAt] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Notice Bot
  const [botMode, setBotMode] = useState<'draft_notice' | 'parse_flyer'>('draft_notice');
  const [botInput, setBotInput] = useState('');
  const [botBusy, setBotBusy] = useState(false);
  const [parsedEvent, setParsedEvent] = useState<{
    title: string;
    date: string;
    time: string;
    location: string;
    category: string;
    description: string;
    missingFields: string[];
  } | null>(null);

  // Gmail integration
  const [gmailList, setGmailList] = useState<GmailSummary[]>([]);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  // Google Chat Spaces integration
  const [chatSpaces, setChatSpaces] = useState<GoogleChatSpace[]>([]);
  const [selectedSpace, setSelectedSpace] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<GoogleChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatNotConfigured, setChatNotConfigured] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [sendingGmail, setSendingGmail] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);

  // Google Contacts & Google Meet integration
  const [contactsOpen, setContactsOpen] = useState(false);
  const [contactQuery, setContactQuery] = useState('');
  const [contactResults, setContactResults] = useState<GoogleContactItem[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [creatingMeetLink, setCreatingMeetLink] = useState(false);

  const handleNoticeBotRun = async () => {
    if (user.status !== 'ACTIVE' || !isStaff) {
      notify('Notice Bot AI requires an ACTIVE Teacher or Administrator account.', 'error');
      return;
    }
    if (!botInput.trim()) return;
    setBotBusy(true);
    try {
      if (botMode === 'draft_notice') {
        const res = await callServerAI<{
          noticeDraft: { title: string; message: string; suggestedPriority: string };
        }>('/api/ai/notice-bot', {
          mode: 'draft_notice',
          rawInput: botInput,
          audience,
          priority,
        });
        setTitle(res.noticeDraft.title || '');
        setMessage(res.noticeDraft.message || '');
        if (res.noticeDraft.suggestedPriority === 'Urgent') {
          setPriority('Urgent');
        }
        setMailSubject(res.noticeDraft.title || '');
        setMailBody(res.noticeDraft.message || '');
        notify('Notice Bot drafted announcement and email copy. Review before publishing.', 'success');
      } else {
        const res = await callServerAI<{
          eventDraft: {
            title: string;
            date: string;
            time: string;
            location: string;
            category: string;
            description: string;
            missingFields: string[];
          };
        }>('/api/ai/notice-bot', {
          mode: 'parse_flyer',
          rawInput: botInput,
        });
        setParsedEvent(res.eventDraft);
        notify('Notice Bot extracted event fields from flyer.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Notice Bot request failed.', 'error');
    } finally {
      setBotBusy(false);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setPublishing(true);
    try {
      await createRecord('announcements', {
        title: title.trim(),
        message: message.trim(),
        audience,
        ...(audience === 'class' && targetClassId ? { targetClassId } : {}),
        priority,
        ...(expiresAt ? { expiresAt } : {}),
        authorId: user.uid,
        authorName: user.displayName,
      });
      setTitle('');
      setMessage('');
      setExpiresAt('');
      notify('Announcement published to SchoolConnect.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not publish announcement.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handlePublishParsedEvent = async () => {
    if (!parsedEvent?.title || !parsedEvent.date) {
      notify('Please fill in at least the Event Title and Date before publishing.', 'error');
      return;
    }
    const validCat = (['Academics', 'Sports', 'Clubs', 'School Holiday', 'Urgent'].includes(
      parsedEvent.category
    )
      ? parsedEvent.category
      : 'Academics') as SchoolEvent['category'];

    try {
      await createRecord('events', {
        title: parsedEvent.title.trim(),
        category: validCat,
        date: parsedEvent.date.trim() || todayIso(),
        time: parsedEvent.time.trim() || '09:00 AM',
        location: parsedEvent.location.trim() || 'EduPulse Partner Campus',
        description: parsedEvent.description.trim(),
        organizer: user.displayName,
        authorId: user.uid,
      });
      setParsedEvent(null);
      setBotInput('');
      notify('Parsed flyer added to School Calendar!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not add parsed event.', 'error');
    }
  };

  const handleLoadGmail = async () => {
    setGmailLoading(true);
    setGmailError(null);
    try {
      const msgs = await listRecentGmailMessages(8);
      setGmailList(msgs);
      notify(`Loaded ${msgs.length} recent school messages.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch Gmail.';
      setGmailError(
        msg === 'WORKSPACE_AUTH_REQUIRED'
          ? 'Google Workspace token unavailable. Reconnect below to read Gmail.'
          : msg
      );
    } finally {
      setGmailLoading(false);
    }
  };

  const handleSendGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mailTo.trim() || !mailSubject.trim() || !mailBody.trim() || sendingGmail) return;
    const payload = {
      to: mailTo.trim(),
      subject: mailSubject.trim(),
      body: mailBody.trim(),
    };
    const groups = getConnectedWorkspaceGroups();
    if (
      !getWorkspaceAccessToken() ||
      (!groups.includes('calendar_gmail') && !groups.includes('tier1') && !groups.includes('all'))
    ) {
      try {
        await connectWorkspaceScopes('calendar_gmail');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Google Gmail authorization cancelled.', 'info');
        return;
      }
    }
    askConfirm({
      title: 'Confirm Gmail Dispatch',
      description: `Send email "${payload.subject}" to ${payload.to} from your Google Gmail account?`,
      confirmLabel: 'Send Gmail Message',
      onConfirm: async () => {
        setSendingGmail(true);
        try {
          await sendGmailMessage(payload);
          setMailTo('');
          setMailSubject('');
          setMailBody('');
          notify('Email sent via Google Gmail.', 'success');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Gmail send failed.';
          notify(
            msg === 'WORKSPACE_AUTH_REQUIRED'
              ? 'Gmail session expired. Please click Review & Send Gmail again to reconnect.'
              : msg,
            'error'
          );
        } finally {
          setSendingGmail(false);
        }
      },
    });
  };

  const handleSearchContacts = async (queryOverride?: string) => {
    setContactsLoading(true);
    try {
      const q = (queryOverride ?? contactQuery).trim();
      let list: GoogleContactItem[];
      try {
        list = q ? await searchGoogleContactsAndDirectory(q) : await listGoogleContacts(20);
      } catch (err) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('contacts');
          list = q ? await searchGoogleContactsAndDirectory(q) : await listGoogleContacts(20);
        } else {
          throw err;
        }
      }
      setContactResults(list);
      setContactsOpen(true);
      notify(`Loaded ${list.length} Google Contact(s).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load Google Contacts.', 'error');
    } finally {
      setContactsLoading(false);
    }
  };

  const handleInsertMeetRoomToComms = () => {
    askConfirm({
      title: 'Create Google Meet Link',
      description: 'Generate a live Google Meet room and insert the join URL into your email draft?',
      confirmLabel: 'Create & Insert Meet Link',
      onConfirm: async () => {
        setCreatingMeetLink(true);
        try {
          let space;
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
          if (space.meetingUri) {
            setMailBody((prev) =>
              prev.trim()
                ? `${prev.trim()}\n\nJoin Google Meet: ${space.meetingUri}`
                : `Join Google Meet: ${space.meetingUri}`
            );
            if (!mailSubject.trim()) {
              setMailSubject('School Google Meet Invitation');
            }
            notify(`Inserted Google Meet link (${space.meetingCode || 'ready'}).`, 'success');
          }
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Could not create Google Meet room.', 'error');
        } finally {
          setCreatingMeetLink(false);
        }
      },
    });
  };

  const handleLoadChatSpaces = async () => {
    setChatLoading(true);
    setChatError(null);
    setChatNotConfigured(false);
    try {
      const spaces = await listChatSpaces();
      setChatSpaces(spaces);
      if (spaces.length > 0) {
        const target = selectedSpace && spaces.some((s) => s.name === selectedSpace)
          ? selectedSpace
          : spaces[0].name;
        setSelectedSpace(target);
        const msgs = await listChatMessages(target);
        setChatMessages(msgs);
      } else {
        setChatMessages([]);
      }
      notify(`Loaded ${spaces.length} Google Chat spaces.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch Google Chat spaces.';
      if (msg.startsWith('CHAT_APP_NOT_CONFIGURED:')) {
        setChatNotConfigured(true);
        setChatError(msg.replace('CHAT_APP_NOT_CONFIGURED: ', ''));
      } else if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        setChatError('Google Chat permission not connected yet. Connect Google Chat below.');
      } else {
        setChatError(msg);
      }
    } finally {
      setChatLoading(false);
    }
  };

  const handleSelectChatSpace = async (spaceName: string) => {
    setSelectedSpace(spaceName);
    if (!spaceName) return;
    setChatLoading(true);
    try {
      const msgs = await listChatMessages(spaceName);
      setChatMessages(msgs);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not load space messages.', 'error');
    } finally {
      setChatLoading(false);
    }
  };

  const handleSendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSpace || !chatInput.trim() || sendingChat) return;
    const messageBody = chatInput.trim();
    const spaceLabel = chatSpaces.find((s) => s.name === selectedSpace)?.displayName || selectedSpace;
    const groups = getConnectedWorkspaceGroups();
    if (!getWorkspaceAccessToken() || (!groups.includes('chat') && !groups.includes('all'))) {
      try {
        await connectWorkspaceScopes('chat');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Google Chat authorization cancelled.', 'info');
        return;
      }
    }
    askConfirm({
      title: 'Send Google Chat Message',
      description: `Post message to Google Chat Space "${spaceLabel}"?`,
      confirmLabel: 'Post to Space',
      onConfirm: async () => {
        setSendingChat(true);
        try {
          await sendChatMessage(selectedSpace, messageBody);
          setChatInput('');
          notify('Message posted to Google Chat.', 'success');
          const msgs = await listChatMessages(selectedSpace);
          setChatMessages(msgs);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Failed to post Google Chat message.';
          notify(
            msg === 'WORKSPACE_AUTH_REQUIRED'
              ? 'Google Chat session expired. Click Send to Chat again to reconnect.'
              : msg,
            'error'
          );
        } finally {
          setSendingChat(false);
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4">
          <MemphisIllustration
            scene="comms"
            className="hidden h-20 w-28 shrink-0 sm:block"
            imgClassName="h-full w-full object-contain bg-white p-1"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              SchoolConnect, Notice Bot, Gmail & Google Chat
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Campus announcements · AI Notice Bot · Verified Gmail inbox & dispatch · Google Chat Spaces
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleLoadGmail}
            disabled={gmailLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${gmailLoading ? 'animate-spin' : ''}`} />
            <span>Sync Gmail Inbox</span>
          </button>
          <button
            type="button"
            onClick={handleLoadChatSpaces}
            disabled={chatLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <MessageSquare className="h-3.5 w-3.5 text-blue-600" />
            <span>Sync Google Chat</span>
          </button>
        </div>
      </div>

      {/* Staff Notice Bot + Composer */}
      {isStaff && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* AI Notice Bot */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className={`h-5 w-5 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Notice Bot</h3>
              </div>
              <div className="flex rounded-xl border border-slate-200 p-0.5 text-[11px] dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setBotMode('draft_notice')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    botMode === 'draft_notice' ? `${palette.primaryBg} text-white` : 'text-slate-500'
                  }`}
                >
                  Draft Notice
                </button>
                <button
                  type="button"
                  onClick={() => setBotMode('parse_flyer')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    botMode === 'parse_flyer' ? `${palette.primaryBg} text-white` : 'text-slate-500'
                  }`}
                >
                  Parse Flyer
                </button>
              </div>
            </div>

            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {botMode === 'draft_notice'
                ? 'Paste rough bullet points and Notice Bot will write a crisp announcement + Gmail copy for your review.'
                : 'Paste raw event text or WhatsApp flyer copy and Notice Bot will extract structured School Calendar event fields.'}
            </p>

            <textarea
              rows={5}
              value={botInput}
              onChange={(e) => setBotInput(e.target.value)}
              placeholder={
                botMode === 'draft_notice'
                  ? 'e.g. Lab safety assembly tomorrow 1pm at Science Lab 1, mandatory for all S2/S3 before booking microscopes...'
                  : 'e.g. Join us for the Annual Robotics Showcase on 2026-11-20 at 2:00 PM in Main Hall! Open to all students.'
              }
              className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />

            <button
              type="button"
              disabled={botBusy || botInput.trim().length < 4}
              onClick={handleNoticeBotRun}
              className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white transition disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{botBusy ? 'Notice Bot Thinking...' : botMode === 'draft_notice' ? 'Draft Announcement' : 'Extract Event Fields'}</span>
            </button>

            {parsedEvent && (
              <div className="mt-4 space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 text-xs dark:border-blue-900/50 dark:bg-blue-950/30">
                <div className="font-semibold text-slate-900 dark:text-white">Extracted Calendar Event Draft</div>
                {parsedEvent.missingFields?.length > 0 && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                    Check fields: {parsedEvent.missingFields.join(', ')}
                  </div>
                )}
                <input
                  value={parsedEvent.title}
                  onChange={(e) => setParsedEvent({ ...parsedEvent, title: e.target.value })}
                  placeholder="Title"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={parsedEvent.date}
                    onChange={(e) => setParsedEvent({ ...parsedEvent, date: e.target.value })}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    value={parsedEvent.location}
                    onChange={(e) => setParsedEvent({ ...parsedEvent, location: e.target.value })}
                    placeholder="Location"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={handlePublishParsedEvent}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>Add to School Calendar</span>
                </button>
              </div>
            )}
          </div>

          {/* Manual / Reviewed Announcement Composer */}
          <form
            onSubmit={handlePublishAnnouncement}
            className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2">
              <Megaphone className={`h-5 w-5 ${palette.primaryText}`} />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Publish Campus Announcement
              </h3>
            </div>

            <div className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Audience</label>
                <select
                  value={audience}
                  onChange={(e) => setAudience(e.target.value as Announcement['audience'])}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="everyone">Everyone</option>
                  <option value="students">Students Only</option>
                  <option value="staff">Staff Only</option>
                  <option value="class">Specific Class</option>
                </select>
              </div>
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Announcement['priority'])}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="Normal">Normal</option>
                  <option value="Urgent">Urgent Banner</option>
                </select>
              </div>
              <div>
                <label className="font-medium text-slate-600 dark:text-slate-300">Calendar Date (Optional)</label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            {audience === 'class' && (
              <div className="mt-3 text-xs">
                <label className="font-medium text-slate-600 dark:text-slate-300">Target Class</label>
                <select
                  value={targetClassId}
                  onChange={(e) => setTargetClassId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select class...</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mt-3 space-y-3 text-xs">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Announcement headline"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 font-medium dark:border-slate-700 dark:bg-slate-950"
              />
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write clear announcement details for students and staff..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={publishing}
                className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white transition disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{publishing ? 'Publishing...' : 'Publish Announcement'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Announcements Feed + Gmail Panel */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Announcements & Upcoming Events */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              School Announcements ({announcements.length})
            </h3>
            <div className="mt-4 space-y-3">
              {announcements.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                  No active announcements yet.
                </p>
              ) : (
                announcements.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-4 ${
                      a.priority === 'Urgent'
                        ? 'border-rose-200 bg-rose-50/50 dark:border-rose-900/50 dark:bg-rose-950/20'
                        : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          {a.priority === 'Urgent' && <AlertCircle className="h-4 w-4 text-rose-600" />}
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</h4>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {a.authorName} · Audience: {a.audience} · {a.priority}
                        </div>
                      </div>
                      {(user.role === 'ADMINISTRATOR' || a.authorId === user.uid) && (
                        <button
                          type="button"
                          onClick={() =>
                            askConfirm({
                              title: 'Delete Announcement',
                              description: `Remove "${a.title}" from the campus notice board?`,
                              confirmLabel: 'Delete Notice',
                              variant: 'danger',
                              onConfirm: async () => {
                                try {
                                  await deleteRecord('announcements', a.id);
                                  notify('Announcement removed.', 'info');
                                } catch (err: unknown) {
                                  notify(err instanceof Error ? err.message : 'Unable to delete announcement.', 'error');
                                }
                              },
                            })
                          }
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800"
                          aria-label="Delete announcement"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      {a.message}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Upcoming Campus Events ({events.length})
            </h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {events.slice(0, 6).map((ev) => (
                <div key={ev.id} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div className="font-semibold text-slate-900 dark:text-white">{ev.title}</div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    {ev.date} · {ev.time || 'All day'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{ev.location}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Gmail Inbox & Send */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  School Gmail Inbox
                </h3>
              </div>
              <button
                type="button"
                onClick={handleLoadGmail}
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                Refresh
              </button>
            </div>

            {gmailError && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                <p>{gmailError}</p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await connectWorkspaceScopes('calendar_gmail');
                      await handleLoadGmail();
                    } catch (err: unknown) {
                      notify(err instanceof Error ? err.message : 'Reconnect failed.', 'error');
                    }
                  }}
                  className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white"
                >
                  Connect Gmail & Calendar
                </button>
              </div>
            )}

            <div className="mt-3 space-y-2.5">
              {gmailList.length === 0 && !gmailError ? (
                <p className="text-xs text-slate-500">
                  Click <strong>Sync Gmail Inbox</strong> to view recent connected emails.
                </p>
              ) : (
                gmailList.map((m) => (
                  <div key={m.id} className="rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800">
                    <div className="font-semibold text-slate-900 dark:text-white">{m.subject}</div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">{m.from}</div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">{m.snippet}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <form
            onSubmit={handleSendGmail}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Send Email via Gmail (Confirmation Required)
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={contactsLoading}
                  onClick={() => void handleSearchContacts()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Users className="h-3 w-3 text-blue-600" />
                  <span>{contactsLoading ? 'Loading...' : 'Google Contacts'}</span>
                </button>
                <button
                  type="button"
                  disabled={creatingMeetLink}
                  onClick={handleInsertMeetRoomToComms}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <Video className="h-3 w-3" />
                  <span>{creatingMeetLink ? 'Creating...' : 'Add Meet Link'}</span>
                </button>
              </div>
            </div>

            {contactsOpen && (
              <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 text-xs dark:border-blue-900/50 dark:bg-blue-950/20">
                <div className="flex items-center gap-2">
                  <input
                    value={contactQuery}
                    onChange={(e) => setContactQuery(e.target.value)}
                    placeholder="Search Google Contacts & School Directory..."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={contactsLoading}
                    onClick={() => void handleSearchContacts(contactQuery)}
                    className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    Search
                  </button>
                  <button
                    type="button"
                    onClick={() => setContactsOpen(false)}
                    className="text-[11px] text-slate-500 hover:text-slate-800"
                  >
                    Close
                  </button>
                </div>
                <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                  {contactResults.length === 0 ? (
                    <div className="text-[11px] text-slate-500">No contacts matched with an email address.</div>
                  ) : (
                    contactResults
                      .filter((c) => c.email)
                      .map((c) => (
                        <button
                          key={c.resourceName}
                          type="button"
                          onClick={() => {
                            setMailTo(c.email);
                            setContactsOpen(false);
                          }}
                          className="flex w-full items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-left text-[11px] hover:bg-blue-50 dark:bg-slate-900 dark:hover:bg-slate-800"
                        >
                          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {c.displayName}
                            {c.organization ? ` · ${c.organization}` : ''}
                          </span>
                          <span className="ml-2 shrink-0 font-mono text-blue-600 dark:text-blue-400">
                            {c.email}
                          </span>
                        </button>
                      ))
                  )}
                </div>
              </div>
            )}

            <div className="mt-3 space-y-2.5 text-xs">
              <input
                type="email"
                required
                value={mailTo}
                onChange={(e) => setMailTo(e.target.value)}
                placeholder="Recipient (e.g. faculty@edupulse.edu)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                required
                value={mailSubject}
                onChange={(e) => setMailSubject(e.target.value)}
                placeholder="Email subject"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <textarea
                required
                rows={4}
                value={mailBody}
                onChange={(e) => setMailBody(e.target.value)}
                placeholder="Email body..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={sendingGmail}
                className={`inline-flex w-full items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sendingGmail ? 'Sending Gmail...' : 'Review & Send Gmail'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Google Chat Spaces Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <MessageSquare className={`h-5 w-5 ${palette.primaryText}`} />
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Google Chat Spaces
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time Google Workspace Chat rooms for EduPulse partner school staff, clubs, and classrooms.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {chatSpaces.length > 0 && (
              <select
                value={selectedSpace}
                onChange={(e) => handleSelectChatSpace(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {chatSpaces.map((sp) => (
                  <option key={sp.name} value={sp.name}>
                    {sp.displayName} ({sp.spaceType || 'SPACE'})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleLoadChatSpaces}
              disabled={chatLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${chatLoading ? 'animate-spin' : ''}`} />
              <span>Load Chat Spaces</span>
            </button>
          </div>
        </div>

        {chatError && (
          <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-semibold">{chatError}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {!chatNotConfigured ? (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await connectWorkspaceScopes('chat');
                      await handleLoadChatSpaces();
                    } catch (err: unknown) {
                      notify(err instanceof Error ? err.message : 'Google Chat connect cancelled.', 'error');
                    }
                  }}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                >
                  Connect Google Chat Permissions
                </button>
              ) : (
                <span className="rounded-lg border border-amber-300 bg-white/80 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200">
                  Ask your Google Workspace Administrator to enable Chat API access for your school domain.
                </span>
              )}
            </div>
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          {chatMessages.length === 0 && !chatError ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
              Click <strong>Load Chat Spaces</strong> to view conversations in your Google Workspace Chat spaces.
            </p>
          ) : (
            chatMessages.slice(0, 12).map((cm) => (
              <div
                key={cm.name}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {cm.sender?.displayName || cm.sender?.name || 'Workspace Member'}
                  </span>
                  {cm.createTime && <span>{cm.createTime.slice(0, 16).replace('T', ' ')}</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">{cm.text}</p>
              </div>
            ))
          )}
        </div>

        {selectedSpace && (
          <form onSubmit={handleSendChatMessage} className="mt-4 flex gap-2 text-xs">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Write a message to this Google Chat Space..."
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={!chatInput.trim() || sendingChat}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingChat ? 'Posting...' : 'Send to Chat'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
