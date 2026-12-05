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
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  detectAccountIdentity,
  DetectedAccountIdentity,
  isConfidentialOptionalEmail,
  sha256Hex,
} from './policyEngine';
import {
  endAsyncActivity,
  isConnectivityOrServerFailure,
  reportPortalError,
  startAsyncActivity,
} from './portalActivityBus';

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
        localCache: useMemoryCache
          ? memoryLocalCache()
          : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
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
  | 'sheets'
  | 'slides'
  | 'meet'
  | 'contacts'
  | 'tasks'
  | 'chat'
  | 'classroom'
  | 'tier1'
  | 'all';

const TIER1_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/directory.readonly',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.announcements',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
];

export const WORKSPACE_SCOPE_GROUPS: Record<Exclude<WorkspaceScopeGroup, 'all'>, string[]> = {
  picker_drive: [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.readonly',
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
  sheets: [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/spreadsheets.readonly',
    'https://www.googleapis.com/auth/drive.file',
  ],
  slides: [
    'https://www.googleapis.com/auth/presentations',
    'https://www.googleapis.com/auth/presentations.readonly',
    'https://www.googleapis.com/auth/drive.file',
  ],
  meet: [
    'https://www.googleapis.com/auth/meetings.space.created',
    'https://www.googleapis.com/auth/meetings.space.readonly',
    'https://www.googleapis.com/auth/meetings.space.settings',
  ],
  contacts: [
    'https://www.googleapis.com/auth/contacts',
    'https://www.googleapis.com/auth/contacts.readonly',
    'https://www.googleapis.com/auth/contacts.other.readonly',
    'https://www.googleapis.com/auth/directory.readonly',
    'https://www.googleapis.com/auth/user.emails.read',
    'https://www.googleapis.com/auth/user.organization.read',
    'https://www.googleapis.com/auth/user.phonenumbers.read',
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

export function isFirestoreOfflineError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline')
  );
}

let activeConnectionProbe: Promise<{ ok: boolean; error?: string }> | null = null;

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  if (activeConnectionProbe) {
    return activeConnectionProbe;
  }

  const run = async (): Promise<{ ok: boolean; error?: string }> => {
    const probe = async () => {
      await enableNetwork(db).catch(() => {});
      await getDocFromServer(doc(db, 'test', 'connection'));
    };

    try {
      await probe();
      return { ok: true };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (isFirestoreOfflineError(error)) {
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
          if (isFirestoreOfflineError(retryError)) {
            console.error('Firestore appears offline. Please check Firebase configuration.');
            return { ok: false, error: retryMsg };
          }
          return { ok: true };
        }
      }
      return { ok: true };
    }
  };

  activeConnectionProbe = run().finally(() => {
    activeConnectionProbe = null;
  });
  return activeConnectionProbe;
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
      grantedGroups.add('sheets');
      grantedGroups.add('slides');
      grantedGroups.add('meet');
      grantedGroups.add('contacts');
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

export async function refreshServerAuthContext(): Promise<void> {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    const idToken = await currentUser.getIdToken(false);
    await fetch('/api/ai/refresh-context', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    }).catch(() => {});
  } catch {
    // Non-blocking cache invalidation
  }
}

function looksLikeHtmlPayload(raw: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) return true;
  const trimmed = raw.trim().slice(0, 200).toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<head');
}

function summarizeNonJsonBody(raw: string): string {
  const plain = raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.slice(0, 180);
}

async function clearStaleApiServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.update().catch(() => {})));
  } catch {
    // Non-blocking
  }
}

const clientAiCache = new Map<string, { expiresAt: number; data: unknown }>();
const CLIENT_AI_CACHE_MAX = 40;

function readClientAiCache<T>(key: string): T | null {
  const hit = clientAiCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    clientAiCache.delete(key);
    return null;
  }
  clientAiCache.delete(key);
  clientAiCache.set(key, hit);
  return hit.data as T;
}

function writeClientAiCache(key: string, data: unknown, ttlMs: number): void {
  if (ttlMs <= 0) return;
  if (clientAiCache.size >= CLIENT_AI_CACHE_MAX) {
    const oldest = clientAiCache.keys().next().value;
    if (oldest) clientAiCache.delete(oldest);
  }
  clientAiCache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

export async function callServerAI<T = Record<string, unknown>>(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number; taskLabel?: string; suppressGlobalVideo?: boolean; cacheTtlMs?: number }
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your EduPulse school account to use AI features.');
  }

  const normalizedEndpoint = endpoint.endsWith('/') && endpoint.length > 5 ? endpoint.slice(0, -1) : endpoint;
  const bodyString = JSON.stringify(payload);
  const cacheTtlMs = options?.cacheTtlMs ?? 0;
  const cacheKey = cacheTtlMs > 0 ? `${currentUser.uid}:${normalizedEndpoint}:${bodyString}` : '';
  if (cacheKey) {
    const cached = readClientAiCache<T>(cacheKey);
    if (cached !== null) {
      return cached;
    }
  }

  const taskId = startAsyncActivity(options?.taskLabel || 'Running EduPulse AI...', {
    suppressGlobalVideo: options?.suppressGlobalVideo,
  });

  const executeCall = async (forceRefresh: boolean, targetUrl: string) => {
    const idToken = await currentUser.getIdToken(forceRefresh);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), options?.timeoutMs ?? 45_000);
    try {
      return await fetch(targetUrl, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: bodyString,
        signal: controller.signal,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('AI request timed out. Please check your Wi-Fi connection or try a shorter prompt.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  };

  try {
    let res = await executeCall(false, normalizedEndpoint);
    if (res.status === 401) {
      res = await executeCall(true, normalizedEndpoint);
    }

    let contentType = res.headers.get('content-type') || '';
    let rawText = await res.text();

    // Self-heal once if a stale Service Worker or edge cache returned an HTML shell instead of API JSON
    if (looksLikeHtmlPayload(rawText, contentType)) {
      await clearStaleApiServiceWorkers();
      const bustSep = normalizedEndpoint.includes('?') ? '&' : '?';
      const bustedUrl = `${normalizedEndpoint}${bustSep}_cb=${Date.now()}`;
      res = await executeCall(false, bustedUrl);
      if (res.status === 401) {
        res = await executeCall(true, bustedUrl);
      }
      contentType = res.headers.get('content-type') || '';
      rawText = await res.text();
    }

    let data: Record<string, unknown> = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        const snippet = summarizeNonJsonBody(rawText);
        if (!res.ok) {
          throw new Error(
            snippet
              ? `AI service returned HTTP ${res.status}: ${snippet}`
              : `AI service returned HTTP ${res.status}.`
          );
        }
        if (looksLikeHtmlPayload(rawText, contentType)) {
          throw new Error(
            `AI endpoint (${normalizedEndpoint}) received an HTML page instead of JSON. Refresh the portal page and retry.`
          );
        }
        throw new Error(
          `AI endpoint (${normalizedEndpoint}) returned non-JSON text${snippet ? `: ${snippet}` : '.'}`
        );
      }
    }
    if (!res.ok) {
      const msg =
        typeof data?.error === 'string' && data.error
          ? data.error
          : `AI request failed (${res.status})`;
      if (res.status >= 500) {
        reportPortalError({
          title: 'AI Service Temporarily Unavailable',
          message: `${msg} Please check your Wi-Fi or contact Campus IT Support if this continues.`,
          code: `AI_HTTP_${res.status}`,
          category: 'AI_SERVICE',
          source: normalizedEndpoint,
        });
      }
      throw new Error(msg);
    }
    if (cacheKey) {
      writeClientAiCache(cacheKey, data, cacheTtlMs);
    }
    return data as T;
  } catch (err: unknown) {
    if (isConnectivityOrServerFailure(err)) {
      reportPortalError({
        title: 'Connection or AI Service Error',
        message:
          err instanceof Error
            ? `${err.message} Check your Wi-Fi connection or contact Campus IT Support.`
            : 'Unable to reach EduPulse AI. Check your Wi-Fi connection or contact Campus IT Support.',
        code: 'AI_CONNECTIVITY_ERROR',
        category: 'NETWORK',
        source: normalizedEndpoint,
      });
    }
    throw err;
  } finally {
    endAsyncActivity(taskId);
  }
}

export async function testServerAIDiagnostics(): Promise<{
  ok: boolean;
  model?: string;
  latencyMs?: number;
  priorityTier?: string;
  thinkingTier?: string;
  checkedAt?: string;
  error?: string;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with your EduPulse account to run Live AI Diagnostics.');
  }
  const taskId = startAsyncActivity('Running AI Diagnostics...');
  try {
    const runDiag = async (forceRefresh: boolean, url: string) => {
      const idToken = await currentUser.getIdToken(forceRefresh);
      return fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
    };
    let res = await runDiag(false, '/api/ai/diagnostics');
    if (res.status === 401) {
      res = await runDiag(true, '/api/ai/diagnostics');
    }
    let rawText = await res.text();
    let contentType = res.headers.get('content-type') || '';
    if (looksLikeHtmlPayload(rawText, contentType)) {
      await clearStaleApiServiceWorkers();
      res = await runDiag(false, `/api/ai/diagnostics?_cb=${Date.now()}`);
      rawText = await res.text();
      contentType = res.headers.get('content-type') || '';
    }
    let data: {
      ok?: boolean;
      model?: string;
      latencyMs?: number;
      priorityTier?: string;
      thinkingTier?: string;
      checkedAt?: string;
      error?: string;
    } = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        const snippet = summarizeNonJsonBody(rawText);
        throw new Error(
          looksLikeHtmlPayload(rawText, contentType)
            ? 'Diagnostics endpoint returned HTML instead of JSON. Reload the page to refresh routes.'
            : snippet || `AI diagnostics returned non-JSON HTTP ${res.status}`
        );
      }
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `AI diagnostics returned HTTP ${res.status}`);
    }
    return {
      ok: true,
      model: data.model,
      latencyMs: data.latencyMs,
      priorityTier: data.priorityTier,
      thinkingTier: data.thinkingTier,
      checkedAt: data.checkedAt,
    };
  } catch (err: unknown) {
    if (isConnectivityOrServerFailure(err)) {
      reportPortalError({
        title: 'AI Diagnostics Connection Failed',
        message:
          err instanceof Error
            ? `${err.message} Check your Wi-Fi connection or contact Campus IT Support.`
            : 'Unable to complete AI diagnostics. Check your Wi-Fi or contact Campus IT Support.',
        code: 'AI_DIAG_FAIL',
        category: 'NETWORK',
        source: '/api/ai/diagnostics',
      });
    }
    throw err;
  } finally {
    endAsyncActivity(taskId);
  }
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
    taskLabel?: string;
    suppressGlobalVideo?: boolean;
  }
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your EduPulse school account to use AI features.');
  }

  const suppressGlobalVideo = handlers.suppressGlobalVideo ?? true;
  const taskId = startAsyncActivity(handlers.taskLabel || 'Streaming EduPulse AI...', {
    suppressGlobalVideo,
  });
  const startFetch = async (forceRefresh: boolean, targetUrl: string) => {
    const idToken = await currentUser.getIdToken(forceRefresh);
    return fetch(targetUrl, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'text/event-stream, application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: handlers.signal,
    });
  };

  try {
    let res = await startFetch(false, endpoint);
    if (res.status === 401) {
      res = await startFetch(true, endpoint);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      const raw = await res.text();
      let msg = `AI stream failed (${res.status})`;
      try {
        const parsed = JSON.parse(raw) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        if (raw) msg = summarizeNonJsonBody(raw) || raw.slice(0, 180);
      }
      throw new Error(msg);
    }

    const fallbackToUnary = async () => {
      const unaryEndpoint = endpoint.replace(/-stream$/, '');
      const resJson = await callServerAI<{
        reply?: string | { answer?: string; summary?: string };
        text?: string;
        citations?: AICitation[];
      }>(unaryEndpoint, payload, { suppressGlobalVideo });
      const resolvedReply =
        typeof resJson.reply === 'string'
          ? resJson.reply
          : resJson.reply?.answer || resJson.reply?.summary || '';
      const fullText = resolvedReply || resJson.text || '';
      if (fullText) {
        handlers.onDelta(fullText);
      }
      if (Array.isArray(resJson.citations)) {
        handlers.onCitations?.(resJson.citations);
      }
    };

    if (contentType.includes('text/html') || !res.body) {
      await fallbackToUnary();
      return;
    }

    if (contentType.includes('application/json')) {
      const rawJson = await res.text();
      const parsed = JSON.parse(rawJson) as { reply?: string; text?: string; citations?: AICitation[]; error?: string };
      if (parsed.error) throw new Error(parsed.error);
      if (parsed.reply || parsed.text) handlers.onDelta(parsed.reply || parsed.text || '');
      if (Array.isArray(parsed.citations)) handlers.onCitations?.(parsed.citations);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let receivedDeltaCount = 0;
    let capturedError = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (receivedDeltaCount === 0 && looksLikeHtmlPayload(buffer, contentType)) {
        await reader.cancel().catch(() => {});
        await fallbackToUnary();
        return;
      }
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
            receivedDeltaCount += 1;
            handlers.onDelta(evt.text);
          } else if (evt.type === 'citations' && Array.isArray(evt.citations)) {
            handlers.onCitations?.(evt.citations);
          } else if (evt.type === 'error') {
            capturedError = evt.error || 'AI stream interrupted.';
          }
        }
      }
    }

    if (capturedError) {
      throw new Error(capturedError);
    }
    if (receivedDeltaCount === 0 && !handlers.signal?.aborted) {
      await fallbackToUnary();
    }
  } catch (err: unknown) {
    if (!handlers.signal?.aborted && isConnectivityOrServerFailure(err)) {
      reportPortalError({
        title: 'AI Tutor Connection Lost',
        message:
          err instanceof Error
            ? `${err.message} Check your Wi-Fi or contact Campus IT Support.`
            : 'Unable to maintain AI Tutor connection. Check your Wi-Fi or contact Campus IT Support.',
        code: 'AI_STREAM_NET_ERR',
        category: 'NETWORK',
        source: endpoint,
      });
    }
    throw err;
  } finally {
    endAsyncActivity(taskId);
  }
}
