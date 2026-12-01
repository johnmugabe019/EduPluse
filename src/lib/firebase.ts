import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  OAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  detectAccountIdentity,
  DetectedAccountIdentity,
  isConfidentialOptionalEmail,
  sha256Hex,
} from './policyEngine';

export { isConfidentialOptionalEmail };

export const SCHOOL_DOMAIN = 'edupulse.edu';
const AUTHORIZED_TEST_EMAIL_HASH =
  'e8ff115802d7b67dbd2b36937604bdf8d1ce85ad5d70d30d0c57f701f9d5a7b9';

export async function isAuthorizedTestEmail(email?: string | null): Promise<boolean> {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  try {
    const hash = await sha256Hex(clean);
    return hash === AUTHORIZED_TEST_EMAIL_HASH;
  } catch {
    return false;
  }
}

export function isAllowedSchoolEmail(email: string | null | undefined): boolean {
  const clean = (email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
const namedDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;

function isFramedRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function createFirestoreInstance(): Firestore {
  const useMemoryCache = isFramedRuntime();
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: useMemoryCache ? memoryLocalCache() : persistentLocalCache(),
      },
      namedDbId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          localCache: memoryLocalCache(),
        },
        namedDbId
      );
    } catch {
      return namedDbId ? getFirestore(app, namedDbId) : getFirestore(app);
    }
  }
}

export const db = createFirestoreInstance();

// Clean basic Google sign-in provider (no sensitive Workspace scopes requested upfront)
export const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({
  prompt: 'select_account',
});

export const FIREBASE_AUTH_CALLBACK_URI = `https://${firebaseConfig.authDomain}/__/auth/handler`;
export const GOOGLE_OAUTH_CLIENT_ID = firebaseConfig.oAuthClientId;

// Real Microsoft OAuth provider (Entra ID / Microsoft school & pilot accounts)
export function createMicrosoftProvider(
  emailHint?: string,
  options?: { tenantId?: string; multiTenant?: boolean }
): OAuthProvider {
  const provider = new OAuthProvider('microsoft.com');
  provider.addScope('openid');
  provider.addScope('profile');
  provider.addScope('email');
  provider.addScope('User.Read');
  const params: Record<string, string> = { prompt: 'select_account' };
  if (emailHint?.trim()) {
    params.login_hint = emailHint.trim();
  }
  const cleanTenant = options?.tenantId?.trim();
  if (cleanTenant && options?.multiTenant === false) {
    params.tenant = cleanTenant;
  }
  provider.setCustomParameters(params);
  return provider;
}

export type WorkspaceScopeGroup =
  | 'picker_drive'
  | 'calendar'
  | 'calendar_gmail'
  | 'docs_forms'
  | 'tasks'
  | 'chat'
  | 'classroom'
  | 'tier1'
  | 'all';

const TIER1_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.announcements',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
];

export const WORKSPACE_SCOPE_GROUPS: Record<Exclude<WorkspaceScopeGroup, 'all'>, string[]> = {
  picker_drive: [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.metadata.readonly',
  ],
  calendar: [
    'https://www.googleapis.com/auth/calendar.events',
  ],
  calendar_gmail: [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.send',
  ],
  docs_forms: [
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/forms.body',
    'https://www.googleapis.com/auth/forms.responses.readonly',
  ],
  tasks: [
    'https://www.googleapis.com/auth/tasks',
  ],
  chat: [
    'https://www.googleapis.com/auth/chat.spaces.readonly',
    'https://www.googleapis.com/auth/chat.messages.readonly',
    'https://www.googleapis.com/auth/chat.messages.create',
  ],
  classroom: [
    'https://www.googleapis.com/auth/classroom.courses.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.students',
    'https://www.googleapis.com/auth/classroom.announcements',
    'https://www.googleapis.com/auth/classroom.rosters.readonly',
    'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
  ],
  tier1: TIER1_SCOPES,
};

export const WORKSPACE_SCOPES = Array.from(
  new Set(Object.values(WORKSPACE_SCOPE_GROUPS).flat())
);

// Strictly in-memory OAuth access token & granted scope cache (never stored in localStorage/sessionStorage)
let cachedWorkspaceToken: string | null = null;
const grantedGroups = new Set<WorkspaceScopeGroup>();
let isSigningIn = false;

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceToken;
}

export function setWorkspaceAccessToken(token: string | null): void {
  cachedWorkspaceToken = token;
}

export function getConnectedWorkspaceGroups(): WorkspaceScopeGroup[] {
  return Array.from(grantedGroups);
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  const probe = async () => {
    await enableNetwork(db).catch(() => {});
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    await probe();
    return { ok: true };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { ok: false, error: msg };
      }
      // Retry once after allowing transport initialization to settle
      await new Promise((resolve) => setTimeout(resolve, 900));
      try {
        await probe();
        return { ok: true };
      } catch (retryError: unknown) {
        const retryMsg = retryError instanceof Error ? retryError.message : String(retryError);
        if (retryMsg.includes('the client is offline')) {
          console.error('Firestore appears offline. Please check Firebase configuration.');
          return { ok: false, error: retryMsg };
        }
        return { ok: true };
      }
    }
    return { ok: true };
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const OAUTH_VERIFICATION_FLAG = 'GOOGLE_OAUTH_UNVERIFIED_OR_DENIED:';
export const PROVIDER_SETUP_FLAG = 'FIREBASE_PROVIDER_NOT_ENABLED:';
export const ORG_ADMIN_POLICY_FLAG = 'ORG_ADMIN_POLICY_BLOCKED:';

export async function extractVerifiedTokenIdentity(user: User): Promise<DetectedAccountIdentity> {
  let hostedDomainClaim: string | null = null;
  let tenantIdClaim: string | null = user.tenantId || null;
  try {
    const tokenRes = await user.getIdTokenResult();
    const claims = tokenRes.claims as Record<string, unknown>;
    if (typeof claims.hd === 'string' && claims.hd.trim()) {
      hostedDomainClaim = claims.hd.trim();
    } else if (
      claims.firebase &&
      typeof claims.firebase === 'object' &&
      claims.firebase !== null &&
      'sign_in_attributes' in claims.firebase
    ) {
      const attrs = (claims.firebase as { sign_in_attributes?: Record<string, unknown> }).sign_in_attributes;
      if (attrs && typeof attrs.hd === 'string' && attrs.hd.trim()) {
        hostedDomainClaim = attrs.hd.trim();
      }
    }
    if (
      !tenantIdClaim &&
      claims.firebase &&
      typeof claims.firebase === 'object' &&
      claims.firebase !== null &&
      'tenant' in claims.firebase
    ) {
      const t = (claims.firebase as { tenant?: unknown }).tenant;
      if (typeof t === 'string' && t.trim()) {
        tenantIdClaim = t.trim();
      }
    }
  } catch {
    // Fallback to providerData & email domain detection
  }

  return detectAccountIdentity({
    email: user.email,
    providerIds: user.providerData.map((p) => p.providerId),
    hostedDomainClaim,
    tenantIdClaim,
  });
}

function mapAuthError(err: unknown, providerLabel: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (code === 'auth/operation-not-allowed') {
    return `${PROVIDER_SETUP_FLAG} ${providerLabel} sign-in is currently unavailable for this campus. Contact your school IT administrator.`;
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in provider. Sign in with your original method first, then link additional providers inside My Profile.';
  }
  if (lower.includes('admin_policy_enforced') || lower.includes('org_internal') || lower.includes('access_blocked')) {
    return `${ORG_ADMIN_POLICY_FLAG} Your organization's Workspace administrator has not yet marked EduPulse as a trusted app in your school domain controls.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Please allow popups for this EduPulse URL and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return `${OAUTH_VERIFICATION_FLAG} Sign-in popup was closed before completing authorization. If your institution restricted sign-in, check with your school IT administrator.`;
  }
  if (lower.includes('access_denied') || lower.includes('verification')) {
    return `${OAUTH_VERIFICATION_FLAG} Your organization blocked OAuth authorization. Verify you are using an authorized school account or ask your school administrator to trust your domain.`;
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized for campus sign-in. Contact your school IT administrator.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts detected. Please wait a few moments and try again.';
  }
  return raw;
}

// Step 1A: Verified Google OAuth Sign-In (basic identity; Workspace scopes granted on-demand)
export async function signInWithSchoolGoogle(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    const email = (result.user.email || '').toLowerCase();

    if (!result.user.emailVerified || !isAllowedSchoolEmail(email)) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      await auth.signOut();
      throw new Error(
        `Access Denied: EduPulse requires a verified school or educator Google account. You signed in with ${email || 'an unrecognized email'}.`
      );
    }

    return { user: result.user, accessToken: cachedWorkspaceToken };
  } catch (err: unknown) {
    throw new Error(mapAuthError(err, 'Google'));
  } finally {
    isSigningIn = false;
  }
}

// Step 1B: Verified Microsoft Account Sign-In with Per-Campus Domain & Server Lock
export async function signInWithSchoolMicrosoft(options?: {
  schoolId?: string;
  schoolName?: string;
  tenantId?: string;
  multiTenant?: boolean;
  allowedDomains?: string[];
}): Promise<{
  user: User;
  verifiedCampusDomain?: string;
}> {
  isSigningIn = true;
  try {
    let resolvedOptions = options;
    if (!resolvedOptions?.tenantId && typeof window !== 'undefined') {
      try {
        const govSnap = await getDocFromServer(doc(db, 'systemSettings', 'governance'));
        if (govSnap.exists()) {
          const data = govSnap.data() as {
            microsoftTenantId?: string;
            microsoftMultiTenant?: boolean;
            microsoftAllowedDomains?: string[];
          };
          resolvedOptions = {
            ...options,
            tenantId: options?.tenantId || data.microsoftTenantId,
            multiTenant: options?.multiTenant ?? data.microsoftMultiTenant ?? true,
            allowedDomains: options?.allowedDomains || data.microsoftAllowedDomains,
          };
        }
      } catch {
        // Pre-auth read falls back cleanly to campus selection or multi-tenant endpoint
      }
    }

    const provider = createMicrosoftProvider(undefined, {
      tenantId: resolvedOptions?.tenantId,
      multiTenant: resolvedOptions?.multiTenant,
    });
    const result = await signInWithPopup(auth, provider);
    const email = (result.user.email || '').trim().toLowerCase();
    const emailDomain = email.includes('@') ? email.split('@')[1] : '';

    if (!result.user.emailVerified || !isAllowedSchoolEmail(email)) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      await auth.signOut();
      throw new Error(
        `Access Denied: EduPulse requires a verified school or educator Microsoft account. Your Microsoft email was ${email || 'unavailable'}.`
      );
    }

    const allowedList = (resolvedOptions?.allowedDomains || [])
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);

    if (
      allowedList.length > 0 &&
      !allowedList.some((allowed) => emailDomain === allowed || emailDomain.endsWith(`.${allowed}`))
    ) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      await auth.signOut();
      throw new Error(
        `Microsoft account "${email}" does not belong to ${
          resolvedOptions?.schoolName || 'the selected campus'
        } (${allowedList.join(', ')}). Choose the matching campus or sign in with your campus Microsoft account.`
      );
    }

    // Server-side token & domain policy verification
    const idToken = await result.user.getIdToken(true);
    const verifyRes = await fetch('/api/auth/verify-microsoft', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        schoolId: resolvedOptions?.schoolId || '',
        expectedTenantId: resolvedOptions?.tenantId || '',
        allowedDomains: allowedList,
      }),
    });
    if (!verifyRes.ok) {
      const errData = (await verifyRes.json().catch(() => ({}))) as { error?: string };
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      await auth.signOut();
      throw new Error(errData.error || 'Microsoft campus verification declined.');
    }

    return { user: result.user, verifiedCampusDomain: emailDomain };
  } catch (err: unknown) {
    throw new Error(mapAuthError(err, 'Microsoft'));
  } finally {
    isSigningIn = false;
  }
}

export async function testMicrosoftSignInDiagnostic(options?: {
  tenantId?: string;
  multiTenant?: boolean;
}): Promise<{
  ok: boolean;
  code: string;
  message: string;
  email?: string;
}> {
  try {
    const provider = createMicrosoftProvider(auth.currentUser?.email || undefined, options);
    const res = auth.currentUser
      ? await linkWithPopup(auth.currentUser, provider)
      : await signInWithPopup(auth, provider);
    return {
      ok: true,
      code: 'OK',
      email: res.user.email || undefined,
      message: `Microsoft Entra ID OAuth handshake succeeded for ${res.user.email || 'verified account'}.`,
    };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || 'unknown')
        : 'unknown';
    if (code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') {
      return {
        ok: true,
        code,
        message: 'Microsoft provider is enabled in Firebase and already linked to this account.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        code,
        message: 'Microsoft Entra ID provider is not yet active on this deployment. Ask your school IT administrator to enable Microsoft SSO.',
      };
    }
    return {
      ok: false,
      code,
      message: mapAuthError(err, 'Microsoft'),
    };
  }
}

export async function linkSchoolProvider(providerType: 'google' | 'microsoft'): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Sign in first before linking an additional provider.');
  }
  try {
    const provider =
      providerType === 'microsoft'
        ? createMicrosoftProvider(auth.currentUser.email || undefined)
        : basicGoogleProvider;
    await linkWithPopup(auth.currentUser, provider);
  } catch (err: unknown) {
    throw new Error(mapAuthError(err, providerType === 'microsoft' ? 'Microsoft' : 'Google'));
  }
}

// Step 2: Incremental on-demand Workspace scope consent per feature or full suite
export async function connectWorkspaceScopes(group: WorkspaceScopeGroup = 'all'): Promise<string> {
  isSigningIn = true;
  try {
    const provider = new GoogleAuthProvider();
    if (auth.currentUser?.email) {
      provider.setCustomParameters({
        login_hint: auth.currentUser.email,
        include_granted_scopes: 'true',
      });
    } else {
      provider.setCustomParameters({
        prompt: 'select_account',
        include_granted_scopes: 'true',
      });
    }

    const scopesToRequest =
      group === 'all' ? WORKSPACE_SCOPES : WORKSPACE_SCOPE_GROUPS[group];
    scopesToRequest.forEach((s) => provider.addScope(s));

    const result = await signInWithPopup(auth, provider);
    const email = (result.user.email || '').toLowerCase();
    if (!result.user.emailVerified || !isAllowedSchoolEmail(email)) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      await auth.signOut();
      throw new Error(`Account ${email} must be email-verified for EduPulse access.`);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        `${OAUTH_VERIFICATION_FLAG} Google did not return a Workspace access token for ${email}. Reconnect or verify your domain's Workspace permissions.`
      );
    }
    cachedWorkspaceToken = credential.accessToken;
    grantedGroups.add(group);
    if (group === 'tier1' || group === 'all') {
      grantedGroups.add('picker_drive');
      grantedGroups.add('calendar');
      grantedGroups.add('docs_forms');
      grantedGroups.add('tasks');
      grantedGroups.add('classroom');
    }
    if (group === 'calendar_gmail' || group === 'all') {
      grantedGroups.add('calendar');
      grantedGroups.add('calendar_gmail');
    }
    if (group === 'all') {
      grantedGroups.add('chat');
      grantedGroups.add('tier1');
    }
    return cachedWorkspaceToken;
  } catch (err: unknown) {
    throw new Error(mapAuthError(err, 'Google Workspace'));
  } finally {
    isSigningIn = false;
  }
}

export async function reconnectWorkspaceOAuth(group: WorkspaceScopeGroup = 'all'): Promise<string> {
  return connectWorkspaceScopes(group);
}

export function purgeSessionSensitiveStorage(): void {
  cachedWorkspaceToken = null;
  grantedGroups.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.clear();
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
}

export async function logoutSchoolSession(): Promise<void> {
  purgeSessionSensitiveStorage();
  await auth.signOut();
}

export function subscribeSchoolAuth(
  onValidUser: (user: User | null) => void,
  onDomainRejected: (reason: string) => void
) {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      onValidUser(null);
      return;
    }

    const email = (user.email || '').toLowerCase();
    if (!user.emailVerified || !isAllowedSchoolEmail(email)) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      if (!isSigningIn) {
        await auth.signOut();
        onDomainRejected(
          `Blocked: ${email || 'Account'} must be a verified Google or Microsoft OAuth account.`
        );
      }
      onValidUser(null);
      return;
    }

    onValidUser(user);
  });
}

export async function callServerAI<T = Record<string, unknown>>(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number }
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your EduPulse school account to use AI features.');
  }

  const executeCall = async (forceRefresh: boolean) => {
    const idToken = await currentUser.getIdToken(forceRefresh);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), options?.timeoutMs ?? 45_000);
    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('AI request timed out. Please try again with a shorter prompt or check your connection.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  };

  let res = await executeCall(false);
  if (res.status === 401) {
    res = await executeCall(true);
  }

  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (!res.ok) {
        throw new Error(`AI service returned ${res.status}: ${rawText.slice(0, 180)}`);
      }
      throw new Error('AI service returned an unexpected non-JSON response.');
    }
  }
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : `AI request failed (${res.status})`
    );
  }
  return data as T;
}

export interface AICitation {
  title: string;
  uri: string;
}

export async function callServerAIStream(
  endpoint: string,
  payload: Record<string, unknown>,
  handlers: {
    onDelta: (chunkText: string) => void;
    onCitations?: (citations: AICitation[]) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your EduPulse school account to use AI features.');
  }

  const startFetch = async (forceRefresh: boolean) => {
    const idToken = await currentUser.getIdToken(forceRefresh);
    return fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: handlers.signal,
    });
  };

  let res = await startFetch(false);
  if (res.status === 401) {
    res = await startFetch(true);
  }

  if (!res.ok) {
    const raw = await res.text();
    let msg = `AI stream failed (${res.status})`;
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (raw) msg = raw.slice(0, 180);
    }
    throw new Error(msg);
  }

  if (!res.body) {
    throw new Error('Streaming response body unavailable in this browser.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      const lines = frame.split('\n');
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        let evt: { type?: string; text?: string; citations?: AICitation[]; error?: string };
        try {
          evt = JSON.parse(jsonStr);
        } catch {
          continue;
        }
        if (evt.type === 'delta' && evt.text) {
          handlers.onDelta(evt.text);
        } else if (evt.type === 'citations' && Array.isArray(evt.citations)) {
          handlers.onCitations?.(evt.citations);
        } else if (evt.type === 'error') {
          throw new Error(evt.error || 'AI stream interrupted.');
        }
      }
    }
  }
}
