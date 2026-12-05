import {
  getConnectedWorkspaceGroups,
  getWorkspaceAccessToken,
  WorkspaceScopeGroup,
} from './firebase';
export const GOOGLE_ADMIN_APP_ACCESS_URL = 'https://admin.google.com/ac/owl/list?tab=configuredApps';

export interface WorkspaceScopeCatalogItem {
  group: Exclude<WorkspaceScopeGroup, 'all'>;
  tier: 'TIER_1_CORE' | 'TIER_2_RESTRICTED';
  title: string;
  scopes: string[];
  purpose: string;
}

export const GOOGLE_WORKSPACE_SCOPE_CATALOG: WorkspaceScopeCatalogItem[] = [
  {
    group: 'picker_drive',
    tier: 'TIER_1_CORE',
    title: 'Google Picker & App-Created Drive Files',
    scopes: [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    purpose: 'Select explicitly picked study files and save EduPulse-generated Docs or CSV exports.',
  },
  {
    group: 'calendar',
    tier: 'TIER_1_CORE',
    title: 'Google Calendar Events',
    scopes: ['https://www.googleapis.com/auth/calendar.events'],
    purpose: 'View upcoming academic schedules and sync school events or assignment due dates.',
  },
  {
    group: 'docs_forms',
    tier: 'TIER_1_CORE',
    title: 'Google Docs & Forms Assessments',
    scopes: [
      'https://www.googleapis.com/auth/documents',
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/forms.body',
      'https://www.googleapis.com/auth/forms.responses.readonly',
    ],
    purpose: 'Read attached syllabus docs, export study guides, and build/grade Google Form quizzes.',
  },
  {
    group: 'sheets',
    tier: 'TIER_1_CORE',
    title: 'Google Sheets Gradebook & Data Sync',
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/spreadsheets.readonly',
      'https://www.googleapis.com/auth/drive.file',
    ],
    purpose: 'Read spreadsheet data into Hope Drive and export live gradebooks, rosters, and attendance sheets.',
  },
  {
    group: 'slides',
    tier: 'TIER_1_CORE',
    title: 'Google Slides Lesson Decks',
    scopes: [
      'https://www.googleapis.com/auth/presentations',
      'https://www.googleapis.com/auth/presentations.readonly',
      'https://www.googleapis.com/auth/drive.file',
    ],
    purpose: 'Create classroom presentation decks and inspect lecture slides inside Hope Drive.',
  },
  {
    group: 'meet',
    tier: 'TIER_1_CORE',
    title: 'Google Meet Live Classrooms',
    scopes: [
      'https://www.googleapis.com/auth/meetings.space.created',
      'https://www.googleapis.com/auth/meetings.space.readonly',
      'https://www.googleapis.com/auth/meetings.space.settings',
    ],
    purpose: 'Create instant Google Meet virtual seminar links for calendar sessions, classes, and notices.',
  },
  {
    group: 'contacts',
    tier: 'TIER_1_CORE',
    title: 'Google Contacts & Campus Directory',
    scopes: [
      'https://www.googleapis.com/auth/contacts.readonly',
      'https://www.googleapis.com/auth/directory.readonly',
      'https://www.googleapis.com/auth/contacts',
    ],
    purpose: 'Look up verified school faculty and colleague emails when drafting Gmail notices or calendar invites.',
  },
  {
    group: 'tasks',
    tier: 'TIER_1_CORE',
    title: 'Google Tasks StudyFlow',
    scopes: ['https://www.googleapis.com/auth/tasks'],
    purpose: 'Synchronize student StudyFlow revision blocks with Google Tasks.',
  },
  {
    group: 'classroom',
    tier: 'TIER_1_CORE',
    title: 'Google Classroom Sync',
    scopes: [
      'https://www.googleapis.com/auth/classroom.courses.readonly',
      'https://www.googleapis.com/auth/classroom.coursework.students',
      'https://www.googleapis.com/auth/classroom.announcements',
      'https://www.googleapis.com/auth/classroom.rosters.readonly',
      'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
    ],
    purpose: 'Read enrolled classes/rosters, publish coursework, post notices, and review student submissions.',
  },
  {
    group: 'calendar_gmail',
    tier: 'TIER_2_RESTRICTED',
    title: 'Gmail Notice Dispatch & Inbox (Restricted)',
    scopes: [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ],
    purpose: 'Optional staff communication tier to inspect recent school emails and send confirmed notices.',
  },
  {
    group: 'chat',
    tier: 'TIER_2_RESTRICTED',
    title: 'Google Chat Spaces (Org Accounts)',
    scopes: [
      'https://www.googleapis.com/auth/chat.spaces.readonly',
      'https://www.googleapis.com/auth/chat.messages.readonly',
      'https://www.googleapis.com/auth/chat.messages.create',
    ],
    purpose: 'Optional Workspace organization tier for faculty and class Chat Spaces.',
  },
];

export interface GoogleCalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end?: string;
  location?: string;
  description?: string;
  htmlLink?: string;
}

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  url: string;
}

export interface GmailSummary {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export interface GoogleTaskList {
  id: string;
  title: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: 'needsAction' | 'completed';
  webViewLink?: string;
}

export interface GoogleChatSpace {
  name: string;
  displayName: string;
  spaceType?: string;
}

export interface GoogleChatMessage {
  name: string;
  text: string;
  createTime?: string;
  sender?: {
    name?: string;
    displayName?: string;
    type?: string;
  };
}

export interface ClassroomCourse {
  id: string;
  name: string;
  section?: string;
  room?: string;
  courseState?: string;
  alternateLink?: string;
}

export interface ClassroomCourseWork {
  id: string;
  courseId: string;
  title: string;
  description?: string;
  maxPoints?: number;
  state?: string;
  alternateLink?: string;
  dueDate?: { year: number; month: number; day: number };
}

export interface ClassroomAnnouncement {
  id: string;
  text: string;
  updateTime?: string;
  alternateLink?: string;
}

export interface ClassroomStudent {
  userId: string;
  profile?: {
    id?: string;
    name?: { fullName?: string };
    emailAddress?: string;
  };
}

export interface ClassroomSubmission {
  id: string;
  userId: string;
  state: string;
  assignedGrade?: number;
  draftGrade?: number;
  alternateLink?: string;
}

export interface GoogleFormSummary {
  formId: string;
  title: string;
  description?: string;
  responderUri?: string;
  isQuiz?: boolean;
  itemsCount: number;
}

export interface GoogleFormResponseItem {
  responseId: string;
  respondentEmail?: string;
  lastSubmittedTime?: string;
  totalScore?: number;
}

export interface GoogleSheetSummary {
  spreadsheetId: string;
  title: string;
  url: string;
  sheetTitles: string[];
}

export interface GoogleSlideDeckSummary {
  presentationId: string;
  title: string;
  url: string;
  slideCount: number;
}

export interface GoogleMeetSpaceInfo {
  name: string;
  meetingUri: string;
  meetingCode: string;
  accessType: string;
}

export interface GoogleContactItem {
  resourceName: string;
  displayName: string;
  email: string;
  phone?: string;
  organization?: string;
}

function requireToken(...acceptedGroups: WorkspaceScopeGroup[]): string {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new Error('WORKSPACE_AUTH_REQUIRED');
  }
  if (acceptedGroups.length > 0) {
    const connected = getConnectedWorkspaceGroups();
    const isTier1Satisfied =
      connected.includes('tier1') &&
      acceptedGroups.some((g) =>
        [
          'picker_drive',
          'calendar',
          'docs_forms',
          'sheets',
          'slides',
          'meet',
          'contacts',
          'tasks',
          'classroom',
          'tier1',
        ].includes(g)
      );
    const hasDirectMatch =
      connected.includes('all') ||
      isTier1Satisfied ||
      acceptedGroups.some((g) => connected.includes(g));
    if (!hasDirectMatch) {
      throw new Error('WORKSPACE_AUTH_REQUIRED');
    }
  }
  return token;
}

async function parseGoogleError(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string; details?: Array<{ reason?: string }> };
  };
  const message = body?.error?.message || fallback;
  const statusStr = body?.error?.status || '';
  const hasInsufficientScope =
    res.status === 401 ||
    (res.status === 403 &&
      (message.toLowerCase().includes('insufficient') ||
        statusStr === 'PERMISSION_DENIED' ||
        body?.error?.details?.some((d) => d.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')));

  const isChatConfigError =
    res.status === 404 || message.toLowerCase().includes('chat app not found');
  if (hasInsufficientScope && !isChatConfigError) {
    return new Error('WORKSPACE_AUTH_REQUIRED');
  }
  return new Error(`${message} (${res.status})`);
}

// ---------------------------------------------------------------------------
// Google Calendar API
// ---------------------------------------------------------------------------
export async function listGoogleCalendarEvents(): Promise<GoogleCalendarEventItem[]> {
  const token = requireToken('calendar', 'calendar_gmail', 'tier1');
  const timeMin = new Date(Date.now() - 14 * 86400_000).toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=${encodeURIComponent(timeMin)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Calendar API error');
  }
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      location?: string;
      description?: string;
      htmlLink?: string;
      start?: { date?: string; dateTime?: string };
      end?: { date?: string; dateTime?: string };
    }>;
  };
  return (data.items || []).map((item) => ({
    id: item.id,
    summary: item.summary || 'Untitled Event',
    start: item.start?.date || item.start?.dateTime?.slice(0, 10) || '',
    end: item.end?.date || item.end?.dateTime?.slice(0, 10),
    location: item.location,
    description: item.description,
    htmlLink: item.htmlLink,
  }));
}

export async function pushEventToGoogleCalendar(input: {
  summary: string;
  date: string;
  endDate?: string;
  time?: string;
  leadMinutes?: number;
  location?: string;
  description?: string;
}): Promise<{ id: string; htmlLink?: string }> {
  const token = requireToken('calendar', 'calendar_gmail', 'tier1');
  let startObj: { date?: string; dateTime?: string } = { date: input.date };
  let endObj: { date?: string; dateTime?: string } = { date: input.endDate || input.date };

  if (input.time && /^\d{2}:\d{2}$/.test(input.time.trim())) {
    const startDate = new Date(`${input.date}T${input.time.trim()}:00`);
    if (!Number.isNaN(startDate.getTime())) {
      const endDate = new Date(startDate.getTime() + 60 * 60_000);
      startObj = { dateTime: startDate.toISOString() };
      endObj = { dateTime: endDate.toISOString() };
    }
  }

  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: input.summary,
      location: input.location || 'EduPulse Partner Campus',
      description: input.description || 'Synced from EduPulse',
      start: startObj,
      end: endObj,
      ...(typeof input.leadMinutes === 'number'
        ? {
            reminders: {
              useDefault: false,
              overrides: [{ method: 'popup', minutes: Math.max(0, Math.min(10080, Math.round(input.leadMinutes))) }],
            },
          }
        : {}),
    }),
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to create Google Calendar event');
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Google Picker & Drive File Upload (NO developer key used)
// ---------------------------------------------------------------------------
export function openGoogleDrivePicker(
  mode: 'all' | 'docs' | 'forms' | 'sheets' | 'slides' = 'all'
): Promise<PickedDriveFile | null> {
  const token = requireToken('picker_drive');
  return new Promise((resolve, reject) => {
    const w = window as unknown as {
      gapi?: { load: (name: string, cb: () => void) => void };
      google?: {
        picker: {
          PickerBuilder: new () => {
            addView: (v: unknown) => unknown;
            setOAuthToken: (t: string) => unknown;
            setCallback: (
              cb: (data: {
                action: string;
                docs?: Array<{ id: string; name: string; mimeType: string; url: string }>;
              }) => void
            ) => unknown;
            setOrigin: (o: string) => unknown;
            build: () => { setVisible: (v: boolean) => void };
          };
          DocsView: new (viewId?: unknown) => {
            setMimeTypes: (mimes: string) => unknown;
          };
          ViewId: { DOCS: unknown; FORMS?: unknown };
          Action: { PICKED: string; CANCEL: string };
        };
      };
    };

    if (!w.gapi) {
      reject(new Error('Google Picker script is still loading. Please try again in a moment.'));
      return;
    }

    w.gapi.load('picker', () => {
      try {
        const pickerOrigin =
          window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
            ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
            : window.location.origin;

        const googlePicker = w.google?.picker;
        if (!googlePicker) {
          reject(new Error('Google Picker library unavailable.'));
          return;
        }

        const builder = new googlePicker.PickerBuilder();
        if (mode === 'forms' && googlePicker.DocsView) {
          const formsView = new googlePicker.DocsView(googlePicker.ViewId.DOCS);
          formsView.setMimeTypes('application/vnd.google-apps.form');
          builder.addView(formsView);
        } else if (mode === 'docs' && googlePicker.DocsView) {
          const docsView = new googlePicker.DocsView(googlePicker.ViewId.DOCS);
          docsView.setMimeTypes('application/vnd.google-apps.document');
          builder.addView(docsView);
        } else if (mode === 'sheets' && googlePicker.DocsView) {
          const sheetsView = new googlePicker.DocsView(googlePicker.ViewId.DOCS);
          sheetsView.setMimeTypes('application/vnd.google-apps.spreadsheet');
          builder.addView(sheetsView);
        } else if (mode === 'slides' && googlePicker.DocsView) {
          const slidesView = new googlePicker.DocsView(googlePicker.ViewId.DOCS);
          slidesView.setMimeTypes('application/vnd.google-apps.presentation');
          builder.addView(slidesView);
        } else {
          builder.addView(googlePicker.ViewId.DOCS);
        }

        builder.setOAuthToken(token);
        builder.setOrigin(pickerOrigin);
        builder.setCallback((data) => {
          if (data.action === googlePicker.Action.PICKED && data.docs?.[0]) {
            const doc = data.docs[0];
            resolve({
              id: doc.id,
              name: doc.name,
              mimeType: doc.mimeType,
              url: doc.url,
            });
          } else if (data.action === googlePicker.Action.CANCEL) {
            resolve(null);
          }
        });
        const picker = builder.build();
        picker.setVisible(true);
      } catch (err) {
        reject(err);
      }
    });
  });
}

export async function uploadToGoogleDrive(input: {
  name: string;
  content: string;
  mimeType: string;
}): Promise<{ id: string; name: string; webViewLink?: string }> {
  const token = requireToken('picker_drive');
  const boundary = 'edupulse_boundary_' + Date.now();
  const metadata = JSON.stringify({
    name: input.name,
    mimeType: input.mimeType,
  });

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${input.mimeType}\r\n\r\n` +
    `${input.content}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Google Drive upload failed');
  }
  return res.json();
}

export async function uploadBinaryToGoogleDrive(
  file: File
): Promise<{ id: string; name: string; webViewLink?: string; mimeType?: string }> {
  const token = requireToken('picker_drive');
  const metadata = new Blob(
    [
      JSON.stringify({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
      }),
    ],
    { type: 'application/json' }
  );
  const form = new FormData();
  form.append('metadata', metadata);
  form.append('file', file);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Google Drive file upload failed');
  }
  return res.json();
}

export async function readGoogleDriveFileBuffer(
  fileId: string,
  mimeType = ''
): Promise<{ buffer: ArrayBuffer; mimeType: string }> {
  const token = requireToken('picker_drive');
  const safeId = encodeURIComponent(fileId.trim());
  const lower = mimeType.toLowerCase();

  let targetUrl = `https://www.googleapis.com/drive/v3/files/${safeId}?alt=media`;
  let effectiveMime = mimeType || 'application/octet-stream';

  if (lower === 'application/vnd.google-apps.document') {
    targetUrl = `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=${encodeURIComponent('text/html')}`;
    effectiveMime = 'text/html';
  } else if (lower === 'application/vnd.google-apps.spreadsheet') {
    targetUrl = `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=${encodeURIComponent('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}`;
    effectiveMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else if (lower === 'application/vnd.google-apps.presentation') {
    targetUrl = `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=${encodeURIComponent('application/pdf')}`;
    effectiveMime = 'application/pdf';
  }

  const res = await fetch(targetUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Unable to read Google Drive file content');
  }
  const buffer = await res.arrayBuffer();
  return { buffer, mimeType: effectiveMime };
}

// ---------------------------------------------------------------------------
// Google Docs API (Create & Read)
// ---------------------------------------------------------------------------
export async function exportToGoogleDoc(input: {
  title: string;
  bodyText: string;
}): Promise<{ documentId: string; title: string; url: string }> {
  const token = requireToken('docs_forms');
  const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: input.title }),
  });

  if (!createRes.ok) {
    throw await parseGoogleError(createRes, 'Failed to create Google Doc');
  }
  const created = (await createRes.json()) as { documentId: string; title: string };

  if (input.bodyText.trim()) {
    const updateRes = await fetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(created.documentId)}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: input.bodyText,
              },
            },
          ],
        }),
      }
    );
    if (!updateRes.ok) {
      throw await parseGoogleError(updateRes, 'Failed to populate Google Doc');
    }
  }

  return {
    documentId: created.documentId,
    title: created.title,
    url: `https://docs.google.com/document/d/${created.documentId}/edit`,
  };
}

export async function readGoogleDocPlainText(
  documentId: string
): Promise<{ title: string; text: string }> {
  const token = requireToken('docs_forms');
  const res = await fetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId.trim())}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Unable to read Google Doc');
  }
  const doc = (await res.json()) as {
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    };
  };

  const parts: string[] = [];
  for (const block of doc.body?.content || []) {
    if (block.paragraph?.elements) {
      const line = block.paragraph.elements.map((e) => e.textRun?.content || '').join('');
      if (line) parts.push(line);
    }
  }

  return {
    title: doc.title || 'Google Document',
    text: parts.join(''),
  };
}

export async function readGoogleDocRichHtml(
  documentId: string
): Promise<{ html: string; text: string }> {
  const cleanId = documentId.trim();
  try {
    const token = requireToken('picker_drive');
    const exportRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/export?mimeType=${encodeURIComponent('text/html')}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (exportRes.ok) {
      const html = await exportRes.text();
      const plain = html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return { html, text: plain };
    }
  } catch {
    // Fallback to plain Google Docs reader
  }
  const plainDoc = await readGoogleDocPlainText(cleanId);
  return {
    html: plainDoc.text
      .split(/\n{2,}/)
      .map((p) => `<p>${p.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
      .join('\n'),
    text: plainDoc.text,
  };
}

// ---------------------------------------------------------------------------
// Gmail API (Read & Send)
// ---------------------------------------------------------------------------
export async function listRecentGmailMessages(maxResults = 8): Promise<GmailSummary[]> {
  const token = requireToken('calendar_gmail');
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!listRes.ok) {
    throw await parseGoogleError(listRes, 'Gmail list error');
  }
  const listData = (await listRes.json()) as { messages?: Array<{ id: string }> };
  const ids = (listData.messages || []).slice(0, maxResults);

  const details = await Promise.all(
    ids.map(async ({ id }) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!msgRes.ok) return null;
      const msgData = (await msgRes.json()) as {
        id: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      };
      const hdr = (name: string) =>
        msgData.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id: msgData.id,
        subject: hdr('Subject') || '(No subject)',
        from: hdr('From') || 'Unknown sender',
        date: hdr('Date') || '',
        snippet: msgData.snippet || '',
      };
    })
  );

  return details.filter((d): d is GmailSummary => d !== null);
}

export async function sendGmailMessage(input: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  const token = requireToken('calendar_gmail');
  const subjectBytes = new TextEncoder().encode(input.subject);
  let subjBinary = '';
  for (let i = 0; i < subjectBytes.length; i += 1) {
    subjBinary += String.fromCharCode(subjectBytes[i]);
  }
  const encodedSubject = /[^\x20-\x7E]/.test(input.subject)
    ? `=?UTF-8?B?${btoa(subjBinary)}?=`
    : input.subject;

  const rawMessage = [
    `To: ${input.to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    input.body,
  ].join('\r\n');

  const bytes = new TextEncoder().encode(rawMessage);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encoded }),
  });

  if (!res.ok) {
    throw await parseGoogleError(res, 'Gmail send failed');
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Google Tasks API
// ---------------------------------------------------------------------------
export async function listGoogleTaskLists(): Promise<GoogleTaskList[]> {
  const token = requireToken('tasks');
  const res = await fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Google Tasks list fetch failed');
  }
  const data = (await res.json()) as { items?: GoogleTaskList[] };
  return data.items || [];
}

export async function listGoogleTasks(taskListId = '@default'): Promise<GoogleTaskItem[]> {
  const token = requireToken('tasks');
  const safeListId = encodeURIComponent(taskListId.trim());
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks?showCompleted=true&maxResults=30`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Google Tasks items fetch failed');
  }
  const data = (await res.json()) as { items?: GoogleTaskItem[] };
  return data.items || [];
}

export async function createGoogleTask(input: {
  taskListId?: string;
  title: string;
  notes?: string;
  dueDate?: string;
}): Promise<GoogleTaskItem> {
  const token = requireToken('tasks');
  const safeListId = encodeURIComponent((input.taskListId || '@default').trim());
  const res = await fetch(`https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: input.title,
      notes: input.notes || 'Synced from EduPulse StudyFlow',
      ...(input.dueDate ? { due: `${input.dueDate.slice(0, 10)}T23:59:00.000Z` } : {}),
    }),
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to create Google Task');
  }
  return res.json();
}

export async function updateGoogleTask(input: {
  taskListId?: string;
  taskId: string;
  status: 'needsAction' | 'completed';
}): Promise<GoogleTaskItem> {
  const token = requireToken('tasks');
  const safeListId = encodeURIComponent((input.taskListId || '@default').trim());
  const safeTaskId = encodeURIComponent(input.taskId.trim());
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks/${safeTaskId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        status: input.status,
      }),
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to update Google Task');
  }
  return res.json();
}

export async function deleteGoogleTask(input: {
  taskListId?: string;
  taskId: string;
}): Promise<void> {
  const token = requireToken('tasks');
  const safeListId = encodeURIComponent((input.taskListId || '@default').trim());
  const safeTaskId = encodeURIComponent(input.taskId.trim());
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks/${safeTaskId}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to delete Google Task');
  }
}

// ---------------------------------------------------------------------------
// Google Chat API
// ---------------------------------------------------------------------------
export async function listChatSpaces(): Promise<GoogleChatSpace[]> {
  const token = requireToken('chat');
  const res = await fetch('https://chat.googleapis.com/v1/spaces?pageSize=25', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = body?.error?.message || '';
    if (res.status === 404 || msg.toLowerCase().includes('chat app not found')) {
      throw new Error(
        'CHAT_APP_NOT_CONFIGURED: Chat Space is not enabled for this Workspace organization yet. Ask your school IT administrator to enable Google Chat for your domain.'
      );
    }
    throw await parseGoogleError(
      new Response(JSON.stringify(body), { status: res.status }),
      'Google Chat Spaces error'
    );
  }
  const data = (await res.json()) as {
    spaces?: Array<{ name: string; displayName?: string; spaceType?: string }>;
  };
  return (data.spaces || []).map((s) => ({
    name: s.name,
    displayName: s.displayName || s.name,
    spaceType: s.spaceType,
  }));
}

export async function listChatMessages(spaceName: string): Promise<GoogleChatMessage[]> {
  const token = requireToken('chat');
  const cleanSpace = spaceName.trim().startsWith('spaces/')
    ? spaceName.trim()
    : `spaces/${spaceName.trim()}`;
  const res = await fetch(
    `https://chat.googleapis.com/v1/${cleanSpace}/messages?pageSize=25`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = body?.error?.message || '';
    if (res.status === 404 || msg.toLowerCase().includes('chat app not found')) {
      throw new Error(
        'CHAT_APP_NOT_CONFIGURED: Chat Space is not enabled for this Workspace organization yet. Ask your school IT administrator to enable Google Chat for your domain.'
      );
    }
    throw new Error(msg || `Google Chat messages error (${res.status})`);
  }
  const data = (await res.json()) as { messages?: GoogleChatMessage[] };
  return data.messages || [];
}

export async function sendChatMessage(spaceName: string, text: string): Promise<GoogleChatMessage> {
  const token = requireToken('chat');
  const cleanSpace = spaceName.trim().startsWith('spaces/')
    ? spaceName.trim()
    : `spaces/${spaceName.trim()}`;
  const res = await fetch(`https://chat.googleapis.com/v1/${cleanSpace}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = body?.error?.message || '';
    if (res.status === 404 || msg.toLowerCase().includes('chat app not found')) {
      throw new Error(
        'CHAT_APP_NOT_CONFIGURED: Chat Space is not enabled for this Workspace organization yet. Ask your school IT administrator to enable Google Chat for your domain.'
      );
    }
    throw new Error(msg || `Failed to send Google Chat message (${res.status})`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Google Classroom API (Two-Way Sync)
// ---------------------------------------------------------------------------
export async function listClassroomCourses(): Promise<ClassroomCourse[]> {
  const token = requireToken('classroom');
  const res = await fetch('https://classroom.googleapis.com/v1/courses?pageSize=30', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Classroom courses fetch failed');
  }
  const data = (await res.json()) as { courses?: ClassroomCourse[] };
  return data.courses || [];
}

export async function listClassroomCourseWork(courseId: string): Promise<ClassroomCourseWork[]> {
  const token = requireToken('classroom');
  const safeCourseId = encodeURIComponent(courseId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork?pageSize=25`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Classroom coursework fetch failed');
  }
  const data = (await res.json()) as { courseWork?: ClassroomCourseWork[] };
  return data.courseWork || [];
}

export async function createClassroomCourseWork(
  courseId: string,
  input: {
    title: string;
    description: string;
    maxPoints: number;
    dueDateIso?: string;
  }
): Promise<ClassroomCourseWork> {
  const token = requireToken('classroom');
  const safeCourseId = encodeURIComponent(courseId.trim());
  let dueDateObj: { year: number; month: number; day: number } | undefined;
  if (input.dueDateIso && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDateIso)) {
    const [y, m, d] = input.dueDateIso.split('-').map(Number);
    dueDateObj = { year: y, month: m, day: d };
  }

  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: input.title,
        description: input.description,
        workType: 'ASSIGNMENT',
        state: 'PUBLISHED',
        maxPoints: input.maxPoints,
        ...(dueDateObj
          ? {
              dueDate: dueDateObj,
              dueTime: { hours: 23, minutes: 59 },
            }
          : {}),
      }),
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to publish coursework to Google Classroom');
  }
  return res.json();
}

export async function listClassroomAnnouncements(
  courseId: string
): Promise<ClassroomAnnouncement[]> {
  const token = requireToken('classroom');
  const safeCourseId = encodeURIComponent(courseId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/announcements?pageSize=20`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Classroom announcements fetch failed');
  }
  const data = (await res.json()) as { announcements?: ClassroomAnnouncement[] };
  return data.announcements || [];
}

export async function createClassroomAnnouncement(
  courseId: string,
  text: string
): Promise<ClassroomAnnouncement> {
  const token = requireToken('classroom');
  const safeCourseId = encodeURIComponent(courseId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/announcements`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, state: 'PUBLISHED' }),
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to post Google Classroom announcement');
  }
  return res.json();
}

export async function listClassroomStudents(courseId: string): Promise<ClassroomStudent[]> {
  const token = requireToken('classroom');
  const safeCourseId = encodeURIComponent(courseId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/students?pageSize=50`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Classroom students fetch failed');
  }
  const data = (await res.json()) as { students?: ClassroomStudent[] };
  return data.students || [];
}

export async function listClassroomSubmissions(
  courseId: string,
  courseWorkId: string
): Promise<ClassroomSubmission[]> {
  const token = requireToken('classroom');
  const safeCourseId = encodeURIComponent(courseId.trim());
  const safeWorkId = encodeURIComponent(courseWorkId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork/${safeWorkId}/studentSubmissions?pageSize=50`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Classroom student submissions fetch failed');
  }
  const data = (await res.json()) as { studentSubmissions?: ClassroomSubmission[] };
  return data.studentSubmissions || [];
}

// ---------------------------------------------------------------------------
// Google Forms API (Quiz Builder, Reader & Response Grading)
// ---------------------------------------------------------------------------
export async function getGoogleForm(formId: string): Promise<GoogleFormSummary> {
  const token = requireToken('docs_forms');
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to fetch Google Form');
  }
  const data = (await res.json()) as {
    formId: string;
    responderUri?: string;
    info?: { title?: string; description?: string };
    settings?: { quizSettings?: { isQuiz?: boolean } };
    items?: unknown[];
  };
  return {
    formId: data.formId,
    title: data.info?.title || 'Untitled Form',
    description: data.info?.description,
    responderUri: data.responderUri,
    isQuiz: Boolean(data.settings?.quizSettings?.isQuiz),
    itemsCount: data.items?.length || 0,
  };
}

export interface GoogleFormQuestionDetail {
  id: string;
  title: string;
  type: 'choice' | 'checkbox' | 'text';
  options: string[];
  required: boolean;
  points?: number;
}

export async function readGoogleFormFull(formId: string): Promise<{
  formId: string;
  title: string;
  description: string;
  responderUri?: string;
  isQuiz: boolean;
  questions: GoogleFormQuestionDetail[];
}> {
  const token = requireToken('docs_forms');
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to read Google Form questions');
  }
  const data = (await res.json()) as {
    formId: string;
    responderUri?: string;
    info?: { title?: string; description?: string };
    settings?: { quizSettings?: { isQuiz?: boolean } };
    items?: Array<{
      itemId?: string;
      title?: string;
      questionItem?: {
        question?: {
          questionId?: string;
          required?: boolean;
          grading?: { pointValue?: number };
          choiceQuestion?: {
            type?: 'RADIO' | 'CHECKBOX' | 'DROP_DOWN';
            options?: Array<{ value?: string }>;
          };
          textQuestion?: { paragraph?: boolean };
        };
      };
    }>;
  };

  const questions: GoogleFormQuestionDetail[] = [];
  for (const item of data.items || []) {
    const q = item.questionItem?.question;
    if (!q || !item.title) continue;
    const choiceType = q.choiceQuestion?.type;
    const options = (q.choiceQuestion?.options || [])
      .map((o) => String(o.value || '').trim())
      .filter(Boolean);
    questions.push({
      id: q.questionId || item.itemId || `gf_${questions.length + 1}`,
      title: item.title,
      type: choiceType === 'CHECKBOX' ? 'checkbox' : options.length > 0 ? 'choice' : 'text',
      options,
      required: Boolean(q.required),
      points: q.grading?.pointValue,
    });
  }

  return {
    formId: data.formId,
    title: data.info?.title || 'Google Form',
    description: data.info?.description || '',
    responderUri: data.responderUri,
    isQuiz: Boolean(data.settings?.quizSettings?.isQuiz),
    questions,
  };
}

export async function createGoogleFormQuiz(input: {
  title: string;
  description?: string;
  questions: Array<{
    question: string;
    options: string[];
    correctAnswer?: string;
    points?: number;
  }>;
}): Promise<GoogleFormSummary> {
  const token = requireToken('docs_forms');
  const createRes = await fetch('https://forms.googleapis.com/v1/forms', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      info: {
        title: input.title.trim(),
        documentTitle: input.title.trim(),
      },
    }),
  });
  if (!createRes.ok) {
    throw await parseGoogleError(createRes, 'Failed to create Google Form');
  }
  const created = (await createRes.json()) as {
    formId: string;
    responderUri?: string;
  };
  const safeFormId = encodeURIComponent(created.formId.trim());

  const requests: Array<Record<string, unknown>> = [
    {
      updateSettings: {
        settings: { quizSettings: { isQuiz: true } },
        updateMask: 'quizSettings.isQuiz',
      },
    },
  ];

  if (input.description?.trim()) {
    requests.push({
      updateFormInfo: {
        info: { description: input.description.trim() },
        updateMask: 'description',
      },
    });
  }

  input.questions.forEach((q, idx) => {
    const cleanOptions = (q.options || [])
      .map((o) => o.trim())
      .filter(Boolean);
    const uniqueOptions = Array.from(new Set(cleanOptions)).slice(0, 6);
    if (uniqueOptions.length < 2) return;

    const correctValue =
      q.correctAnswer && uniqueOptions.includes(q.correctAnswer.trim())
        ? q.correctAnswer.trim()
        : uniqueOptions[0];

    requests.push({
      createItem: {
        item: {
          title: q.question.trim(),
          questionItem: {
            question: {
              required: true,
              grading: {
                pointValue: Number(q.points) || 5,
                correctAnswers: {
                  answers: [{ value: correctValue }],
                },
              },
              choiceQuestion: {
                type: 'RADIO',
                options: uniqueOptions.map((value) => ({ value })),
                shuffle: false,
              },
            },
          },
        },
        location: { index: idx },
      },
    });
  });

  if (requests.length > 0) {
    const batchRes = await fetch(
      `https://forms.googleapis.com/v1/forms/${safeFormId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests }),
      }
    );
    if (!batchRes.ok) {
      throw await parseGoogleError(batchRes, 'Failed to add quiz questions to Google Form');
    }
  }

  return getGoogleForm(created.formId);
}

export async function listGoogleFormResponses(
  formId: string
): Promise<GoogleFormResponseItem[]> {
  const token = requireToken('docs_forms');
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}/responses`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to fetch Google Form responses');
  }
  const data = (await res.json()) as {
    responses?: Array<{
      responseId: string;
      respondentEmail?: string;
      lastSubmittedTime?: string;
      totalScore?: number;
    }>;
  };
  return (data.responses || []).map((r) => ({
    responseId: r.responseId,
    respondentEmail: r.respondentEmail || 'Student Respondent',
    lastSubmittedTime: r.lastSubmittedTime,
    totalScore: r.totalScore,
  }));
}

// ---------------------------------------------------------------------------
// Google Sheets API v4
// ---------------------------------------------------------------------------
export async function createGoogleSpreadsheet(input: {
  title: string;
  sheetTitle?: string;
  headers?: string[];
  rows?: Array<Array<string | number>>;
}): Promise<GoogleSheetSummary> {
  const token = requireToken('sheets', 'tier1');
  const tabName = (input.sheetTitle || 'EduPulse').trim().slice(0, 40) || 'EduPulse';
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: input.title.trim().slice(0, 140) || 'EduPulse Sheet' },
      sheets: [{ properties: { title: tabName } }],
    }),
  });
  if (!createRes.ok) {
    throw await parseGoogleError(createRes, 'Failed to create Google Spreadsheet');
  }
  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const valuesToWrite: Array<Array<string | number>> = [];
  if (input.headers && input.headers.length > 0) {
    valuesToWrite.push(input.headers);
  }
  if (input.rows && input.rows.length > 0) {
    valuesToWrite.push(...input.rows);
  }

  if (valuesToWrite.length > 0) {
    const range = encodeURIComponent(`${tabName}!A1`);
    const updateRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: valuesToWrite }),
      }
    );
    if (!updateRes.ok) {
      throw await parseGoogleError(updateRes, 'Failed to populate Google Spreadsheet rows');
    }
  }

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || input.title,
    url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheetTitles: (created.sheets || []).map((s) => s.properties?.title || tabName),
  };
}

export async function readGoogleSpreadsheetValues(
  spreadsheetId: string,
  range = 'A1:Z50'
): Promise<{ title: string; values: string[][] }> {
  const token = requireToken('sheets', 'tier1');
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}?fields=properties.title,sheets.properties.title`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!metaRes.ok) {
    throw await parseGoogleError(metaRes, 'Unable to load Google Spreadsheet metadata');
  }
  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const firstTab = meta.sheets?.[0]?.properties?.title;
  const fullRange = range.includes('!') ? range : firstTab ? `${firstTab}!${range}` : range;
  const valRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${encodeURIComponent(fullRange)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!valRes.ok) {
    throw await parseGoogleError(valRes, 'Unable to read Google Spreadsheet values');
  }
  const valData = (await valRes.json()) as { values?: string[][] };
  return {
    title: meta.properties?.title || 'Google Spreadsheet',
    values: Array.isArray(valData.values) ? valData.values : [],
  };
}

// ---------------------------------------------------------------------------
// Google Slides API v1
// ---------------------------------------------------------------------------
export async function createGooglePresentation(input: {
  title: string;
  slides?: Array<{ title: string; body: string }>;
}): Promise<GoogleSlideDeckSummary> {
  const token = requireToken('slides', 'tier1');
  const createRes = await fetch('https://slides.googleapis.com/v1/presentations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: input.title.trim().slice(0, 140) || 'EduPulse Lesson Deck',
    }),
  });
  if (!createRes.ok) {
    throw await parseGoogleError(createRes, 'Failed to create Google Slides deck');
  }
  const created = (await createRes.json()) as {
    presentationId: string;
    title?: string;
    slides?: Array<{ objectId: string }>;
  };

  const slidesInput = (input.slides || []).slice(0, 12);
  if (slidesInput.length > 0) {
    const createRequests: Array<Record<string, unknown>> = slidesInput.map((_s, idx) => ({
      createSlide: {
        objectId: `edupulse_slide_${idx}_${Date.now()}`,
        insertionIndex: idx + 1,
        slideLayoutReference: { predefinedLayout: 'TITLE_AND_BODY' },
      },
    }));

    const batchCreateRes = await fetch(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(created.presentationId)}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests: createRequests }),
      }
    );

    if (batchCreateRes.ok) {
      const presRes = await fetch(
        `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(created.presentationId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (presRes.ok) {
        const presData = (await presRes.json()) as {
          slides?: Array<{
            objectId: string;
            pageElements?: Array<{
              objectId: string;
              shape?: { placeholder?: { type?: string } };
            }>;
          }>;
        };
        const textRequests: Array<Record<string, unknown>> = [];
        slidesInput.forEach((slideSpec, idx) => {
          const slideObj = presData.slides?.[idx + 1];
          if (!slideObj?.pageElements) return;
          const titleEl = slideObj.pageElements.find(
            (el) => el.shape?.placeholder?.type === 'TITLE' || el.shape?.placeholder?.type === 'CENTERED_TITLE'
          );
          const bodyEl = slideObj.pageElements.find(
            (el) => el.shape?.placeholder?.type === 'BODY'
          );
          if (titleEl?.objectId && slideSpec.title.trim()) {
            textRequests.push({
              insertText: {
                objectId: titleEl.objectId,
                insertionIndex: 0,
                text: slideSpec.title.trim(),
              },
            });
          }
          if (bodyEl?.objectId && slideSpec.body.trim()) {
            textRequests.push({
              insertText: {
                objectId: bodyEl.objectId,
                insertionIndex: 0,
                text: slideSpec.body.trim(),
              },
            });
          }
        });
        if (textRequests.length > 0) {
          await fetch(
            `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(created.presentationId)}:batchUpdate`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ requests: textRequests }),
            }
          ).catch(() => {});
        }
      }
    }
  }

  return {
    presentationId: created.presentationId,
    title: created.title || input.title,
    url: `https://docs.google.com/presentation/d/${created.presentationId}/edit`,
    slideCount: 1 + slidesInput.length,
  };
}

export interface GoogleSlideExtracted {
  title: string;
  bodyLines: string[];
  notes?: string;
  backgroundColor?: string;
  backgroundImageUrl?: string;
  mediaItems?: Array<{ type: 'image' | 'video'; src: string; name: string }>;
}

interface GoogleSlidePageElementRaw {
  title?: string;
  description?: string;
  shape?: {
    placeholder?: { type?: string };
    text?: {
      textElements?: Array<{ textRun?: { content?: string } }>;
    };
  };
  image?: {
    contentUrl?: string;
    sourceUrl?: string;
  };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        text?: {
          textElements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    }>;
  };
  elementGroup?: {
    children?: GoogleSlidePageElementRaw[];
  };
}

function rgbFloatToHex(rgb?: { red?: number; green?: number; blue?: number }): string | undefined {
  if (!rgb) return undefined;
  const toByte = (v?: number) =>
    Math.max(0, Math.min(255, Math.round((typeof v === 'number' ? v : 0) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb.red)}${toByte(rgb.green)}${toByte(rgb.blue)}`.toUpperCase();
}

export async function readGooglePresentation(
  presentationId: string
): Promise<{ title: string; slides: GoogleSlideExtracted[] }> {
  const token = requireToken('slides', 'tier1');
  const safeId = encodeURIComponent(presentationId.trim());
  const res = await fetch(`https://slides.googleapis.com/v1/presentations/${safeId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Unable to read Google Slides presentation');
  }
  const data = (await res.json()) as {
    title?: string;
    slides?: Array<{
      pageElements?: GoogleSlidePageElementRaw[];
      pageProperties?: {
        pageBackgroundFill?: {
          stretchedPictureFill?: { contentUrl?: string };
          solidFill?: { color?: { rgbColor?: { red?: number; green?: number; blue?: number } } };
        };
      };
      slideProperties?: {
        notesPage?: {
          pageElements?: GoogleSlidePageElementRaw[];
        };
      };
    }>;
  };

  const parsedSlides: GoogleSlideExtracted[] = (data.slides || []).map((slide, idx) => {
    let titleText = `Slide ${idx + 1}`;
    const bodyLines: string[] = [];
    const mediaItems: Array<{ type: 'image' | 'video'; src: string; name: string }> = [];
    const seenImages = new Set<string>();

    const walkElements = (elements?: GoogleSlidePageElementRaw[]) => {
      for (const el of elements || []) {
        if (el.shape?.text?.textElements) {
          const txt = el.shape.text.textElements
            .map((te) => te.textRun?.content || '')
            .join('')
            .trim();
          if (txt) {
            const pType = el.shape.placeholder?.type;
            if (pType === 'TITLE' || pType === 'CENTERED_TITLE') {
              titleText = txt;
            } else {
              bodyLines.push(txt);
            }
          }
        }
        if (el.table?.tableRows) {
          for (const row of el.table.tableRows) {
            const rowText = (row.tableCells || [])
              .map((cell) =>
                (cell.text?.textElements || [])
                  .map((te) => te.textRun?.content || '')
                  .join('')
                  .trim()
              )
              .filter(Boolean)
              .join(' | ');
            if (rowText) bodyLines.push(rowText);
          }
        }
        const imgSrc = (el.image?.contentUrl || el.image?.sourceUrl || '').trim();
        if (imgSrc && /^https?:\/\//i.test(imgSrc) && !seenImages.has(imgSrc)) {
          seenImages.add(imgSrc);
          mediaItems.push({
            type: 'image',
            src: imgSrc,
            name: (el.title || el.description || `Slide ${idx + 1} Image ${mediaItems.length + 1}`).trim(),
          });
        }
        if (el.elementGroup?.children?.length) {
          walkElements(el.elementGroup.children);
        }
      }
    };

    walkElements(slide.pageElements);

    const bgFill = slide.pageProperties?.pageBackgroundFill;
    const backgroundImageUrl = bgFill?.stretchedPictureFill?.contentUrl;
    const backgroundColor = rgbFloatToHex(bgFill?.solidFill?.color?.rgbColor);

    const notesParts: string[] = [];
    for (const ne of slide.slideProperties?.notesPage?.pageElements || []) {
      const nTxt = (ne.shape?.text?.textElements || [])
        .map((te) => te.textRun?.content || '')
        .join('')
        .trim();
      if (nTxt && nTxt !== String(idx + 1)) notesParts.push(nTxt);
    }

    return {
      title: titleText,
      bodyLines,
      ...(notesParts.length > 0 ? { notes: notesParts.join(' ') } : {}),
      ...(backgroundColor ? { backgroundColor } : {}),
      ...(backgroundImageUrl ? { backgroundImageUrl } : {}),
      ...(mediaItems.length > 0 ? { mediaItems } : {}),
    };
  });

  return {
    title: data.title || 'Google Slides Presentation',
    slides: parsedSlides,
  };
}

// ---------------------------------------------------------------------------
// Google Meet REST API v2
// ---------------------------------------------------------------------------
export async function createGoogleMeetSpace(input?: {
  accessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
}): Promise<GoogleMeetSpaceInfo> {
  const token = requireToken('meet', 'tier1');
  const res = await fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      input?.accessType
        ? {
            config: {
              accessType: input.accessType,
            },
          }
        : {}
    ),
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to create Google Meet room');
  }
  const data = (await res.json()) as {
    name?: string;
    meetingUri?: string;
    meetingCode?: string;
    config?: { accessType?: string };
  };
  return {
    name: data.name || '',
    meetingUri: data.meetingUri || '',
    meetingCode: data.meetingCode || '',
    accessType: data.config?.accessType || input?.accessType || 'TRUSTED',
  };
}

// ---------------------------------------------------------------------------
// Google Contacts / People API v1
// ---------------------------------------------------------------------------
function mapPersonItem(person: {
  resourceName?: string;
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  phoneNumbers?: Array<{ value?: string }>;
  organizations?: Array<{ name?: string; title?: string }>;
}): GoogleContactItem | null {
  const email = (person.emailAddresses?.[0]?.value || '').trim();
  const displayName = (person.names?.[0]?.displayName || email || '').trim();
  if (!displayName && !email) return null;
  const org = person.organizations?.[0];
  return {
    resourceName: person.resourceName || email || displayName,
    displayName: displayName || email,
    email,
    phone: person.phoneNumbers?.[0]?.value || undefined,
    organization: [org?.title, org?.name].filter(Boolean).join(' · ') || undefined,
  };
}

export async function listGoogleContacts(pageSize = 25): Promise<GoogleContactItem[]> {
  const token = requireToken('contacts', 'tier1');
  const res = await fetch(
    `https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers,organizations&pageSize=${pageSize}&sortOrder=FIRST_NAME_ASCENDING`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to load Google Contacts');
  }
  const data = (await res.json()) as {
    connections?: Array<{
      resourceName?: string;
      names?: Array<{ displayName?: string }>;
      emailAddresses?: Array<{ value?: string }>;
      phoneNumbers?: Array<{ value?: string }>;
      organizations?: Array<{ name?: string; title?: string }>;
    }>;
  };
  return (data.connections || []).map(mapPersonItem).filter((c): c is GoogleContactItem => Boolean(c));
}

export async function searchGoogleContactsAndDirectory(query: string): Promise<GoogleContactItem[]> {
  const token = requireToken('contacts', 'tier1');
  const q = query.trim();
  if (!q) {
    return listGoogleContacts(20);
  }
  const results: GoogleContactItem[] = [];
  const seen = new Set<string>();

  const [personalRes, dirRes] = await Promise.all([
    fetch(
      `https://people.googleapis.com/v1/people:searchContacts?query=${encodeURIComponent(q)}&readMask=names,emailAddresses,phoneNumbers,organizations&pageSize=15`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null),
    fetch(
      `https://people.googleapis.com/v1/people:searchDirectoryPeople?query=${encodeURIComponent(q)}&readMask=names,emailAddresses,phoneNumbers,organizations&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=15`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null),
  ]);

  if (personalRes?.ok) {
    const pJson = (await personalRes.json()) as { results?: Array<{ person?: Parameters<typeof mapPersonItem>[0] }> };
    for (const item of pJson.results || []) {
      if (!item.person) continue;
      const mapped = mapPersonItem(item.person);
      if (mapped && !seen.has(mapped.email || mapped.resourceName)) {
        seen.add(mapped.email || mapped.resourceName);
        results.push(mapped);
      }
    }
  }
  if (dirRes?.ok) {
    const dJson = (await dirRes.json()) as { people?: Array<Parameters<typeof mapPersonItem>[0]> };
    for (const p of dJson.people || []) {
      const mapped = mapPersonItem(p);
      if (mapped && !seen.has(mapped.email || mapped.resourceName)) {
        seen.add(mapped.email || mapped.resourceName);
        results.push(mapped);
      }
    }
  }

  return results;
}

export async function createGoogleContact(input: {
  givenName: string;
  familyName?: string;
  email: string;
  phone?: string;
  organization?: string;
}): Promise<GoogleContactItem> {
  const token = requireToken('contacts');
  const res = await fetch('https://people.googleapis.com/v1/people:createContact', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      names: [{ givenName: input.givenName.trim(), familyName: (input.familyName || '').trim() }],
      emailAddresses: [{ value: input.email.trim(), type: 'work' }],
      ...(input.phone?.trim() ? { phoneNumbers: [{ value: input.phone.trim(), type: 'work' }] } : {}),
      ...(input.organization?.trim()
        ? { organizations: [{ name: input.organization.trim() }] }
        : {}),
    }),
  });
  if (!res.ok) {
    throw await parseGoogleError(res, 'Failed to create Google Contact');
  }
  const created = (await res.json()) as Parameters<typeof mapPersonItem>[0];
  return (
    mapPersonItem(created) || {
      resourceName: input.email,
      displayName: `${input.givenName} ${input.familyName || ''}`.trim(),
      email: input.email,
    }
  );
}

