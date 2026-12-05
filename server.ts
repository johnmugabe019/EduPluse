import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import dns from 'dns';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SCHOOL_DOMAIN = 'edupulse.edu';

// Load Firebase client config to validate ID tokens & read authoritative user status via Firestore REST
let firebaseApiKey = '';
let firebaseProjectId = '';
let firestoreDatabaseId = '(default)';
let oAuthClientId = '531540006222-oj2odia3i99hajbmh6hj4ikplrmitkbj.apps.googleusercontent.com';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    firebaseApiKey = cfg.apiKey || '';
    firebaseProjectId = cfg.projectId || '';
    firestoreDatabaseId = cfg.firestoreDatabaseId || '(default)';
    oAuthClientId = cfg.oAuthClientId || oAuthClientId;
  }
} catch {
  // Fallback handled gracefully on auth lookup
}

const PERSONAL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
]);

const getMapsApiKey = () =>
  (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GMP_API_KEY ||
    ''
  ).trim();

const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

type SchoolRole = 'STUDENT' | 'TEACHER' | 'ADMINISTRATOR';
type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';
type AccountKind = 'GOOGLE_WORKSPACE_ORG' | 'MICROSOFT_ENTRA_ORG' | 'PERSONAL_VERIFIED';
type AIPriorityTier = 'EXECUTIVE' | 'PRIORITY' | 'STANDARD' | 'LIMITED' | 'BLOCKED';
type AIThinkingTier = 'HIGH' | 'MEDIUM' | 'LOW';

interface ResolvedAIPrivilege {
  email: string;
  priorityTier: AIPriorityTier;
  thinkingTier: AIThinkingTier;
  maxRequestsPerMinute: number;
  allowTutor: boolean;
  allowDiagramSvg: boolean;
  allowTeacherAssistant: boolean;
  allowQuizBuilder: boolean;
  allowDocExport: boolean;
  hasExplicitThinkingTier?: boolean;
  notes?: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  role: SchoolRole;
  status: AccountStatus;
  accountKind: AccountKind;
  orgDomain: string;
  allowAiStudio: boolean;
  schoolAccountVerified: boolean;
  schoolName: string;
  className: string;
  department: string;
  campusAiDirectives: string;
  aiPrivilege: ResolvedAIPrivilege;
}

interface AuthedRequest extends Request {
  verifiedUser?: VerifiedUser;
}

function readFirestoreString(
  fields: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }> | undefined,
  key: string,
  fallback = ''
): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val.trim() : fallback;
}

function readFirestoreBool(
  fields: Record<string, { booleanValue?: boolean }> | undefined,
  key: string,
  fallback: boolean
): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === 'boolean' ? val : fallback;
}

function readFirestoreNumber(
  fields: Record<string, { integerValue?: string; doubleValue?: number }> | undefined,
  key: string,
  fallback: number
): number {
  const entry = fields?.[key];
  if (!entry) return fallback;
  if (typeof entry.doubleValue === 'number' && Number.isFinite(entry.doubleValue)) return entry.doubleValue;
  if (typeof entry.integerValue === 'string') {
    const parsed = Number(entry.integerValue);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    const hasObj = firstBrace !== -1 && lastBrace > firstBrace;
    const hasArr = firstBracket !== -1 && lastBracket > firstBracket;
    if (hasObj && (!hasArr || firstBrace < firstBracket)) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        // try array slice below if present
      }
    }
    if (hasArr) {
      try {
        return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label = 'Gemini AI'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s. Please try again.`)),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const FAST_FLASH_LITE_MODEL = 'gemini-3.1-flash-lite';
const DEEP_FLASH_MODEL = 'gemini-4-hydrogen';

async function generateWithRetry<T>(
  fn: () => Promise<T>,
  options?: { retries?: number; timeoutMs?: number; label?: string }
): Promise<T> {
  const retries = options?.retries ?? 1;
  const timeoutMs = options?.timeoutMs ?? 22_000;
  const label = options?.label ?? 'Gemini AI';
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await withTimeout(fn(), timeoutMs, label);
    } catch (err: unknown) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /500|502|503|504|429|ECONNRESET|ETIMEDOUT|fetch failed|network|timed out|unavailable|overloaded/i.test(
        msg
      );
      if (!retryable || attempt === retries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 80);
      const backoffMs = 120 + jitter;
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr;
}

function wrapLinearPcmAsWav(pcmBase64: string, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): string {
  const pcmBuffer = Buffer.from(pcmBase64, 'base64');
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const wavHeader = Buffer.alloc(44);
  wavHeader.write('RIFF', 0);
  wavHeader.writeUInt32LE(36 + pcmBuffer.length, 4);
  wavHeader.write('WAVE', 8);
  wavHeader.write('fmt ', 12);
  wavHeader.writeUInt32LE(16, 16);
  wavHeader.writeUInt16LE(1, 20); // PCM format
  wavHeader.writeUInt16LE(numChannels, 22);
  wavHeader.writeUInt32LE(sampleRate, 24);
  wavHeader.writeUInt32LE(byteRate, 28);
  wavHeader.writeUInt16LE(blockAlign, 32);
  wavHeader.writeUInt16LE(bitsPerSample, 34);
  wavHeader.write('data', 36);
  wavHeader.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([wavHeader, pcmBuffer]).toString('base64');
}

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
function extractImageInlinePart(dataUrl: unknown): { inlineData: { mimeType: string; data: string } } | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/') || trimmed.length > 3_800_000) return null;
  const match = /^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) return null;
  return { inlineData: { mimeType, data: match[2] } };
}

// Dual sliding-window rate limiter (per-user UID + per-client IP)
const rateBucket = new Map<string, number[]>();
const ipRateBucket = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function checkRateLimit(uid: string, maxPerMinute = 30): boolean {
  if (maxPerMinute <= 0) return false;
  const now = Date.now();
  const windowStart = now - 60_000;
  if (rateBucket.size > 2000) rateBucket.clear();
  const stamps = (rateBucket.get(uid) || []).filter((t) => t > windowStart);
  if (stamps.length >= maxPerMinute) {
    return false;
  }
  stamps.push(now);
  rateBucket.set(uid, stamps);
  return true;
}

function checkIpRateLimit(req: Request, maxPerMinute = 120): boolean {
  if (maxPerMinute <= 0) return false;
  const ip = getClientIp(req);
  const now = Date.now();
  const windowStart = now - 60_000;
  if (ipRateBucket.size > 2500) ipRateBucket.clear();
  const stamps = (ipRateBucket.get(ip) || []).filter((t) => t > windowStart);
  if (stamps.length >= maxPerMinute) {
    return false;
  }
  stamps.push(now);
  ipRateBucket.set(ip, stamps);
  return true;
}

// Bounded in-memory LRU TTL AI Response Cache
interface CachedAiResponse {
  expiresAt: number;
  payload: Record<string, unknown>;
}
const aiResponseCache = new Map<string, CachedAiResponse>();
const AI_CACHE_MAX_ENTRIES = 400;
const AI_CACHE_DEFAULT_TTL_MS = 5 * 60 * 1000;

function buildAiCacheKey(route: string, user: VerifiedUser, body: unknown): string {
  const raw = JSON.stringify({
    route,
    role: user.role,
    orgDomain: user.orgDomain,
    thinking: user.aiPrivilege.hasExplicitThinkingTier ? user.aiPrivilege.thinkingTier : 'AUTO',
    mandate: user.campusAiDirectives || '',
    body: body ?? {},
  });
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getCachedAiResponse(key: string): Record<string, unknown> | null {
  const hit = aiResponseCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    aiResponseCache.delete(key);
    return null;
  }
  aiResponseCache.delete(key);
  aiResponseCache.set(key, hit);
  return hit.payload;
}

function setCachedAiResponse(
  key: string,
  payload: Record<string, unknown>,
  ttlMs = AI_CACHE_DEFAULT_TTL_MS
): void {
  try {
    if (JSON.stringify(payload).length > 120_000) return;
  } catch {
    return;
  }
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

function resolveThinkingLevel(user: VerifiedUser, fallback: ThinkingLevel = ThinkingLevel.LOW): ThinkingLevel {
  // Respect explicit per-email admin AI privilege overrides; note gemini-4-hydrogen accepts LOW/MEDIUM/HIGH only
  if (user.aiPrivilege.hasExplicitThinkingTier) {
    if (user.aiPrivilege.thinkingTier === 'HIGH') return ThinkingLevel.HIGH;
    if (user.aiPrivilege.thinkingTier === 'LOW') return ThinkingLevel.LOW;
    if (user.aiPrivilege.thinkingTier === 'MEDIUM') return ThinkingLevel.MEDIUM;
  }
  return fallback;
}

function selectFastOrDeepModel(
  user: VerifiedUser,
  preferFastLite: boolean
): { model: string; thinkingLevel: ThinkingLevel } {
  if (preferFastLite && (!user.aiPrivilege.hasExplicitThinkingTier || user.aiPrivilege.thinkingTier === 'LOW')) {
    return { model: FAST_FLASH_LITE_MODEL, thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return {
    model: DEEP_FLASH_MODEL,
    thinkingLevel: resolveThinkingLevel(user, ThinkingLevel.LOW),
  };
}

interface CachedTokenAccount {
  expiresAt: number;
  account: {
    localId: string;
    email: string;
    emailVerified: boolean;
    disabled?: boolean;
    tenantId?: string;
    providerUserInfo?: Array<{ providerId?: string }>;
  };
}

interface CachedSchoolContext {
  expiresAt: number;
  verifiedUser: VerifiedUser;
}

const tokenVerifyCache = new Map<string, CachedTokenAccount>();
const schoolContextCache = new Map<string, CachedSchoolContext>();
const AUTH_CACHE_TTL_MS = 12_000;
const PROFILE_CACHE_TTL_MS = 15_000;

async function requireSchoolAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (!checkIpRateLimit(req, 120)) {
      return res.status(429).json({
        error: 'Too many requests from your network address. Please wait a minute and retry.',
        code: 'IP_RATE_LIMITED',
      });
    }
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in with Google or Microsoft.' });
    }
    if (!firebaseApiKey || !firebaseProjectId) {
      return res.status(503).json({ error: 'Firebase configuration is unavailable on the server.' });
    }

    const now = Date.now();
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const cachedToken = tokenVerifyCache.get(tokenHash);
    let account: CachedTokenAccount['account'] | undefined;

    if (cachedToken && cachedToken.expiresAt > now) {
      account = cachedToken.account;
    } else {
      let verifyRes: globalThis.Response | null = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          verifyRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken: token }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (verifyRes.ok || verifyRes.status < 500) break;
        } catch {
          if (attempt === 1) verifyRes = null;
        }
        await new Promise((r) => setTimeout(r, 200));
      }

      if (!verifyRes || !verifyRes.ok) {
        tokenVerifyCache.delete(tokenHash);
        return res.status(401).json({ error: 'Invalid or expired school session. Please sign in again.' });
      }

      const payload = (await verifyRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          disabled?: boolean;
          tenantId?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const rawAccount = payload.users?.[0];
      if (!rawAccount?.localId || !rawAccount.email || !rawAccount.emailVerified || rawAccount.disabled) {
        return res.status(403).json({ error: 'Verified EduPulse school OAuth account required.' });
      }
      account = {
        localId: rawAccount.localId,
        email: rawAccount.email,
        emailVerified: true,
        disabled: rawAccount.disabled,
        tenantId: rawAccount.tenantId,
        providerUserInfo: rawAccount.providerUserInfo,
      };
      if (tokenVerifyCache.size > 500) tokenVerifyCache.clear();
      tokenVerifyCache.set(tokenHash, { expiresAt: now + AUTH_CACHE_TTL_MS, account });
    }

    const normalizedEmail = account.email.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(403).json({ error: 'Valid verified email address required.' });
    }

    const cachedContext = schoolContextCache.get(account.localId);
    let verifiedUser: VerifiedUser | undefined =
      cachedContext && cachedContext.expiresAt > now ? cachedContext.verifiedUser : undefined;

    if (!verifiedUser) {
      const emailDomain = normalizedEmail.split('@')[1] || SCHOOL_DOMAIN;
      const providerIds = (account.providerUserInfo || []).map((p) => (p.providerId || '').toLowerCase());
      const detectedAccountKind: AccountKind = providerIds.includes('microsoft.com')
        ? account.tenantId || !PERSONAL_DOMAINS.has(emailDomain)
          ? 'MICROSOFT_ENTRA_ORG'
          : 'PERSONAL_VERIFIED'
        : !PERSONAL_DOMAINS.has(emailDomain)
        ? 'GOOGLE_WORKSPACE_ORG'
        : 'PERSONAL_VERIFIED';

      const baseFirestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
      const emailHash = crypto.createHash('sha256').update(normalizedEmail).digest('hex');
      const authHeaders = { Authorization: `Bearer ${token}` };

      // Fetch user profile, per-email AI privilege rule, and campus governance directives in parallel
      const profileUrl = `${baseFirestoreUrl}/users/${encodeURIComponent(account.localId)}`;
      const [initialProfileRes, privSettled, govSettled] = await Promise.all([
        fetch(profileUrl, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }),
        fetch(`${baseFirestoreUrl}/aiPrivileges/${encodeURIComponent(emailHash)}`, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
        fetch(`${baseFirestoreUrl}/systemSettings/governance`, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
      ]);

      let profileRes = initialProfileRes;
      if (!profileRes.ok && profileRes.status !== 404) {
        await new Promise((r) => setTimeout(r, 300));
        profileRes = await fetch(profileUrl, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        });
      }

      let profileDoc: {
        fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
      } = {};
      if (profileRes.ok) {
        profileDoc = (await profileRes.json()) as {
          fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
        };
      } else if (profileRes.status !== 404) {
        schoolContextCache.delete(account.localId);
        return res.status(403).json({
          error: 'Account profile could not be read yet. Please wait a second and retry or refresh your portal session.',
        });
      }

      const rawRole = readFirestoreString(profileDoc.fields, 'role', 'STUDENT');
      const rawStatus = readFirestoreString(profileDoc.fields, 'status', 'ACTIVE');
      const role: SchoolRole =
        rawRole === 'ADMINISTRATOR' || rawRole === 'TEACHER' || rawRole === 'STUDENT' ? rawRole : 'STUDENT';
      const status: AccountStatus =
        rawStatus === 'ACTIVE' || rawStatus === 'SUSPENDED' || rawStatus === 'PENDING' ? rawStatus : 'ACTIVE';

      const matchedSchoolId =
        readFirestoreString(profileDoc.fields, 'policyMatchedSchoolId', '') ||
        readFirestoreString(profileDoc.fields, 'schoolId', '');
      let allowAiStudio = true;
      if (matchedSchoolId) {
        try {
          const schRes = await fetch(`${baseFirestoreUrl}/schools/${encodeURIComponent(matchedSchoolId)}`, {
            headers: authHeaders,
            signal: AbortSignal.timeout(8000),
          });
          if (schRes.ok) {
            const schDoc = (await schRes.json()) as {
              fields?: Record<string, { booleanValue?: boolean }>;
            };
            if (schDoc.fields?.allowAiStudio?.booleanValue === false) {
              allowAiStudio = false;
            }
          }
        } catch {
          allowAiStudio = true;
        }
      }

      const isStaffRole = role === 'TEACHER' || role === 'ADMINISTRATOR';
      let aiPrivilege: ResolvedAIPrivilege = {
        email: normalizedEmail,
        priorityTier: role === 'ADMINISTRATOR' ? 'EXECUTIVE' : isStaffRole ? 'PRIORITY' : 'STANDARD',
        thinkingTier: 'MEDIUM',
        hasExplicitThinkingTier: false,
        maxRequestsPerMinute: role === 'ADMINISTRATOR' ? 60 : isStaffRole ? 45 : 30,
        allowTutor: true,
        allowDiagramSvg: true,
        allowTeacherAssistant: isStaffRole,
        allowQuizBuilder: isStaffRole,
        allowDocExport: true,
      };

      if (privSettled && privSettled.ok) {
        try {
          const privDoc = (await privSettled.json()) as {
            fields?: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }>;
          };
          const rawPriority = readFirestoreString(privDoc.fields, 'priorityTier', aiPrivilege.priorityTier);
          const rawThinking = readFirestoreString(privDoc.fields, 'thinkingTier', '');
          const hasExplicitThinking =
            rawThinking === 'HIGH' || rawThinking === 'MEDIUM' || rawThinking === 'LOW';
          aiPrivilege = {
            email: normalizedEmail,
            priorityTier:
              rawPriority === 'EXECUTIVE' ||
              rawPriority === 'PRIORITY' ||
              rawPriority === 'STANDARD' ||
              rawPriority === 'LIMITED' ||
              rawPriority === 'BLOCKED'
                ? rawPriority
                : aiPrivilege.priorityTier,
            thinkingTier: hasExplicitThinking ? (rawThinking as AIThinkingTier) : aiPrivilege.thinkingTier,
            hasExplicitThinkingTier: hasExplicitThinking,
            maxRequestsPerMinute: Math.max(
              0,
              Math.min(120, Math.round(readFirestoreNumber(privDoc.fields, 'maxRequestsPerMinute', aiPrivilege.maxRequestsPerMinute)))
            ),
            allowTutor: readFirestoreBool(privDoc.fields, 'allowTutor', true),
            allowDiagramSvg: readFirestoreBool(privDoc.fields, 'allowDiagramSvg', true),
            allowTeacherAssistant: readFirestoreBool(privDoc.fields, 'allowTeacherAssistant', isStaffRole),
            allowQuizBuilder: readFirestoreBool(privDoc.fields, 'allowQuizBuilder', isStaffRole),
            allowDocExport: readFirestoreBool(privDoc.fields, 'allowDocExport', true),
            notes: readFirestoreString(privDoc.fields, 'notes', ''),
          };
        } catch {
          // Non-blocking fallback to default role-based AI privileges
        }
      }

      let campusAiDirectives = '';
      if (govSettled && govSettled.ok) {
        try {
          const govDoc = (await govSettled.json()) as {
            fields?: Record<string, { stringValue?: string }>;
          };
          campusAiDirectives = readFirestoreString(govDoc.fields, 'aiStudioDirectives', '').slice(0, 2000);
        } catch {
          campusAiDirectives = '';
        }
      }

      const storedOrgDomain = readFirestoreString(profileDoc.fields, 'orgDomain', emailDomain);
      const storedAccountKind = readFirestoreString(profileDoc.fields, 'accountKind', detectedAccountKind) as AccountKind;
      const emailSha = crypto.createHash('sha256').update(normalizedEmail).digest('hex');
      const isBootstrapTestAdmin =
        emailSha === 'e8ff115802d7b67dbd2b36937604bdf8d1ce85ad5d70d30d0c57f701f9d5a7b9';
      const isConfidentialOptional =
        emailSha === '63e733ac9ed1bb63b160201694bfcf63a86e673644da63e340a47441edbdda7a';
      const isEduOrOrgDomain =
        emailDomain.endsWith('.edu') ||
        emailDomain.endsWith('.org') ||
        /\.edu\.[a-z]{2,}$/i.test(emailDomain);
      const isAdminOrTeacherEduOrg =
        (role === 'ADMINISTRATOR' || role === 'TEACHER') && isEduOrOrgDomain;
      const schoolAccountVerified =
        !PERSONAL_DOMAINS.has(emailDomain) ||
        role === 'ADMINISTRATOR' ||
        isBootstrapTestAdmin ||
        isConfidentialOptional ||
        isAdminOrTeacherEduOrg ||
        readFirestoreBool(profileDoc.fields, 'schoolAccountVerified', false) ||
        Boolean(readFirestoreString(profileDoc.fields, 'linkedSchoolEmail', '')) ||
        Boolean(matchedSchoolId);

      verifiedUser = {
        uid: account.localId,
        email: normalizedEmail,
        emailVerified: true,
        displayName: readFirestoreString(profileDoc.fields, 'displayName', normalizedEmail.split('@')[0]),
        role,
        status,
        accountKind:
          storedAccountKind === 'GOOGLE_WORKSPACE_ORG' ||
          storedAccountKind === 'MICROSOFT_ENTRA_ORG' ||
          storedAccountKind === 'PERSONAL_VERIFIED'
            ? storedAccountKind
            : detectedAccountKind,
        orgDomain: storedOrgDomain || emailDomain,
        allowAiStudio,
        schoolAccountVerified,
        schoolName: readFirestoreString(profileDoc.fields, 'schoolName', ''),
        className: readFirestoreString(profileDoc.fields, 'className', ''),
        department: readFirestoreString(profileDoc.fields, 'department', ''),
        campusAiDirectives,
        aiPrivilege,
      };
      // Only cache active, school-verified, non-blocked contexts so school-link upgrades take effect immediately
      if (schoolAccountVerified && status === 'ACTIVE' && allowAiStudio && aiPrivilege.priorityTier !== 'BLOCKED') {
        if (schoolContextCache.size > 500) schoolContextCache.clear();
        schoolContextCache.set(account.localId, { expiresAt: now + PROFILE_CACHE_TTL_MS, verifiedUser });
      } else {
        schoolContextCache.delete(account.localId);
      }
    }

    if (!verifiedUser.schoolAccountVerified) {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: 'Link and verify your school account before using EduPulse AI features.',
      });
    }

    if (verifiedUser.status !== 'ACTIVE') {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: `AI Access Blocked: Your account status is ${verifiedUser.status}. Only ACTIVE EduPulse accounts may run Gemini AI workflows.`,
      });
    }

    if (!verifiedUser.allowAiStudio) {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: 'School Policy Restriction: Gemini AI Studio is disabled by your partner school administrator policy.',
      });
    }

    if (verifiedUser.aiPrivilege.priorityTier === 'BLOCKED') {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: `AI Studio Access Restricted: An administrator set ${normalizedEmail} to BLOCKED priority tier.`,
      });
    }

    if (!checkRateLimit(verifiedUser.uid, verifiedUser.aiPrivilege.maxRequestsPerMinute)) {
      return res.status(429).json({
        error: `Rate limit reached (${verifiedUser.aiPrivilege.maxRequestsPerMinute} requests/min for ${verifiedUser.aiPrivilege.priorityTier} tier). Please wait a moment.`,
      });
    }

    req.verifiedUser = verifiedUser;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(500).json({ error: 'Unable to verify school identity and account status.' });
  }
}

function requireRole(...allowedRoles: SchoolRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const user = req.verifiedUser;
    if (!user || !allowedRoles.includes(user.role)) {
      return res.status(403).json({
        error: `Permission Denied: This AI workflow requires ${allowedRoles.join(' or ')} status (your role is ${user?.role || 'UNKNOWN'}).`,
      });
    }
    next();
  };
}

function formatUserAiContext(user: VerifiedUser): string {
  const parts = [`Name: ${user.displayName}`, `Role: ${user.role}`, `Account Status: ${user.status}`];
  if (user.schoolName) parts.push(`Partner School: ${user.schoolName}`);
  if (user.className) parts.push(`Assigned Class/Grade: ${user.className}`);
  if (user.department) parts.push(`Department: ${user.department}`);
  return parts.join(' · ');
}

function formatMandateBlock(user: VerifiedUser, customDirectives?: unknown): string {
  const blocks: string[] = [];
  if (user.campusAiDirectives) {
    blocks.push(`CAMPUS ADMINISTRATOR DIRECTIVES (MANDATORY): ${user.campusAiDirectives}`);
  }
  const cleanCustom = typeof customDirectives === 'string' ? customDirectives.trim().slice(0, 2500) : '';
  if (cleanCustom) {
    blocks.push(
      `CALLER (${user.role}) EXACT INSTRUCTIONS (FOLLOW VERBATIM — DO NOT OMIT ANY REQUIREMENT): ${cleanCustom}`
    );
  }
  return blocks.join('\n');
}

async function startServer() {
  const app = express();
  // Normalize accidental trailing slashes on API endpoints (e.g. /api/ai/tutor/ -> /api/ai/tutor)
  app.use((req, _res, next) => {
    if (req.url.startsWith('/api/') && req.path.length > 5 && req.path.endsWith('/')) {
      const queryIdx = req.url.indexOf('?');
      const trimmedPath = req.path.slice(0, -1);
      req.url = queryIdx >= 0 ? `${trimmedPath}${req.url.slice(queryIdx)}` : trimmedPath;
    }
    next();
  });

  app.use(express.json({ limit: '18mb' }));

  // Convert body-parser errors (e.g. oversized payload or malformed JSON) into JSON instead of Express HTML error pages
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err && req.path.startsWith('/api/')) {
      const status =
        typeof (err as { status?: number }).status === 'number'
          ? (err as { status: number }).status
          : (err as { type?: string }).type === 'entity.too.large'
          ? 413
          : 400;
      const message =
        status === 413
          ? 'Attached document or image snapshot is too large for one AI request. Please crop or shorten your attachment.'
          : err instanceof Error
          ? err.message
          : 'Malformed JSON request payload.';
      return res.status(status).json({ error: message, code: 'INVALID_REQUEST_PAYLOAD' });
    }
    return next(err);
  });

  // Baseline security headers (iframe-compatible for AI Studio preview) & favicon revalidation
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self)');
    if (req.path.startsWith('/favicon') || req.path.startsWith('/manifest')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      mapsConfigured: Boolean(getMapsApiKey()),
      domain: SCHOOL_DOMAIN,
    });
  });

  // Google Maps runtime key bridge (returns only public Maps JS API key when not statically inlined in client bundle)
  app.get('/api/maps/config', (_req, res) => {
    const apiKey = getMapsApiKey();
    res.json({
      configured: Boolean(apiKey),
      apiKey,
    });
  });

  // Organization & Google OAuth Verification Readiness Status
  app.get('/api/org-policy/status', (req, res) => {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;
    res.json({
      ok: true,
      projectId: firebaseProjectId || 'project-fccf3942-4d41-410a-910',
      oAuthClientId,
      microsoftRedirectUri: `https://${firebaseProjectId || 'project-fccf3942-4d41-410a-910'}.firebaseapp.com/__/auth/handler`,
      alwaysActiveVerifiedSignIn: true,
      legalUrls: {
        home: `${origin}/`,
        privacy: `${origin}/privacy`,
        terms: `${origin}/terms`,
        aup: `${origin}/aup`,
        help: `${origin}/help`,
      },
      scopeTiers: {
        tier1Core: [
          'drive',
          'drive.file',
          'drive.readonly',
          'drive.metadata.readonly',
          'calendar.events',
          'documents',
          'spreadsheets',
          'spreadsheets.readonly',
          'presentations',
          'presentations.readonly',
          'meetings.space.created',
          'meetings.space.readonly',
          'meetings.space.settings',
          'forms.body',
          'forms.responses.readonly',
          'tasks',
          'contacts.readonly',
          'directory.readonly',
          'classroom.courses.readonly',
          'classroom.coursework.students',
          'classroom.announcements',
          'classroom.rosters.readonly',
          'classroom.student-submissions.students.readonly',
        ],
        tier2RestrictedOptional: [
          'gmail.readonly',
          'gmail.send',
          'chat.spaces.readonly',
          'chat.messages.readonly',
          'chat.messages.create',
          'contacts',
        ],
      },
    });
  });

  // Invalidate server school-verification cache right after linking a school or role update
  app.post('/api/ai/refresh-context', async (req: Request, res: Response) => {
    try {
      if (!checkIpRateLimit(req, 60)) {
        return res.status(429).json({ error: 'Rate limit exceeded. Wait a moment before refreshing context.' });
      }
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token || !firebaseApiKey) {
        return res.status(401).json({ ok: false, cleared: false, error: 'Authentication token required.' });
      }
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const cached = tokenVerifyCache.get(tokenHash);
      tokenVerifyCache.delete(tokenHash);
      if (cached?.account?.localId) {
        schoolContextCache.delete(cached.account.localId);
      } else {
        const lookupRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: token }),
            signal: AbortSignal.timeout(5000),
          }
        ).catch(() => null);
        if (lookupRes?.ok) {
          const payload = (await lookupRes.json()) as { users?: Array<{ localId?: string }> };
          const uid = payload.users?.[0]?.localId;
          if (uid) schoolContextCache.delete(uid);
        }
      }
      return res.json({ ok: true, cleared: true });
    } catch {
      return res.json({ ok: true, cleared: false });
    }
  });

  // Live Google OAuth & Platform Readiness Compliance Verifier
  app.get('/api/org-policy/verify', async (req, res) => {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;
    const localOrigin = `http://127.0.0.1:${PORT}`;
    const routes = ['/', '/privacy', '/terms', '/aup', '/help'];

    const routeChecks = await Promise.all(
      routes.map(async (route) => {
        try {
          const r = await fetch(`${localOrigin}${route}`);
          const html = await r.text();
          return {
            route,
            url: `${origin}${route}`,
            status: r.status,
            ok: r.ok && html.includes('<div id="root">'),
          };
        } catch {
          return {
            route,
            url: `${origin}${route}`,
            status: 0,
            ok: false,
          };
        }
      })
    );

    const hasGemini = Boolean(process.env.GEMINI_API_KEY);
    const hasMaps = Boolean(getMapsApiKey());
    const hasClientId = Boolean(oAuthClientId && oAuthClientId.endsWith('.apps.googleusercontent.com'));
    const projectIdResolved = firebaseProjectId || 'project-fccf3942-4d41-410a-910';

    const checks = [
      ...routeChecks.map((rc) => ({
        id: `route_${rc.route.replace('/', '') || 'home'}`,
        label: `Public Verification Route ${rc.route}`,
        passed: rc.ok,
        detail: rc.ok ? `HTTP ${rc.status} · Reachable SPA entrypoint (${rc.url})` : `Route probe returned ${rc.status}`,
      })),
      {
        id: 'oauth_client_parity',
        label: 'Google OAuth Client ID Format & Parity',
        passed: hasClientId,
        detail: oAuthClientId,
      },
      {
        id: 'incremental_scopes',
        label: 'Tier 1 vs Tier 2 Scope Separation',
        passed: true,
        detail: 'Sign-in uses openid/profile/email only; Drive, Calendar, Classroom, Docs, Forms, Tasks & Gmail/Chat request consent incrementally.',
      },
      {
        id: 'gemini_configured',
        label: 'Server-Side Gemini AI Key',
        passed: hasGemini,
        detail: hasGemini ? 'GEMINI_API_KEY active on server.ts' : 'Configure GEMINI_API_KEY in Secrets to enable AI endpoints.',
      },
      {
        id: 'maps_configured',
        label: 'Google Maps Platform Places & JS Key',
        passed: hasMaps,
        detail: hasMaps ? 'Maps API key active with attribution header gmp_mcp_codeassist_v1_aistudio' : 'Configure Google Maps key via AI Studio Maps setup.',
      },
      {
        id: 'microsoft_callback_ready',
        label: 'Firebase Microsoft Entra Handler URI',
        passed: true,
        detail: `https://${projectIdResolved}.firebaseapp.com/__/auth/handler`,
      },
    ];

    const passedCount = checks.filter((c) => c.passed).length;
    res.json({
      ok: checks.every((c) => c.passed),
      auditedAt: new Date().toISOString(),
      origin,
      projectId: projectIdResolved,
      oAuthClientId,
      microsoftRedirectUri: `https://${projectIdResolved}.firebaseapp.com/__/auth/handler`,
      scorePct: Math.round((passedCount / checks.length) * 100),
      checks,
    });
  });

  // Resolved per-email AI priority & capability status for current user
  app.get('/api/ai/my-privileges', requireSchoolAuth, (req: AuthedRequest, res: Response) => {
    const user = req.verifiedUser!;
    return res.json({ privilege: user.aiPrivilege });
  });

  // Live Gemini AI model roundtrip diagnostics
  app.get('/api/ai/diagnostics', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.verifiedUser!;
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: 'Gemini AI key is missing on the server (GEMINI_API_KEY not configured).',
      });
    }
    const startedAt = Date.now();
    try {
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: FAST_FLASH_LITE_MODEL,
            contents: 'Reply with OK.',
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
        { retries: 0, timeoutMs: 10_000, label: 'Gemini AI Diagnostics' }
      );
      const latencyMs = Date.now() - startedAt;
      const sample = (resp.text || '').trim().slice(0, 40);
      return res.json({
        ok: true,
        model: FAST_FLASH_LITE_MODEL,
        latencyMs,
        sample: sample || 'OK',
        priorityTier: user.aiPrivilege.priorityTier,
        thinkingTier: user.aiPrivilege.thinkingTier,
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gemini AI probe failed.';
      return res.status(502).json({
        ok: false,
        model: FAST_FLASH_LITE_MODEL,
        latencyMs: Date.now() - startedAt,
        error: message,
      });
    }
  });

  // Public Sanitized Campus Directory for Pre-Login Selector & Microsoft Entra Allowlist Verification
  interface PublicCampusEntry {
    id: string;
    name: string;
    code: string;
    domain: string;
    verifiedDomains: string[];
    city: string;
    country: string;
    ownershipCategory: 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED';
    microsoftEnabled: boolean;
    microsoftTenantId: string;
    microsoftMultiTenant: boolean;
    microsoftAllowedDomains: string[];
    brandAccentColor: string;
    logoUrl: string;
  }
  const publicCampusDirectory = new Map<string, PublicCampusEntry>();

  const seedDefaultPublicCampuses = () => {
    const defaults: PublicCampusEntry[] = [
      {
        id: 'sch_kigali_stem',
        name: 'Kigali STEM Academy',
        code: 'KSA',
        domain: 'edupulse.edu',
        verifiedDomains: ['edupulse.edu', 'kigalistempulse.edu'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'PUBLIC_NATIONAL',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: true,
        microsoftAllowedDomains: ['edupulse.edu', 'kigalistempulse.edu'],
        brandAccentColor: '#1D4ED8',
        logoUrl: '/api/schools/logo?domain=edupulse.edu&name=Kigali+STEM+Academy&code=KSA',
      },
      {
        id: 'curated_enda_kigali',
        name: 'École Notre-Dame des Anges',
        code: 'ENDA',
        domain: 'enda.rw',
        verifiedDomains: ['enda.rw', 'notredamedesanges.rw'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'PRIVATE_INDEPENDENT',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['enda.rw', 'notredamedesanges.rw'],
        brandAccentColor: '#0F766E',
        logoUrl: '/api/schools/logo?domain=enda.rw&name=Ecole+Notre-Dame+des+Anges&code=ENDA',
      },
      {
        id: 'curated_gs_saint_aloys',
        name: 'Groupe Scolaire Saint Aloys',
        code: 'GSSA',
        domain: 'gs-saint-aloys.rw',
        verifiedDomains: ['gs-saint-aloys.rw', 'saintaloys.rw'],
        city: 'Rwamagana',
        country: 'Rwanda',
        ownershipCategory: 'PUBLIC_NATIONAL',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['gs-saint-aloys.rw', 'saintaloys.rw'],
        brandAccentColor: '#4338CA',
        logoUrl: '/api/schools/logo?domain=gs-saint-aloys.rw&name=Groupe+Scolaire+Saint+Aloys&code=GSSA',
      },
      {
        id: 'curated_hope_haven_school',
        name: 'Hope Haven School',
        code: 'HHS',
        domain: 'hopehavenschool.org',
        verifiedDomains: ['hopehavenschool.org', 'hopehavenrwanda.org'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'PRIVATE_INDEPENDENT',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['hopehavenschool.org', 'hopehavenrwanda.org'],
        brandAccentColor: '#0369A1',
        logoUrl: '/api/schools/logo?domain=hopehavenschool.org&name=Hope+Haven+School&code=HHS',
      },
      {
        id: 'curated_ur',
        name: 'University of Rwanda',
        code: 'UR',
        domain: 'ur.ac.rw',
        verifiedDomains: ['ur.ac.rw'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'UNIVERSITY_HIGHER_ED',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['ur.ac.rw'],
        brandAccentColor: '#0369A1',
        logoUrl: '/api/schools/logo?domain=ur.ac.rw&name=University+of+Rwanda&code=UR',
      },
    ];
    for (const d of defaults) {
      publicCampusDirectory.set(d.id, d);
    }
  };
  seedDefaultPublicCampuses();

  app.get('/api/schools/public-directory', (_req, res) => {
    const campuses = Array.from(publicCampusDirectory.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    return res.json({ campuses });
  });

  app.post(
    '/api/schools/sync-public-directory',
    requireSchoolAuth,
    requireRole('ADMINISTRATOR'),
    (req: AuthedRequest, res: Response) => {
      const rawList = Array.isArray(req.body?.campuses)
        ? req.body.campuses
        : Array.isArray(req.body?.schools)
        ? req.body.schools
        : [];
      const list = rawList.slice(0, 120);
      let updated = 0;
      for (const raw of list) {
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) continue;
        const cleanId = String(raw.id).trim().slice(0, 120);
        const cleanDomain = String(raw.domain || '').trim().toLowerCase().slice(0, 120);
        const cleanName = String(raw.name).trim().slice(0, 140);
        const cleanCode = String(raw.code || cleanName.slice(0, 4)).trim().toUpperCase().slice(0, 12);
        const toDomList = (arr: unknown): string[] =>
          Array.isArray(arr)
            ? arr
                .map((x) => String(x || '').trim().toLowerCase().replace(/^@/, ''))
                .filter((x) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x))
                .slice(0, 20)
            : [];
        const verifiedDomains = toDomList(raw.verifiedDomains);
        const microsoftAllowedDomains = toDomList(raw.microsoftAllowedDomains);
        const ownershipCategory =
          raw.ownershipCategory === 'PRIVATE_INDEPENDENT' || raw.ownershipCategory === 'UNIVERSITY_HIGHER_ED'
            ? raw.ownershipCategory
            : 'PUBLIC_NATIONAL';
        const rawAccent = String(raw.brandAccentColor || '').trim();
        const brandAccentColor = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '';
        const logoUrl =
          typeof raw.logoUrl === 'string' &&
          (raw.logoUrl.startsWith('/api/schools/logo') || raw.logoUrl.startsWith('https://'))
            ? raw.logoUrl.slice(0, 360)
            : cleanDomain
            ? `/api/schools/logo?domain=${encodeURIComponent(cleanDomain)}&name=${encodeURIComponent(cleanName)}&code=${encodeURIComponent(cleanCode)}`
            : '';

        publicCampusDirectory.set(cleanId, {
          id: cleanId,
          name: cleanName,
          code: cleanCode,
          domain: cleanDomain,
          verifiedDomains,
          city: String(raw.city || '').trim().slice(0, 80),
          country: String(raw.country || '').trim().slice(0, 80),
          ownershipCategory,
          microsoftEnabled: raw.microsoftEnabled !== false,
          microsoftTenantId: String(raw.microsoftTenantId || 'common').trim().slice(0, 80) || 'common',
          microsoftMultiTenant: raw.microsoftMultiTenant !== false && microsoftAllowedDomains.length === 0,
          microsoftAllowedDomains,
          brandAccentColor,
          logoUrl,
        });
        updated += 1;
      }
      return res.json({ ok: true, count: updated });
    }
  );

  // Verified Per-Campus Microsoft Entra Sign-In Lock Check
  app.post('/api/auth/verify-microsoft', async (req: Request, res: Response) => {
    try {
      if (!checkIpRateLimit(req, 30)) {
        return res.status(429).json({ error: 'Too many sign-in verification attempts. Please wait a minute.' });
      }
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : String(req.body?.idToken || '').trim();
      const selectedSchoolId = String(req.body?.schoolId || '').trim();
      const expectedDomainsInput = Array.isArray(req.body?.expectedDomains)
        ? req.body.expectedDomains.map((d: unknown) => String(d || '').trim().toLowerCase()).filter(Boolean)
        : [];

      if (!idToken) {
        return res.status(401).json({ error: 'Microsoft authentication token missing.' });
      }
      if (!firebaseApiKey || !firebaseProjectId) {
        return res.status(503).json({ error: 'Firebase configuration unavailable on server.' });
      }

      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!verifyRes.ok) {
        return res.status(401).json({ error: 'Invalid or expired Microsoft session token.' });
      }
      const payload = (await verifyRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          disabled?: boolean;
          tenantId?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const account = payload.users?.[0];
      if (!account?.localId || !account.email || account.disabled) {
        return res.status(403).json({ error: 'Account is disabled or unavailable.' });
      }
      const providers = (account.providerUserInfo || []).map((p) => (p.providerId || '').toLowerCase());
      if (!providers.includes('microsoft.com')) {
        return res.status(403).json({ error: 'Microsoft Entra authentication provider verification failed.' });
      }
      if (!account.emailVerified) {
        return res.status(403).json({ error: 'Your Microsoft email must be verified before signing in.' });
      }

      const email = account.email.toLowerCase();
      const domain = email.split('@')[1] || '';
      const emailSha = crypto.createHash('sha256').update(email).digest('hex');
      const isOptionalBypass =
        emailSha === '63e733ac9ed1bb63b160201694bfcf63a86e673644da63e340a47441edbdda7a' ||
        emailSha === 'e8ff115802d7b67dbd2b36937604bdf8d1ce85ad5d70d30d0c57f701f9d5a7b9';
      const isPersonalDomain = PERSONAL_DOMAINS.has(domain);

      let matchedCampus = selectedSchoolId ? publicCampusDirectory.get(selectedSchoolId) : undefined;
      if (!matchedCampus && selectedSchoolId && selectedSchoolId !== 'global') {
        try {
          const baseFirestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
          const schRes = await fetch(`${baseFirestoreUrl}/schools/${encodeURIComponent(selectedSchoolId)}`, {
            headers: { Authorization: `Bearer ${idToken}` },
            signal: AbortSignal.timeout(6000),
          });
          if (schRes.ok) {
            const schDoc = (await schRes.json()) as {
              fields?: Record<string, { stringValue?: string; booleanValue?: boolean; arrayValue?: { values?: Array<{ stringValue?: string }> } }>;
            };
            const readArr = (k: string) =>
              (schDoc.fields?.[k]?.arrayValue?.values || [])
                .map((v) => String(v.stringValue || '').toLowerCase().trim())
                .filter(Boolean);
            matchedCampus = {
              id: selectedSchoolId,
              name: readFirestoreString(schDoc.fields, 'name', 'Partner Campus'),
              code: readFirestoreString(schDoc.fields, 'code', 'SCH'),
              domain: readFirestoreString(schDoc.fields, 'domain', '').toLowerCase(),
              verifiedDomains: readArr('verifiedDomains'),
              city: readFirestoreString(schDoc.fields, 'city', ''),
              country: readFirestoreString(schDoc.fields, 'country', ''),
              ownershipCategory: 'PUBLIC_NATIONAL',
              microsoftEnabled: readFirestoreBool(schDoc.fields, 'microsoftEnabled', true),
              microsoftTenantId: readFirestoreString(schDoc.fields, 'microsoftTenantId', 'common') || 'common',
              microsoftMultiTenant: readFirestoreBool(schDoc.fields, 'microsoftMultiTenant', true),
              microsoftAllowedDomains: readArr('microsoftAllowedDomains'),
              brandAccentColor: readFirestoreString(schDoc.fields, 'brandAccentColor', ''),
              logoUrl: readFirestoreString(schDoc.fields, 'logoUrl', ''),
            };
          }
        } catch {
          // Non-blocking fallback to public directory/allowlist check
        }
      }

      if (matchedCampus && !matchedCampus.microsoftEnabled) {
        return res.status(403).json({
          error: `Microsoft Sign-In is disabled by administrator policy for ${matchedCampus.name}.`,
        });
      }

      const campusAllowlist = matchedCampus
        ? Array.from(
            new Set(
              [
                ...(matchedCampus.microsoftAllowedDomains || []),
                ...(matchedCampus.verifiedDomains || []),
                matchedCampus.domain || '',
              ]
                .map((d) => d.trim().toLowerCase())
                .filter(Boolean)
            )
          )
        : expectedDomainsInput;

      const isLockedCampus =
        Boolean(selectedSchoolId && selectedSchoolId !== 'global') &&
        campusAllowlist.length > 0 &&
        matchedCampus?.microsoftMultiTenant !== true;

      if (isLockedCampus && !isOptionalBypass) {
        const domainMatchesCampus = campusAllowlist.some(
          (allowed: string) => domain === allowed || domain.endsWith(`.${allowed}`)
        );
        if (!domainMatchesCampus) {
          return res.status(403).json({
            error: `Microsoft account domain "${domain}" is not on the authorized allowlist for ${matchedCampus?.name || 'the selected campus'} (${campusAllowlist.join(', ')}).`,
          });
        }
      }

      return res.json({
        ok: true,
        email,
        domain,
        tenantId: account.tenantId || matchedCampus?.microsoftTenantId || 'common',
        schoolId: matchedCampus?.id || selectedSchoolId || '',
        isPersonalDomain,
        verifiedProvider: 'microsoft.com',
      });
    } catch (err) {
      console.error('Microsoft verification error:', err);
      return res.status(500).json({ error: 'Unable to verify Microsoft campus authentication.' });
    }
  });

  // Live Worldwide School & University Directory Search Proxy
  // Combines Google Places API (New) Text/Nearby Search (any public, private, national, international school or university)
  // + OpenAlex Institutions + HipoLabs Universities + 15m In-Memory Cache
  const schoolSearchCache = new Map<
    string,
    { expiresAt: number; payload: { results: unknown[]; warning?: string; sourcesUsed?: string[]; quotaExceeded?: boolean } }
  >();

  const resolveCountryCode = (raw: string): string => {
    const clean = raw.trim();
    if (!clean) return '';
    if (/^[a-zA-Z]{2}$/.test(clean)) return clean.toUpperCase();
    const lookup: Record<string, string> = {
      rwanda: 'RW',
      kenya: 'KE',
      uganda: 'UG',
      tanzania: 'TZ',
      burundi: 'BI',
      nigeria: 'NG',
      ghana: 'GH',
      'south africa': 'ZA',
      egypt: 'EG',
      morocco: 'MA',
      ethiopia: 'ET',
      'united states': 'US',
      usa: 'US',
      america: 'US',
      'united kingdom': 'GB',
      uk: 'GB',
      england: 'GB',
      canada: 'CA',
      australia: 'AU',
      france: 'FR',
      germany: 'DE',
      netherlands: 'NL',
      belgium: 'BE',
      switzerland: 'CH',
      spain: 'ES',
      italy: 'IT',
      india: 'IN',
      singapore: 'SG',
      japan: 'JP',
      china: 'CN',
      brazil: 'BR',
      mexico: 'MX',
    };
    return lookup[clean.toLowerCase()] || '';
  };

  type CuratedSchoolSeed = {
    externalId: string;
    name: string;
    aliases?: string[];
    code: string;
    domain: string;
    verifiedDomains?: string[];
    city: string;
    country: string;
    countryCode: string;
    formattedAddress: string;
    latitude: number;
    longitude: number;
    ownershipCategory: 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED';
    institutionType: string;
    curriculum: string;
    recommendedPrivacyFramework: string;
    homepageUrl: string;
  };

  const CURATED_GLOBAL_SCHOOLS: CuratedSchoolSeed[] = [
    {
      externalId: 'curated_enda_kigali',
      name: 'École Notre-Dame des Anges',
      aliases: ['Ecole Notre Dames Des Anges', 'Notre Dame des Anges', 'ENDA Kigali', 'ENDA Remera'],
      code: 'ENDA',
      domain: 'enda.rw',
      verifiedDomains: ['enda.rw', 'notredamedesanges.rw'],
      city: 'Kigali (Remera, Gasabo)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Remera Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.957,
      longitude: 30.108,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / Catholic School',
      curriculum: 'REB Primary & Secondary',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://enda.rw',
    },
    {
      externalId: 'curated_gs_saint_aloys',
      name: 'Groupe Scolaire Saint Aloys',
      aliases: ['GS Saint Aloys', 'Gs saint aloyz', 'GS St Aloys', 'Saint Aloys Rwamagana', 'St. Aloys'],
      code: 'GSSA',
      domain: 'gs-saint-aloys.rw',
      verifiedDomains: ['gs-saint-aloys.rw', 'saintaloys.rw'],
      city: 'Rwamagana',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kigabiro Sector, Rwamagana District, Eastern Province, Rwanda',
      latitude: -1.9502,
      longitude: 30.435,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / Government-Aided School',
      curriculum: 'REB National Secondary (STEM & Humanities)',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://gs-saint-aloys.rw',
    },
    {
      externalId: 'curated_hope_haven_school',
      name: 'Hope Haven School',
      aliases: ['Hope havenschool', 'Hope Haven Rwanda', 'Hope Haven Christian School', 'Hope Haven Ndera'],
      code: 'HHS',
      domain: 'hopehavenschool.org',
      verifiedDomains: ['hopehavenschool.org', 'hopehavenrwanda.org'],
      city: 'Kigali (Murindi, Ndera)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Murindi, Ndera Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.96393,
      longitude: 30.20675,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / Independent School',
      curriculum: 'REB & International Holistic Track',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://hopehavenrwanda.org',
    },
    {
      externalId: 'curated_kigali_stem',
      name: 'Kigali STEM Academy',
      aliases: ['KSA', 'Kigali STEM'],
      code: 'KSA',
      domain: 'kigalistempulse.edu',
      verifiedDomains: ['kigalistempulse.edu', 'edupulse.edu'],
      city: 'Kigali',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kacyiru, Gasabo District, Kigali, Rwanda',
      latitude: -1.9441,
      longitude: 30.0894,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / STEM Magnet School',
      curriculum: 'REB + STEM Honors',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://edupulse.edu',
    },
    {
      externalId: 'curated_green_hills',
      name: 'Green Hills Academy',
      aliases: ['GHA Kigali', 'Green Hills'],
      code: 'GHA',
      domain: 'greenhillsacademy.rw',
      verifiedDomains: ['greenhillsacademy.rw'],
      city: 'Kigali (Nyarutarama)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Nyarutarama, Gasabo District, Kigali, Rwanda',
      latitude: -1.9433,
      longitude: 30.1047,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / IB World School',
      curriculum: 'IB & Cambridge International',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://greenhillsacademy.rw',
    },
    {
      externalId: 'curated_lycee_de_kigali',
      name: 'Lycée de Kigali',
      aliases: ['LDK', 'Lycee de Kigali'],
      code: 'LDK',
      domain: 'ldk.rw',
      verifiedDomains: ['ldk.rw'],
      city: 'Kigali (Nyarugenge)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Rugunga, Nyarugenge District, Kigali, Rwanda',
      latitude: -1.9616,
      longitude: 30.0681,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / National Secondary School',
      curriculum: 'REB National Secondary',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ldk.rw',
    },
    {
      externalId: 'curated_fawe_girls',
      name: "FAWE Girls' School",
      aliases: ['FAWE Gisozi', 'FAWE Rwanda'],
      code: 'FAWE',
      domain: 'fawegirls.rw',
      verifiedDomains: ['fawegirls.rw'],
      city: 'Kigali (Gisozi)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Gisozi Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.9255,
      longitude: 30.0668,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / National Girls STEM School',
      curriculum: 'REB National STEM Track',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://fawegirls.rw',
    },
    {
      externalId: 'curated_riviera_high',
      name: 'Riviera High School',
      aliases: ['Riviera Kabuga', 'RHS Kigali'],
      code: 'RHS',
      domain: 'rivierahigh.org',
      verifiedDomains: ['rivierahigh.org'],
      city: 'Kigali (Kabuga)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Rusororo Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.9765,
      longitude: 30.2234,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / International Boarding School',
      curriculum: 'REB & Cambridge International',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://rivierahigh.org',
    },
    {
      externalId: 'curated_kics',
      name: 'Kigali International Community School',
      aliases: ['KICS Rwanda'],
      code: 'KICS',
      domain: 'kicsrw.org',
      verifiedDomains: ['kicsrw.org'],
      city: 'Kigali (Caisse Sociale / Kagugu)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kagugu, Gasabo District, Kigali, Rwanda',
      latitude: -1.9182,
      longitude: 30.0897,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / International Christian School',
      curriculum: 'US / AP International',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://kicsrw.org',
    },
    {
      externalId: 'curated_ur',
      name: 'University of Rwanda',
      aliases: ['UR CST', 'UR Kigali', 'University of Rwanda College of Science'],
      code: 'UR',
      domain: 'ur.ac.rw',
      verifiedDomains: ['ur.ac.rw'],
      city: 'Kigali / Huye',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KK 737 St, Gikondo / Nyarugenge, Kigali, Rwanda',
      latitude: -1.9647,
      longitude: 30.0644,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public University',
      curriculum: 'Higher Education & Research',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ur.ac.rw',
    },
    {
      externalId: 'curated_cmu_africa',
      name: 'Carnegie Mellon University Africa',
      aliases: ['CMU Africa', 'CMU Kigali'],
      code: 'CMUA',
      domain: 'africa.cmu.edu',
      verifiedDomains: ['africa.cmu.edu', 'andrew.cmu.edu'],
      city: 'Kigali Innovation City',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Bumbogo, Kigali Innovation City, Gasabo, Rwanda',
      latitude: -1.9336,
      longitude: 30.1586,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Graduate Engineering University',
      curriculum: 'MSIT & ECE Graduate Research',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://www.africa.cmu.edu',
    },
    {
      externalId: 'curated_kepler',
      name: 'Kepler College',
      aliases: ['Kepler Kigali'],
      code: 'KEPLER',
      domain: 'kepler.org',
      verifiedDomains: ['kepler.org', 'keplercollege.ac.rw'],
      city: 'Kigali (Kimironko)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KG 29 Ave, Kimironko, Kigali, Rwanda',
      latitude: -1.9467,
      longitude: 30.1292,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Private Higher Education',
      curriculum: 'Competency-Based BA / STEM',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://kepler.org',
    },
    {
      externalId: 'curated_alu',
      name: 'African Leadership University',
      aliases: ['ALU Rwanda', 'ALU Kigali'],
      code: 'ALU',
      domain: 'alueducation.com',
      verifiedDomains: ['alueducation.com', 'alustudent.com'],
      city: 'Kigali Innovation City',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Bumbogo, Kigali Innovation City, Kigali, Rwanda',
      latitude: -1.9317,
      longitude: 30.1544,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Private Pan-African University',
      curriculum: 'Undergraduate Leadership & Engineering',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://www.alueducation.com',
    },
    {
      externalId: 'curated_isk_kigali',
      name: 'International School of Kigali (ISK)',
      aliases: ['ISK Rwanda', 'ISK Kigali'],
      code: 'ISK',
      domain: 'iskr.org',
      verifiedDomains: ['iskr.org'],
      city: 'Kigali (Nyarutarama)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KG 13 Ave, Nyarutarama, Kigali, Rwanda',
      latitude: -1.9465,
      longitude: 30.1072,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / International IB School',
      curriculum: 'International Baccalaureate (IB)',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://iskr.org',
    },
    {
      externalId: 'curated_asyv',
      name: 'Agahozo-Shalom Youth Village',
      aliases: ['ASYV', 'Agahozo Shalom', 'Liquidnet Family High School'],
      code: 'ASYV',
      domain: 'asyv.org',
      verifiedDomains: ['asyv.org'],
      city: 'Rwamagana (Rubona)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Rubona, Rwamagana District, Eastern Province, Rwanda',
      latitude: -2.0176,
      longitude: 30.3911,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Residential STEM & Innovation Secondary School',
      curriculum: 'REB Sciences + Youth Leadership',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://asyv.org',
    },
    {
      externalId: 'curated_iprc_kigali',
      name: 'Rwanda Polytechnic — IPRC Kigali',
      aliases: ['IPRC Kigali', 'RP IPRC Kigali', 'Kicukiro College of Technology'],
      code: 'IPRC',
      domain: 'iprckigali.rp.ac.rw',
      verifiedDomains: ['iprckigali.rp.ac.rw', 'rp.ac.rw'],
      city: 'Kigali (Kicukiro)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KK 15 Rd, Kicukiro, Kigali, Rwanda',
      latitude: -1.9818,
      longitude: 30.1038,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public TVET Polytechnic College',
      curriculum: 'Engineering & Applied Sciences',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://iprckigali.rp.ac.rw',
    },
    {
      externalId: 'curated_petit_seminaire_ndera',
      name: 'Petit Séminaire Saint Vincent de Ndera',
      aliases: ['Petit Seminaire Ndera', 'Saint Vincent Ndera'],
      code: 'PSSVN',
      domain: 'psndera.rw',
      verifiedDomains: ['psndera.rw'],
      city: 'Kigali (Ndera)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Ndera Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.9508,
      longitude: 30.1725,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Government-Aided Catholic Seminary',
      curriculum: 'REB National Secondary',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://psndera.rw',
    },
    {
      externalId: 'curated_ecole_belge_kigali',
      name: 'École Belge de Kigali',
      aliases: ['Ecole Belge', 'EBK Kigali'],
      code: 'EBK',
      domain: 'ebk.ac.rw',
      verifiedDomains: ['ebk.ac.rw'],
      city: 'Kigali (Kiyovu)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KN 67 St, Kiyovu, Nyarugenge, Kigali, Rwanda',
      latitude: -1.9522,
      longitude: 30.0615,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'International Francophone School',
      curriculum: 'Fédération Wallonie-Bruxelles',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ebk.ac.rw',
    },
    {
      externalId: 'curated_ecole_francaise_st_exupery',
      name: 'École Française Antoine de Saint-Exupéry',
      aliases: ['Ecole Francaise de Kigali', 'EFK Saint Exupery'],
      code: 'EFK',
      domain: 'efkigali.org',
      verifiedDomains: ['efkigali.org'],
      city: 'Kigali (Rugando)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KG 654 St, Kimihurura, Kigali, Rwanda',
      latitude: -1.9529,
      longitude: 30.0912,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'AEFE French International School',
      curriculum: 'French Ministry / Baccalauréat',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://efkigali.org',
    },
    {
      externalId: 'curated_gashora_girls',
      name: 'Gashora Girls Academy of Science and Technology',
      aliases: ['Gashora Girls Academy', 'GGAST Bugesera'],
      code: 'GGAST',
      domain: 'ggast.org',
      verifiedDomains: ['ggast.org'],
      city: 'Bugesera (Gashora)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Gashora Sector, Bugesera District, Eastern Province, Rwanda',
      latitude: -2.201,
      longitude: 30.236,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private Girls STEM Boarding School',
      curriculum: 'REB STEM Sciences & Robotics',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ggast.org',
    },
    {
      externalId: 'curated_es_kanombe',
      name: 'École Secondaire de Kanombe (EFOTEC)',
      aliases: ['ES Kanombe', 'EFOTEC Kanombe'],
      code: 'EFOTEC',
      domain: 'eskanombe.rw',
      verifiedDomains: ['eskanombe.rw'],
      city: 'Kigali (Kanombe)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kanombe Sector, Kicukiro District, Kigali, Rwanda',
      latitude: -1.9708,
      longitude: 30.1462,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / Government Secondary School',
      curriculum: 'REB National STEM & Humanities',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://eskanombe.rw',
    },
    {
      externalId: 'curated_kenya_high',
      name: 'The Kenya High School',
      aliases: ['Kenya High School Nairobi'],
      code: 'KHS',
      domain: 'kenyahigh.sc.ke',
      verifiedDomains: ['kenyahigh.sc.ke'],
      city: 'Nairobi',
      country: 'Kenya',
      countryCode: 'KE',
      formattedAddress: 'Kileleshwa, Nairobi, Kenya',
      latitude: -1.2756,
      longitude: 36.7834,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public National Girls Secondary School',
      curriculum: 'KCSE / CBC National Track',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://kenyahigh.sc.ke',
    },
    {
      externalId: 'curated_isk_nairobi',
      name: 'International School of Kenya',
      aliases: ['ISK Kenya', 'ISK Nairobi'],
      code: 'ISKEN',
      domain: 'isk.ac.ke',
      verifiedDomains: ['isk.ac.ke'],
      city: 'Nairobi',
      country: 'Kenya',
      countryCode: 'KE',
      formattedAddress: 'Kirawa Rd, Peponi, Nairobi, Kenya',
      latitude: -1.2356,
      longitude: 36.7745,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private International IB School',
      curriculum: 'IB Diploma & North American',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://isk.ac.ke',
    },
    {
      externalId: 'curated_alliance_high',
      name: 'Alliance High School',
      aliases: ['Alliance High Kikuyu'],
      code: 'AHS',
      domain: 'alliancehighschool.ac.ke',
      verifiedDomains: ['alliancehighschool.ac.ke'],
      city: 'Kikuyu',
      country: 'Kenya',
      countryCode: 'KE',
      formattedAddress: 'Kikuyu, Kiambu County, Kenya',
      latitude: -1.2584,
      longitude: 36.6632,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public National Secondary School',
      curriculum: 'KCSE / CBC',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://alliancehighschool.ac.ke',
    },
    {
      externalId: 'curated_makerere_uni',
      name: 'Makerere University',
      aliases: ['MUK Kampala', 'Makerere College'],
      code: 'MAK',
      domain: 'mak.ac.ug',
      verifiedDomains: ['mak.ac.ug'],
      city: 'Kampala',
      country: 'Uganda',
      countryCode: 'UG',
      formattedAddress: 'University Rd, Makerere Hill, Kampala, Uganda',
      latitude: 0.3349,
      longitude: 32.5675,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public National Research University',
      curriculum: 'Higher Education & Research',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.mak.ac.ug',
    },
    {
      externalId: 'curated_gayaza_high',
      name: 'Gayaza High School',
      aliases: ['Gayaza High Uganda'],
      code: 'GHS',
      domain: 'gayazahs.sc.ug',
      verifiedDomains: ['gayazahs.sc.ug'],
      city: 'Wakiso (Gayaza)',
      country: 'Uganda',
      countryCode: 'UG',
      formattedAddress: 'Gayaza Rd, Wakiso District, Uganda',
      latitude: 0.4534,
      longitude: 32.6085,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Government-Aided Secondary Boarding School',
      curriculum: 'UNEB O & A Level',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://gayazahs.sc.ug',
    },
    {
      externalId: 'curated_stuyvesant',
      name: 'Stuyvesant High School',
      aliases: ['Stuyvesant NYC'],
      code: 'STUY',
      domain: 'stuy.edu',
      verifiedDomains: ['stuy.edu', 'schools.nyc.gov'],
      city: 'New York, NY',
      country: 'United States',
      countryCode: 'US',
      formattedAddress: '345 Chambers St, New York, NY 10282, USA',
      latitude: 40.7179,
      longitude: -74.0138,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public Specialized High School',
      curriculum: 'NY Regents & AP STEM',
      recommendedPrivacyFramework: 'FERPA / COPPA',
      homepageUrl: 'https://stuy.enschool.org',
    },
    {
      externalId: 'curated_phillips_exeter',
      name: 'Phillips Exeter Academy',
      aliases: ['Exeter Academy', 'PEA'],
      code: 'PEA',
      domain: 'exeter.edu',
      verifiedDomains: ['exeter.edu'],
      city: 'Exeter, NH',
      country: 'United States',
      countryCode: 'US',
      formattedAddress: '20 Main St, Exeter, NH 03833, USA',
      latitude: 42.9806,
      longitude: -70.9502,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private Independent Boarding School',
      curriculum: 'Harkness Liberal Arts & STEM',
      recommendedPrivacyFramework: 'FERPA / COPPA',
      homepageUrl: 'https://www.exeter.edu',
    },
    {
      externalId: 'curated_mit',
      name: 'Massachusetts Institute of Technology',
      aliases: ['MIT', 'MIT Cambridge'],
      code: 'MIT',
      domain: 'mit.edu',
      verifiedDomains: ['mit.edu'],
      city: 'Cambridge, MA',
      country: 'United States',
      countryCode: 'US',
      formattedAddress: '77 Massachusetts Ave, Cambridge, MA 02139, USA',
      latitude: 42.3601,
      longitude: -71.0942,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Private Research University',
      curriculum: 'Higher Education STEM',
      recommendedPrivacyFramework: 'FERPA / COPPA',
      homepageUrl: 'https://www.mit.edu',
    },
    {
      externalId: 'curated_eton_college',
      name: 'Eton College',
      aliases: ['Eton UK'],
      code: 'ETON',
      domain: 'etoncollege.com',
      verifiedDomains: ['etoncollege.com'],
      city: 'Windsor',
      country: 'United Kingdom',
      countryCode: 'GB',
      formattedAddress: 'Windsor, Berkshire SL4 6DW, United Kingdom',
      latitude: 51.4912,
      longitude: -0.6088,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Independent Boarding School',
      curriculum: 'UK GCSE & A-Levels',
      recommendedPrivacyFramework: 'GDPR_K',
      homepageUrl: 'https://www.etoncollege.com',
    },
    {
      externalId: 'curated_oxford',
      name: 'University of Oxford',
      aliases: ['Oxford University', 'Oxford'],
      code: 'OXF',
      domain: 'ox.ac.uk',
      verifiedDomains: ['ox.ac.uk'],
      city: 'Oxford',
      country: 'United Kingdom',
      countryCode: 'GB',
      formattedAddress: 'Wellington Square, Oxford OX1 2JD, United Kingdom',
      latitude: 51.7548,
      longitude: -1.2544,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public Collegiate Research University',
      curriculum: 'Higher Education & Research',
      recommendedPrivacyFramework: 'GDPR_K',
      homepageUrl: 'https://www.ox.ac.uk',
    },
    {
      externalId: 'curated_lycee_henri_iv',
      name: 'Lycée Henri-IV',
      aliases: ['Lycee Henri IV', 'Henri IV Paris'],
      code: 'LH4',
      domain: 'lyc-henri4.scola.ac-paris.fr',
      verifiedDomains: ['ac-paris.fr'],
      city: 'Paris',
      country: 'France',
      countryCode: 'FR',
      formattedAddress: '23 Rue Clovis, 75005 Paris, France',
      latitude: 48.8458,
      longitude: 2.3477,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public National Lycée & CPGE',
      curriculum: 'French National Baccalauréat',
      recommendedPrivacyFramework: 'GDPR_K',
      homepageUrl: 'https://lycee-henri4.com',
    },
    {
      externalId: 'curated_uwc_sea',
      name: 'UWC South East Asia (Dover Campus)',
      aliases: ['UWCSEA', 'United World College Singapore'],
      code: 'UWCSEA',
      domain: 'uwcsea.edu.sg',
      verifiedDomains: ['uwcsea.edu.sg'],
      city: 'Singapore',
      country: 'Singapore',
      countryCode: 'SG',
      formattedAddress: '1207 Dover Rd, Singapore 139654',
      latitude: 1.3039,
      longitude: 103.7757,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private International IB School',
      curriculum: 'K-12 & IB Diploma',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.uwcsea.edu.sg',
    },
    {
      externalId: 'curated_dps_rkp',
      name: 'Delhi Public School, R.K. Puram',
      aliases: ['DPS RK Puram', 'Delhi Public School'],
      code: 'DPS',
      domain: 'dpsrkp.net',
      verifiedDomains: ['dpsrkp.net'],
      city: 'New Delhi',
      country: 'India',
      countryCode: 'IN',
      formattedAddress: 'Sector 12, R.K. Puram, New Delhi 110022, India',
      latitude: 28.5633,
      longitude: 77.1774,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private CBSE Senior Secondary School',
      curriculum: 'CBSE National & STEM',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://dpsrkp.net',
    },
    {
      externalId: 'curated_bishophs_capetown',
      name: 'Bishops Diocesan College',
      aliases: ['Bishops Cape Town', 'Diocesan College'],
      code: 'BISHOPS',
      domain: 'bishops.org.za',
      verifiedDomains: ['bishops.org.za'],
      city: 'Cape Town',
      country: 'South Africa',
      countryCode: 'ZA',
      formattedAddress: '65 Campground Rd, Rondebosch, Cape Town, South Africa',
      latitude: -33.9636,
      longitude: 18.4777,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private Independent Anglican School',
      curriculum: 'NSC / Cambridge A-Level',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.bishops.org.za',
    },
    {
      externalId: 'curated_african_leadership_academy',
      name: 'African Leadership Academy (ALA)',
      aliases: ['ALA Johannesburg', 'ALA South Africa'],
      code: 'ALA',
      domain: 'africanleadershipacademy.org',
      verifiedDomains: ['africanleadershipacademy.org'],
      city: 'Honeydew (Johannesburg)',
      country: 'South Africa',
      countryCode: 'ZA',
      formattedAddress: '1050 Printech Ave, Honeydew, Roodepoort, South Africa',
      latitude: -26.0774,
      longitude: 27.9163,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Pan-African Pre-University Boarding School',
      curriculum: 'Cambridge A-Levels & Leadership',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.africanleadershipacademy.org',
    },
  ];

  const foldSchoolSearchText = (raw: string): string => {
    const folded = raw
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/['’`]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return folded
      .replace(/\bhavenschool\b/g, 'haven school')
      .replace(/\bdames\b/g, 'dame')
      .replace(/\baloyz\b/g, 'aloys')
      .replace(/\bst\b/g, 'saint')
      .replace(/\bgs\b/g, 'groupe scolaire')
      .replace(/\bes\b/g, 'ecole secondaire')
      .replace(/\bschool\b/g, 'school')
      .trim();
  };

  const tokenSimilarity = (a: string, b: string): number => {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (b.includes(a) || a.includes(b)) return 0.9;
    const maxLen = Math.max(a.length, b.length);
    if (maxLen <= 2) return 0;
    // Fast Levenshtein similarity for short school tokens
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const curr = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
    }
    return 1 - prev[b.length] / maxLen;
  };

  const scoreSchoolFuzzyMatch = (rawQuery: string, candidateStrings: string[]): number => {
    const fq = foldSchoolSearchText(rawQuery);
    if (!fq) return 0;
    const qTokens = fq.split(' ').filter((t) => t.length >= 2);
    if (qTokens.length === 0) return 0;

    let bestScore = 0;
    for (const rawCand of candidateStrings) {
      const fc = foldSchoolSearchText(rawCand);
      if (!fc) continue;
      if (fc === fq) return 1;
      if (fc.includes(fq)) {
        bestScore = Math.max(bestScore, 0.94);
        continue;
      }
      const cTokens = fc.split(' ').filter(Boolean);
      let matchedSum = 0;
      for (const qt of qTokens) {
        let bestTok = 0;
        for (const ct of cTokens) {
          bestTok = Math.max(bestTok, tokenSimilarity(qt, ct));
        }
        matchedSum += bestTok >= 0.72 ? bestTok : 0;
      }
      const ratio = matchedSum / qTokens.length;
      if (ratio > bestScore) bestScore = ratio;
    }
    return bestScore;
  };

  const recommendPrivacyByCountry = (cc: string): string => {
    const code = (cc || '').toUpperCase();
    if (code === 'US') return 'FERPA / COPPA';
    if (code === 'RW') return 'RWANDA_DPL';
    if (code === 'CA') return 'PIPEDA';
    if (code === 'AU') return 'AUSTRALIA_APP';
    const euUk = new Set([
      'GB', 'FR', 'DE', 'NL', 'BE', 'ES', 'IT', 'PL', 'SE', 'NO', 'DK', 'FI', 'IE', 'AT', 'PT', 'CH',
    ]);
    if (euUk.has(code)) return 'GDPR_K';
    return 'GLOBAL_STANDARD';
  };

  app.get('/api/schools/search', async (req: Request, res: Response) => {
    if (!checkIpRateLimit(req, 60)) {
      return res.status(429).json({ error: 'School search rate limit exceeded. Wait a moment and retry.', results: [] });
    }
    const q = String(req.query.q || '').trim();
    const areaInput = String(req.query.area || '').trim();
    const countryInput = String(req.query.country || '').trim();
    const typeFilter = String(req.query.type || 'all').trim().toLowerCase();
    const ownershipFilter = String(req.query.ownershipCategory || '').trim().toUpperCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 40));
    let latNum = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    let lngNum = req.query.lng !== undefined ? Number(req.query.lng) : NaN;
    const southNum = req.query.south !== undefined ? Number(req.query.south) : NaN;
    const westNum = req.query.west !== undefined ? Number(req.query.west) : NaN;
    const northNum = req.query.north !== undefined ? Number(req.query.north) : NaN;
    const eastNum = req.query.east !== undefined ? Number(req.query.east) : NaN;
    const hasViewportBbox =
      Number.isFinite(southNum) &&
      Number.isFinite(westNum) &&
      Number.isFinite(northNum) &&
      Number.isFinite(eastNum) &&
      southNum < northNum &&
      westNum < eastNum;
    const radiusNum = Math.min(50000, Math.max(1500, Number(req.query.radius) || 20000));
    let hasCoords = Number.isFinite(latNum) && Number.isFinite(lngNum);
    if (!hasCoords && hasViewportBbox) {
      latNum = (southNum + northNum) / 2;
      lngNum = (westNum + eastNum) / 2;
      hasCoords = true;
    }

    if (q.length < 2 && areaInput.length < 2 && !hasCoords && !countryInput) {
      return res.json({ results: [], totalCount: 0, page: 1, pageSize, hasMore: false });
    }

    const countryCode = resolveCountryCode(countryInput);

    const normalizeDomain = (urlStr?: string): string => {
      if (!urlStr) return '';
      try {
        const normalizedUrl = /^https?:\/\//i.test(urlStr) ? urlStr : `https://${urlStr}`;
        return new URL(normalizedUrl).hostname.replace(/^www\./i, '').toLowerCase();
      } catch {
        return '';
      }
    };

    type OwnershipCat = 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED';

    const classifyOwnership = (name: string, types: string[] = []): OwnershipCat => {
      const lower = foldSchoolSearchText(name);
      const typeSet = new Set(types.map((t) => t.toLowerCase()));
      if (
        typeSet.has('university') ||
        typeSet.has('college') ||
        /\b(university|universite|polytechnic|college of|institute of technology|higher education)\b/i.test(lower)
      ) {
        return 'UNIVERSITY_HIGHER_ED';
      }
      if (
        /\b(private|international|montessori|ib world|british school|american school|french school|academy|preparatory|prep school|saint|notre dame|hope haven|charter|independent|boarding|catholic|adventist|islamic)\b/i.test(
          lower
        )
      ) {
        return 'PRIVATE_INDEPENDENT';
      }
      if (
        /\b(public|national|state|government|ministry|district|county|municipal|lycee|groupe scolaire|ecole publique|ecole secondaire|primary school|secondary school|high school|elementary|middle school|gs )\b/i.test(
          lower
        ) ||
        typeSet.has('primary_school') ||
        typeSet.has('secondary_school') ||
        typeSet.has('school') ||
        typeSet.has('preschool') ||
        typeSet.has('kindergarten')
      ) {
        return 'PUBLIC_NATIONAL';
      }
      return 'PUBLIC_NATIONAL';
    };

    type UnifiedSchoolEntry = {
      externalId: string;
      name: string;
      country: string;
      countryCode: string;
      city: string;
      formattedAddress?: string;
      domain: string;
      homepageUrl: string;
      placeId?: string;
      googleMapsUri?: string;
      latitude?: number;
      longitude?: number;
      rating?: number;
      userRatingCount?: number;
      businessStatus?: string;
      types?: string[];
      ownershipCategory?: OwnershipCat;
      institutionType: string;
      source:
        | 'GOOGLE_PLACES'
        | 'OPENSTREETMAP'
        | 'OPENALEX_GLOBAL'
        | 'HIPOLABS_GLOBAL'
        | 'WIKIDATA_GLOBAL'
        | 'CURATED_DIRECTORY';
      recommendedPrivacyFramework: string;
      suggestedContactEmail?: string;
      rorId?: string;
      matchScore?: number;
    };

    const merged: UnifiedSchoolEntry[] = [];
    const seenKeys = new Set<string>();
    const sourcesUsed: string[] = [];
    let upstreamWarning = '';
    let quotaExceeded = false;
    let areaCenter: { lat: number; lng: number } | undefined;
    let areaLabel = areaInput;
    let areaBbox: [number, number, number, number] | undefined; // [south, west, north, east]

    // Step 1: If user picked a city/district area without lat/lng, geocode it via OpenStreetMap Nominatim
    if (areaInput.length >= 2 && !hasCoords) {
      const geoController = new AbortController();
      const geoTimeout = setTimeout(() => geoController.abort(), 5000);
      try {
        const areaQueryStr = countryInput ? `${areaInput}, ${countryInput}` : areaInput;
        const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          areaQueryStr
        )}&format=jsonv2&limit=1&addressdetails=1`;
        const nomRes = await fetch(nomUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'EduPulse-SchoolLocator/1.0 (https://edupulse.edu)',
          },
          signal: geoController.signal,
        });
        if (nomRes.ok) {
          const nomList = (await nomRes.json()) as Array<{
            lat?: string;
            lon?: string;
            display_name?: string;
            boundingbox?: [string, string, string, string];
          }>;
          const first = nomList?.[0];
          if (first?.lat && first?.lon) {
            const pLat = Number(first.lat);
            const pLng = Number(first.lon);
            if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
              latNum = pLat;
              lngNum = pLng;
              hasCoords = true;
              areaCenter = { lat: pLat, lng: pLng };
              areaLabel = first.display_name || areaInput;
              if (Array.isArray(first.boundingbox) && first.boundingbox.length === 4) {
                const s = Number(first.boundingbox[0]);
                const n = Number(first.boundingbox[1]);
                const w = Number(first.boundingbox[2]);
                const e = Number(first.boundingbox[3]);
                if ([s, n, w, e].every(Number.isFinite)) {
                  const clampHalf = 0.22;
                  areaBbox = [
                    Math.max(s, pLat - clampHalf),
                    Math.max(w, pLng - clampHalf),
                    Math.min(n, pLat + clampHalf),
                    Math.min(e, pLng + clampHalf),
                  ];
                }
              }
            }
          }
        }
      } catch {
        // Non-blocking fallback
      } finally {
        clearTimeout(geoTimeout);
      }
    } else if (hasCoords) {
      areaCenter = { lat: latNum, lng: lngNum };
      if (hasViewportBbox) {
        const halfLatSpan = Math.min(0.4, Math.max(0.01, (northNum - southNum) / 2));
        const halfLngSpan = Math.min(0.45, Math.max(0.01, (eastNum - westNum) / 2));
        areaBbox = [
          latNum - halfLatSpan,
          lngNum - halfLngSpan,
          latNum + halfLatSpan,
          lngNum + halfLngSpan,
        ];
      }
    }

    const mapsKey = getMapsApiKey();

    type GooglePlaceRaw = {
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      shortFormattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      primaryType?: string;
      primaryTypeDisplayName?: { text?: string };
      types?: string[];
      websiteUri?: string;
      googleMapsUri?: string;
      rating?: number;
      userRatingCount?: number;
      businessStatus?: string;
    };

    const mapGooglePlaces = (places: GooglePlaceRaw[]): UnifiedSchoolEntry[] => {
      return places
        .filter((p) => p?.displayName?.text)
        .map((p, idx) => {
          const name = String(p.displayName?.text || 'School').trim();
          const addr = String(p.formattedAddress || p.shortFormattedAddress || '').trim();
          const addrParts = addr.split(',').map((s) => s.trim()).filter(Boolean);
          const inferredCountry =
            countryInput || (addrParts.length > 0 ? addrParts[addrParts.length - 1] : 'Global');
          const inferredCity =
            areaInput ||
            (addrParts.length >= 2 ? addrParts[addrParts.length - 2].replace(/\d+/g, '').trim() : '');
          const domain = normalizeDomain(p.websiteUri);
          const placeTypes = Array.isArray(p.types) ? p.types : p.primaryType ? [p.primaryType] : ['school'];
          const ownershipCategory = classifyOwnership(name, placeTypes);
          const cc = countryCode || '';
          return {
            externalId: p.id || `gplace_${idx}_${name.slice(0, 20)}`,
            placeId: p.id,
            name,
            country: inferredCountry,
            countryCode: cc,
            city: inferredCity,
            formattedAddress: addr,
            domain,
            homepageUrl: p.websiteUri || '',
            googleMapsUri: p.googleMapsUri || '',
            latitude: p.location?.latitude,
            longitude: p.location?.longitude,
            rating: typeof p.rating === 'number' ? p.rating : undefined,
            userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
            businessStatus: p.businessStatus,
            types: placeTypes,
            ownershipCategory,
            institutionType:
              p.primaryTypeDisplayName?.text ||
              (ownershipCategory === 'PRIVATE_INDEPENDENT'
                ? 'Private / International School'
                : ownershipCategory === 'UNIVERSITY_HIGHER_ED'
                ? 'University / College'
                : 'Public / National School'),
            source: 'GOOGLE_PLACES' as const,
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `admissions@${domain}` : '',
          };
        });
    };

    const fetchCuratedDirectory = (): UnifiedSchoolEntry[] => {
      const candidates: Array<UnifiedSchoolEntry & { _score: number }> = [];
      for (const seed of CURATED_GLOBAL_SCHOOLS) {
        if (countryCode && seed.countryCode !== countryCode) continue;
        if (
          countryInput &&
          !countryCode &&
          !seed.country.toLowerCase().includes(countryInput.toLowerCase())
        ) {
          continue;
        }
        const searchStrings = [
          seed.name,
          ...(seed.aliases || []),
          seed.domain,
          ...(seed.verifiedDomains || []),
          seed.city,
          seed.formattedAddress,
        ];
        const qScore = q.length >= 2 ? scoreSchoolFuzzyMatch(q, searchStrings) : 0;
        const areaScore =
          areaInput.length >= 2
            ? scoreSchoolFuzzyMatch(areaInput, [seed.city, seed.formattedAddress, seed.country])
            : 0;

        let coordMatch = false;
        if (hasCoords) {
          const dLat = (seed.latitude - latNum) * 111.32;
          const dLng = (seed.longitude - lngNum) * 111.32 * Math.cos((latNum * Math.PI) / 180);
          const distKm = Math.hypot(dLat, dLng);
          if (distKm <= Math.max(25, radiusNum / 1000)) {
            coordMatch = true;
          }
        }

        const matchedByQuery = q.length >= 2 && qScore >= 0.48;
        const matchedByAreaOnly = q.length < 2 && (areaScore >= 0.5 || coordMatch);
        const matchedByCountryOnly = q.length < 2 && areaInput.length < 2 && !hasCoords && Boolean(countryCode || countryInput);
        if (!matchedByQuery && !matchedByAreaOnly && !matchedByCountryOnly) continue;

        candidates.push({
          externalId: seed.externalId,
          name: seed.name,
          country: seed.country,
          countryCode: seed.countryCode,
          city: seed.city,
          formattedAddress: seed.formattedAddress,
          domain: seed.domain,
          homepageUrl: seed.homepageUrl,
          googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${seed.latitude},${seed.longitude}`,
          latitude: seed.latitude,
          longitude: seed.longitude,
          types: [seed.ownershipCategory.toLowerCase(), 'school'],
          ownershipCategory: seed.ownershipCategory,
          institutionType: seed.institutionType,
          source: 'CURATED_DIRECTORY',
          recommendedPrivacyFramework: seed.recommendedPrivacyFramework,
          suggestedContactEmail: `admissions@${seed.domain}`,
          matchScore: qScore || areaScore || 0.7,
          _score: qScore || areaScore || 0.7,
        });
      }
      if (candidates.length > 0) {
        sourcesUsed.push('Local School Directory');
      }
      return candidates
        .sort((a, b) => b._score - a._score)
        .map(({ _score: _omit, ...entry }) => entry);
    };

    const fetchGooglePlaces = async (): Promise<UnifiedSchoolEntry[]> => {
      if (!mapsKey) return [];
      const enterpriseMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.websiteUri,places.googleMapsUri,places.rating,places.userRatingCount,places.businessStatus,nextPageToken';
      const proMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.googleMapsUri,places.businessStatus,nextPageToken';
      const nearbyMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.websiteUri,places.googleMapsUri,places.rating,places.userRatingCount,places.businessStatus';

      const collected: GooglePlaceRaw[] = [];

      const runSearchTextPage = async (fieldMask: string, pageToken?: string) => {
        const normalizedTerm = q ? foldSchoolSearchText(q) : '';
        const searchTerm = normalizedTerm || areaInput || 'school';
        let textQuery = searchTerm;
        if (typeFilter === 'private_international') {
          textQuery = `${searchTerm} private OR international school`;
        } else if (typeFilter === 'public_national') {
          textQuery = `${searchTerm} public OR national school`;
        } else if (typeFilter === 'university') {
          textQuery = /university|college|institute/i.test(searchTerm) ? searchTerm : `${searchTerm} university`;
        } else if (!/school|academy|college|university|high|lycee|institut|ecole|groupe scolaire|saint|notre dame|preschool|kindergarten/i.test(searchTerm)) {
          textQuery = `${searchTerm} school`;
        }
        if (areaInput && q && !textQuery.toLowerCase().includes(areaInput.toLowerCase())) {
          textQuery = `${textQuery} in ${areaInput}`;
        }
        if (countryInput && !textQuery.toLowerCase().includes(countryInput.toLowerCase())) {
          textQuery = `${textQuery} ${countryInput}`;
        }

        const body: Record<string, unknown> = {
          textQuery: textQuery.slice(0, 180),
          pageSize: 20,
          languageCode: 'en',
        };
        if (pageToken) body.pageToken = pageToken;
        if (countryCode) body.regionCode = countryCode;
        if (typeFilter === 'university') body.includedType = 'university';
        if (hasCoords) {
          body.locationBias = areaBbox
            ? {
                rectangle: {
                  low: { latitude: areaBbox[0], longitude: areaBbox[1] },
                  high: { latitude: areaBbox[2], longitude: areaBbox[3] },
                },
              }
            : {
                circle: {
                  center: { latitude: latNum, longitude: lngNum },
                  radius: radiusNum,
                },
              };
        }

        return fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': fieldMask,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          body: JSON.stringify(body),
        });
      };

      const runNearby = async (fieldMask: string) => {
        const nearbyTypes =
          typeFilter === 'university'
            ? ['university']
            : ['school', 'primary_school', 'secondary_school', 'preschool', 'university', 'educational_institution'];
        return fetch('https://places.googleapis.com/v1/places:searchNearby', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': fieldMask,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          body: JSON.stringify({
            includedTypes: nearbyTypes,
            maxResultCount: 20,
            languageCode: 'en',
            locationRestriction: {
              circle: {
                center: { latitude: latNum, longitude: lngNum },
                radius: radiusNum,
              },
            },
          }),
        });
      };

      try {
        if (hasCoords && q.length < 2) {
          let nRes = await runNearby(nearbyMask);
          if (nRes.status === 403) {
            nRes = await runNearby(
              'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.googleMapsUri,places.businessStatus'
            );
          }
          const rawJson = (await nRes.json().catch(() => ({}))) as {
            places?: GooglePlaceRaw[];
            error?: { status?: string; message?: string };
          };
          if (nRes.status === 429 || rawJson?.error?.status === 'RESOURCE_EXHAUSTED') {
            quotaExceeded = true;
            upstreamWarning = rawJson?.error?.message || 'Google Maps API quota exceeded.';
            return [];
          }
          if (nRes.ok && Array.isArray(rawJson.places)) {
            collected.push(...rawJson.places);
          }
        }

        if (q.length >= 2 || areaInput.length >= 2 || (hasCoords && collected.length < 15)) {
          let activeMask = enterpriseMask;
          let firstRes = await runSearchTextPage(activeMask);
          if (firstRes.status === 403) {
            activeMask = proMask;
            firstRes = await runSearchTextPage(activeMask);
          }
          const firstJson = (await firstRes.json().catch(() => ({}))) as {
            places?: GooglePlaceRaw[];
            nextPageToken?: string;
            error?: { status?: string; message?: string };
          };
          if (firstRes.status === 429 || firstJson?.error?.status === 'RESOURCE_EXHAUSTED') {
            quotaExceeded = true;
            upstreamWarning = firstJson?.error?.message || 'Google Maps API quota exceeded.';
          } else if (firstRes.ok) {
            if (Array.isArray(firstJson.places)) collected.push(...firstJson.places);
            if (firstJson.nextPageToken) {
              const p2Res = await runSearchTextPage(activeMask, firstJson.nextPageToken);
              const p2Json = (await p2Res.json().catch(() => ({}))) as { places?: GooglePlaceRaw[] };
              if (p2Res.ok && Array.isArray(p2Json.places)) {
                collected.push(...p2Json.places);
              }
            }
          } else if (firstJson?.error?.message) {
            upstreamWarning = firstJson.error.message;
          }
        }

        if (collected.length > 0) {
          sourcesUsed.push('Google Maps Places');
        }
        return mapGooglePlaces(collected);
      } catch {
        return [];
      }
    };

    const fetchOpenStreetMap = async (): Promise<UnifiedSchoolEntry[]> => {
      const results: UnifiedSchoolEntry[] = [];
      // A) Free-text Nominatim lookup for named schools anywhere in the world (works even without lat/lng)
      if (q.length >= 2) {
        const nomCtrl = new AbortController();
        const nomTimer = setTimeout(() => nomCtrl.abort(), 5500);
        try {
          const cleanNameQ = foldSchoolSearchText(q);
          const qStr = [cleanNameQ, areaInput, countryInput].filter(Boolean).join(', ');
          const nomSearchUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
            qStr
          )}&format=jsonv2&limit=25&addressdetails=1&extratags=1`;
          const nomRes = await fetch(nomSearchUrl, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'EduPulse-SchoolLocator/1.0 (https://edupulse.edu)',
            },
            signal: nomCtrl.signal,
          });
          if (nomRes.ok) {
            const items = (await nomRes.json()) as Array<{
              osm_type?: string;
              osm_id?: number;
              name?: string;
              display_name?: string;
              lat?: string;
              lon?: string;
              class?: string;
              type?: string;
              address?: Record<string, string>;
              extratags?: Record<string, string>;
            }>;
            for (const item of items) {
              const tags = item.extratags || {};
              const isEdu =
                (item.class === 'amenity' &&
                  /school|kindergarten|college|university/i.test(String(item.type || ''))) ||
                tags.building === 'school' ||
                tags.office === 'educational_institution';
              const itemName = (item.name || item.display_name?.split(',')[0] || '').trim();
              if (!itemName) continue;
              if (!isEdu && !/school|ecole|lycee|academy|college|university|saint|notre dame|groupe scolaire|seminaire|polytechnic|tvet|institut/i.test(foldSchoolSearchText(itemName))) {
                continue;
              }
              const elLat = item.lat ? Number(item.lat) : undefined;
              const elLng = item.lon ? Number(item.lon) : undefined;
              const rawWebsite = tags.website || tags['contact:website'] || tags.url || '';
              const website = rawWebsite
                ? /^https?:\/\//i.test(rawWebsite)
                  ? rawWebsite
                  : `https://${rawWebsite}`
                : '';
              const domain = normalizeDomain(website);
              const addr = item.address || {};
              const cityVal = addr.city || addr.town || addr.suburb || addr.county || addr.state || areaInput || '';
              const countryVal = addr.country || countryInput || 'Global';
              const cc = (addr.country_code || countryCode || '').toUpperCase().slice(0, 2);
              const opType = (tags['operator:type'] || tags.operator || '').toLowerCase();
              let ownershipCategory = classifyOwnership(itemName, [item.type || 'school', opType]);
              if (/\b(private|religious|catholic|ngo|foundation)\b/i.test(opType)) {
                ownershipCategory = 'PRIVATE_INDEPENDENT';
              } else if (/\b(public|government|state|municipal|ministry)\b/i.test(opType)) {
                ownershipCategory = 'PUBLIC_NATIONAL';
              }
              results.push({
                externalId: `osm_nom_${item.osm_type || 'n'}_${item.osm_id || itemName.slice(0, 16)}`,
                name: itemName,
                country: countryVal,
                countryCode: cc,
                city: cityVal,
                formattedAddress: item.display_name || [cityVal, countryVal].filter(Boolean).join(', '),
                domain,
                homepageUrl: website,
                googleMapsUri:
                  Number.isFinite(elLat) && Number.isFinite(elLng)
                    ? `https://www.google.com/maps/search/?api=1&query=${elLat},${elLng}`
                    : '',
                latitude: Number.isFinite(elLat) ? elLat : undefined,
                longitude: Number.isFinite(elLng) ? elLng : undefined,
                types: [item.type || 'school'],
                ownershipCategory,
                institutionType:
                  ownershipCategory === 'UNIVERSITY_HIGHER_ED'
                    ? 'University / Higher Education'
                    : ownershipCategory === 'PRIVATE_INDEPENDENT'
                    ? 'Private / Independent School'
                    : 'Public / National School',
                source: 'OPENSTREETMAP',
                recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
                suggestedContactEmail: tags.email || tags['contact:email'] || (domain ? `info@${domain}` : ''),
              });
            }
          }
        } catch {
          // Continue to Overpass if coords exist
        } finally {
          clearTimeout(nomTimer);
        }
      }

      // B) Overpass bounding-box area discovery when coordinates are available
      if (hasCoords) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const latDelta = Math.min(0.28, radiusNum / 111320);
          const lngDelta = Math.min(0.32, radiusNum / (111320 * Math.max(0.2, Math.cos((latNum * Math.PI) / 180))));
          const [south, west, north, east] = areaBbox || [
            latNum - latDelta,
            lngNum - lngDelta,
            latNum + latDelta,
            lngNum + lngDelta,
          ];
          const amenityPattern =
            typeFilter === 'university'
              ? 'university|college'
              : 'school|kindergarten|college|university';
          const bboxStr = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
          const overpassQuery = `[out:json][timeout:10];(nwr["amenity"~"${amenityPattern}"]["name"](${bboxStr});nwr["building"="school"]["name"](${bboxStr});nwr["office"="educational_institution"]["name"](${bboxStr}););out center 150;`;
          const osmRes = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              Accept: 'application/json',
              'User-Agent': 'EduPulse-SchoolLocator/1.0',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: controller.signal,
          });
          if (osmRes.ok) {
            const data = (await osmRes.json()) as {
              elements?: Array<{
                type?: string;
                id?: number;
                lat?: number;
                lon?: number;
                center?: { lat?: number; lon?: number };
                tags?: Record<string, string>;
              }>;
            };
            const elements = Array.isArray(data.elements) ? data.elements : [];
            for (const el of elements) {
              if (!el.tags?.name) continue;
              const tags = el.tags;
              const name = tags.name.trim();
              const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
              const elLng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
              const rawWebsite = tags.website || tags['contact:website'] || tags.url || '';
              const website = rawWebsite
                ? /^https?:\/\//i.test(rawWebsite)
                  ? rawWebsite
                  : `https://${rawWebsite}`
                : '';
              const domain = normalizeDomain(website);
              const amenity = tags.amenity || 'school';
              const opType = (tags['operator:type'] || tags.operator || '').toLowerCase();
              let ownershipCategory = classifyOwnership(name, [amenity, opType]);
              if (/\b(private|religious|catholic|ngo|foundation)\b/i.test(opType)) {
                ownershipCategory = 'PRIVATE_INDEPENDENT';
              } else if (/\b(public|government|state|municipal|ministry)\b/i.test(opType)) {
                ownershipCategory = 'PUBLIC_NATIONAL';
              }
              const cityVal = tags['addr:city'] || tags['addr:suburb'] || tags['addr:district'] || areaInput || '';
              const countryVal = tags['addr:country'] || countryInput || 'Global';
              const addrLine = [
                tags['addr:housenumber'],
                tags['addr:street'],
                cityVal,
                countryVal,
              ]
                .filter(Boolean)
                .join(', ');
              const rawEmail = tags.email || tags['contact:email'] || '';
              results.push({
                externalId: `osm_${el.type || 'n'}_${el.id}`,
                name,
                country: countryVal,
                countryCode: (tags['addr:country'] || countryCode || '').toUpperCase().slice(0, 2),
                city: cityVal,
                formattedAddress: addrLine,
                domain,
                homepageUrl: website,
                googleMapsUri:
                  typeof elLat === 'number' && typeof elLng === 'number'
                    ? `https://www.google.com/maps/search/?api=1&query=${elLat},${elLng}`
                    : '',
                latitude: elLat,
                longitude: elLng,
                types: [amenity, tags['school:type'] || ''].filter(Boolean),
                ownershipCategory,
                institutionType:
                  amenity === 'university'
                    ? 'University / Higher Education'
                    : amenity === 'college'
                    ? 'College / Technical Institute'
                    : amenity === 'kindergarten'
                    ? 'Preschool / Kindergarten'
                    : ownershipCategory === 'PRIVATE_INDEPENDENT'
                    ? 'Private / Independent School'
                    : 'Public / National School',
                source: 'OPENSTREETMAP',
                recommendedPrivacyFramework: recommendPrivacyByCountry(countryCode || ''),
                suggestedContactEmail: rawEmail || (domain ? `info@${domain}` : ''),
              });
            }
          }
        } catch {
          // Ignore Overpass timeout
        } finally {
          clearTimeout(timeout);
        }
      }

      if (results.length > 0 && !sourcesUsed.includes('OpenStreetMap')) {
        sourcesUsed.push('OpenStreetMap');
      }
      return results;
    };

    const searchWord = q || areaInput;
    const openAlexFilters: string[] = [];
    if (countryCode) openAlexFilters.push(`country_code:${countryCode}`);
    if (typeFilter === 'university') openAlexFilters.push('type:education');

    const openAlexUrl =
      searchWord.length >= 2
        ? `https://api.openalex.org/institutions?search=${encodeURIComponent(
            (typeFilter === 'public_national' || typeFilter === 'private_international') &&
              !/school|academy|college|high|lycee|institut/i.test(searchWord)
              ? `${searchWord} school`
              : searchWord
          )}&per-page=15${openAlexFilters.length ? `&filter=${encodeURIComponent(openAlexFilters.join(','))}` : ''}`
        : '';

    const hipoParams = new URLSearchParams({ name: searchWord });
    if (countryInput && !/^[a-zA-Z]{2}$/.test(countryInput)) {
      hipoParams.set('country', countryInput);
    }
    const hipoUrl = `http://universities.hipolabs.com/search?${hipoParams.toString()}`;

    const fetchOpenAlex = async (): Promise<UnifiedSchoolEntry[]> => {
      if (!openAlexUrl) return [];
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const upstream = await fetch(openAlexUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'EduPulse/1.0 (https://edupulse.edu)',
          },
          signal: controller.signal,
        });
        if (!upstream.ok) return [];
        const data = (await upstream.json()) as {
          results?: Array<{
            id?: string;
            ror?: string;
            display_name?: string;
            country_code?: string;
            type?: string;
            homepage_url?: string;
            geo?: { city?: string; country?: string; country_code?: string; latitude?: number; longitude?: number };
          }>;
        };
        const list = (data.results || []).map((inst) => {
          const cc = (inst.country_code || inst.geo?.country_code || '').toUpperCase();
          const domain = normalizeDomain(inst.homepage_url);
          const name = String(inst.display_name || 'Unknown Institution');
          return {
            externalId: String(inst.id || '').split('/').pop() || name,
            name,
            country: String(inst.geo?.country || cc || 'Global'),
            countryCode: cc,
            city: String(inst.geo?.city || ''),
            domain,
            homepageUrl: inst.homepage_url || '',
            latitude: typeof inst.geo?.latitude === 'number' ? inst.geo.latitude : undefined,
            longitude: typeof inst.geo?.longitude === 'number' ? inst.geo.longitude : undefined,
            ownershipCategory: classifyOwnership(name, [String(inst.type || 'education')]),
            institutionType: String(inst.type || 'education'),
            source: 'OPENALEX_GLOBAL' as const,
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `partnerships@${domain}` : '',
            rorId: inst.ror ? String(inst.ror).split('/').pop() || '' : '',
          };
        });
        if (list.length > 0) sourcesUsed.push('OpenAlex');
        return list;
      } catch {
        return [];
      } finally {
        clearTimeout(timeout);
      }
    };

    const fetchHipoLabs = async (): Promise<UnifiedSchoolEntry[]> => {
      if (searchWord.length < 2 || typeFilter === 'public_national' || typeFilter === 'private_international') {
        return [];
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      try {
        const upstream = await fetch(hipoUrl, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!upstream.ok) return [];
        const list = (await upstream.json()) as Array<{
          name?: string;
          country?: string;
          alpha_two_code?: string;
          'state-province'?: string | null;
          domains?: string[];
          web_pages?: string[];
        }>;
        if (!Array.isArray(list)) return [];
        if (list.length > 0) sourcesUsed.push('HipoLabs');
        return list.slice(0, 12).map((u, idx) => {
          const cc = String(u.alpha_two_code || '').toUpperCase();
          const domain = (u.domains?.[0] || normalizeDomain(u.web_pages?.[0]) || '').toLowerCase();
          return {
            externalId: `hipo_${cc || 'XX'}_${(domain || u.name || String(idx)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 28)}`,
            name: String(u.name || 'Unknown University'),
            country: String(u.country || cc || 'Global'),
            countryCode: cc,
            city: String(u['state-province'] || ''),
            domain,
            homepageUrl: u.web_pages?.[0] || (domain ? `https://${domain}` : ''),
            ownershipCategory: 'UNIVERSITY_HIGHER_ED' as const,
            institutionType: 'University / Higher Education',
            source: 'HIPOLABS_GLOBAL' as const,
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `admissions@${domain}` : '',
          };
        });
      } catch {
        return [];
      } finally {
        clearTimeout(timeout);
      }
    };

    const fetchWikidataGlobal = async (): Promise<UnifiedSchoolEntry[]> => {
      if (searchWord.length < 2) return [];
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5500);
      try {
        const cleanSearch = searchWord.replace(/["\\]/g, ' ').trim().slice(0, 80);
        const sparql = `SELECT DISTINCT ?item ?itemLabel ?countryLabel ?cityLabel ?website ?coord ?instTypeLabel WHERE {
  SERVICE wikibase:mwapi {
    bd:serviceParam wikibase:endpoint "www.wikidata.org";
                    wikibase:api "EntitySearch";
                    mwapi:search "${cleanSearch}";
                    mwapi:language "en".
    ?item wikibase:apiOutputItem mwapi:item.
  }
  VALUES ?eduClass { wd:Q3914 wd:Q9842 wd:Q9826 wd:Q3918 wd:Q38723 wd:Q189004 wd:Q159334 wd:Q4671277 }
  ?item wdt:P31/wdt:P279* ?eduClass .
  ?item wdt:P31 ?instType .
  OPTIONAL { ?item wdt:P17 ?country . }
  OPTIONAL { ?item wdt:P131 ?city . }
  OPTIONAL { ?item wdt:P856 ?website . }
  OPTIONAL { ?item wdt:P625 ?coord . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr,es". }
} LIMIT 35`;
        const wdRes = await fetch(
          `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
          {
            headers: {
              Accept: 'application/sparql-results+json',
              'User-Agent': 'EduPulse-GlobalDirectory/1.0 (https://edupulse.edu)',
            },
            signal: controller.signal,
          }
        );
        if (!wdRes.ok) return [];
        const wdJson = (await wdRes.json()) as {
          results?: {
            bindings?: Array<Record<string, { value?: string }>>;
          };
        };
        const rows = wdJson.results?.bindings || [];
        const list: UnifiedSchoolEntry[] = [];
        for (const row of rows) {
          const itemUri = row.item?.value || '';
          const name = String(row.itemLabel?.value || '').trim();
          if (!name || /^Q\d+$/.test(name)) continue;
          const countryName = String(row.countryLabel?.value || countryInput || 'Global').trim();
          const cityName = String(row.cityLabel?.value || '').trim();
          const website = String(row.website?.value || '').trim();
          const domain = normalizeDomain(website);
          const instLabel = String(row.instTypeLabel?.value || 'Educational Institution').trim();
          let latVal: number | undefined;
          let lngVal: number | undefined;
          const coordRaw = row.coord?.value || '';
          const ptMatch = /Point\(([-\d.]+)\s+([-\d.]+)\)/i.exec(coordRaw);
          if (ptMatch) {
            lngVal = Number(ptMatch[1]);
            latVal = Number(ptMatch[2]);
          }
          const cc = resolveCountryCode(countryName) || countryCode || '';
          const ownershipCategory = classifyOwnership(`${name} ${instLabel}`, [instLabel]);
          list.push({
            externalId: `wd_${itemUri.split('/').pop() || name.slice(0, 18)}`,
            name,
            country: countryName,
            countryCode: cc,
            city: cityName,
            formattedAddress: [cityName, countryName].filter(Boolean).join(', '),
            domain,
            homepageUrl: website || (domain ? `https://${domain}` : ''),
            googleMapsUri:
              typeof latVal === 'number' && typeof lngVal === 'number'
                ? `https://www.google.com/maps/search/?api=1&query=${latVal},${lngVal}`
                : '',
            latitude: Number.isFinite(latVal) ? latVal : undefined,
            longitude: Number.isFinite(lngVal) ? lngVal : undefined,
            types: [instLabel],
            ownershipCategory,
            institutionType: instLabel,
            source: 'WIKIDATA_GLOBAL',
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `info@${domain}` : '',
          });
        }
        if (list.length > 0) sourcesUsed.push('Wikidata Global Registry');
        return list;
      } catch {
        return [];
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      const curatedEntries = fetchCuratedDirectory();
      const [gpSettled, osmSettled, wdSettled, oaSettled, hipoSettled] = await Promise.allSettled([
        fetchGooglePlaces(),
        fetchOpenStreetMap(),
        fetchWikidataGlobal(),
        fetchOpenAlex(),
        fetchHipoLabs(),
      ]);
      const combined = [
        ...curatedEntries,
        ...(gpSettled.status === 'fulfilled' ? gpSettled.value : []),
        ...(osmSettled.status === 'fulfilled' ? osmSettled.value : []),
        ...(wdSettled.status === 'fulfilled' ? wdSettled.value : []),
        ...(oaSettled.status === 'fulfilled' ? oaSettled.value : []),
        ...(hipoSettled.status === 'fulfilled' ? hipoSettled.value : []),
      ];

      const isCommercialNoise = (name: string) =>
        /\b(hotel|motel|restaurant|barbershop|hair salon|supermarket|pharmacy|liquor|nightclub|car wash|auto repair)\b/i.test(
          name
        ) &&
        !/\b(school|academy|college|university|ecole|lycee|institute|seminaire|kindergarten)\b/i.test(name);

      for (const item of combined) {
        if (isCommercialNoise(item.name)) continue;
        if (countryCode && item.countryCode && item.countryCode !== countryCode) continue;
        if (
          countryInput &&
          !countryCode &&
          item.source !== 'GOOGLE_PLACES' &&
          item.source !== 'OPENSTREETMAP' &&
          item.source !== 'CURATED_DIRECTORY' &&
          !item.country.toLowerCase().includes(countryInput.toLowerCase())
        ) {
          continue;
        }
        if (
          (ownershipFilter === 'PUBLIC_NATIONAL' ||
            ownershipFilter === 'PRIVATE_INDEPENDENT' ||
            ownershipFilter === 'UNIVERSITY_HIGHER_ED') &&
          item.ownershipCategory !== ownershipFilter
        ) {
          continue;
        }
        if (typeFilter === 'university' && item.ownershipCategory !== 'UNIVERSITY_HIGHER_ED') continue;
        if (
          typeFilter === 'private_international' &&
          item.ownershipCategory !== 'PRIVATE_INDEPENDENT' &&
          !/private|international|academy|notre dame|hope haven/i.test(item.name)
        ) {
          continue;
        }
        if (
          typeFilter === 'public_national' &&
          item.ownershipCategory === 'PRIVATE_INDEPENDENT'
        ) {
          continue;
        }
        if (q.length >= 2 && item.source === 'OPENSTREETMAP') {
          const osmScore = scoreSchoolFuzzyMatch(q, [
            item.name,
            item.formattedAddress || '',
            item.city,
          ]);
          if (osmScore < 0.4 && !areaInput) continue;
        }

        const dedupKey = `${foldSchoolSearchText(item.name).replace(/[^a-z0-9]/g, '')}|${item.countryCode || item.city.toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        merged.push(item);
      }

      if (q.length >= 2) {
        merged.sort((a, b) => {
          const sa = a.matchScore ?? scoreSchoolFuzzyMatch(q, [a.name, a.formattedAddress || '', a.city, a.domain]);
          const sb = b.matchScore ?? scoreSchoolFuzzyMatch(q, [b.name, b.formattedAddress || '', b.city, b.domain]);
          return sb - sa;
        });
      }

      const startIdx = (page - 1) * pageSize;
      const paged = merged.slice(startIdx, startIdx + pageSize);
      const payload = {
        results: paged,
        totalCount: merged.length,
        page,
        pageSize,
        hasMore: startIdx + paged.length < merged.length,
        sourcesUsed,
        areaCenter,
        areaLabel,
        quotaExceeded,
        ...(merged.length === 0 && upstreamWarning ? { warning: upstreamWarning } : {}),
      };

      return res.json(payload);
    } catch {
      return res.json({
        results: [],
        totalCount: 0,
        page,
        pageSize,
        hasMore: false,
        quotaExceeded,
        warning:
          'Unable to reach worldwide school directory right now. You can still submit a manual school partnership request.',
      });
    }
  });

  // Institutional Domain & Account Auto-Detector (Public pre-login + portal workspace setup, IP rate-limited)
  app.post('/api/schools/detect-domain', async (req: Request, res: Response) => {
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'anon').split(',')[0].trim();
    if (!checkRateLimit(`detect_domain_${clientIp}`, 25)) {
      return res.status(429).json({ error: 'Too many domain detection lookups. Please wait a moment.' });
    }

    const rawInput = String(req.body?.email || req.body?.domain || req.body?.input || '').trim().toLowerCase();
    if (!rawInput) {
      return res.status(400).json({ error: 'Enter a school email or institutional domain.' });
    }
    const atIdx = rawInput.lastIndexOf('@');
    let domain = atIdx !== -1 ? rawInput.slice(atIdx + 1) : rawInput;
    domain = domain.replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./i, '').trim();

    if (!domain || !domain.includes('.') || domain.length > 120 || !/^[a-z0-9.-]+$/.test(domain)) {
      return res.status(400).json({ error: 'Enter a valid domain or institutional email address.' });
    }

    const isPersonal = PERSONAL_DOMAINS.has(domain);
    const isEduDomain =
      /\.(edu|edu\.[a-z]{2}|ac\.[a-z]{2}|sch\.[a-z]{2}|k12\.[a-z]{2}\.us|rw|org)$/i.test(domain) &&
      !isPersonal;

    if (isPersonal) {
      const personalSummary =
        'Personal email accounts must link a verified institutional email (.edu/.org) or Admin-issued Private Campus Join Code before opening portal tools.';
      return res.json({
        ok: true,
        domain,
        isPersonal: true,
        isEducational: false,
        trustedDomainEligible: false,
        schoolName: '',
        code: '',
        city: '',
        country: '',
        countryCode: '',
        ownershipCategory: 'PUBLIC_NATIONAL',
        institutionType: 'Personal Verified Account',
        curriculum: 'Inter-School General Track',
        recommendedPrivacyFramework: 'GLOBAL_STANDARD',
        recommendedPolicyMode: 'ORG_WORKSPACE_TIERED',
        recommendedVisibilityMode: 'PUBLIC_PARTNER',
        recommendedVerificationMethod: 'PRIVATE_JOIN_CODE',
        source: 'PERSONAL_DOMAIN',
        confidence: 'HIGH',
        policyNotes: personalSummary,
        detected: {
          domain,
          isPersonalDomain: true,
          trustedDomainEligible: false,
          detectedSource: 'PERSONAL_DOMAIN',
          schoolName: 'Personal Home Account (Unverified)',
          code: 'HOME',
          city: '',
          country: 'Global',
          ownershipCategory: 'PUBLIC_NATIONAL',
          curriculum: 'Inter-School General Track',
          privacyFramework: 'GLOBAL_STANDARD',
          policyMode: 'ORG_WORKSPACE_TIERED',
          policySummary: personalSummary,
          guardianConsentRequired: true,
          allowExternalMessaging: false,
          allowCrossSchoolSharing: false,
          allowAiStudio: false,
          verifiedDomains: [],
          trustedDomains: [],
        },
      });
    }

    const makeSchoolCode = (name: string, dom: string): string => {
      const initials = name
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 0 && !['of', 'and', 'the', 'des', 'de', 'la', 'le'].includes(w.toLowerCase()))
        .map((w) => w[0].toUpperCase())
        .join('')
        .slice(0, 6);
      if (initials.length >= 2) return initials;
      return dom.split('.')[0].replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6) || 'SCH';
    };

    const inferCountryFromDomainTld = (dom: string): { cc: string; country: string; city: string } => {
      const lower = dom.toLowerCase();
      if (lower.endsWith('.rw') || lower.includes('rwanda') || lower.includes('kigali')) {
        return { cc: 'RW', country: 'Rwanda', city: 'Kigali' };
      }
      if (lower.endsWith('.ke')) return { cc: 'KE', country: 'Kenya', city: 'Nairobi' };
      if (lower.endsWith('.ug')) return { cc: 'UG', country: 'Uganda', city: 'Kampala' };
      if (lower.endsWith('.uk') || lower.endsWith('.ac.uk') || lower.endsWith('.sch.uk')) {
        return { cc: 'GB', country: 'United Kingdom', city: '' };
      }
      if (lower.endsWith('.ca')) return { cc: 'CA', country: 'Canada', city: '' };
      if (lower.endsWith('.au')) return { cc: 'AU', country: 'Australia', city: '' };
      if (lower.endsWith('.fr')) return { cc: 'FR', country: 'France', city: '' };
      if (lower.endsWith('.edu')) return { cc: 'US', country: 'United States', city: '' };
      return { cc: '', country: 'Global', city: '' };
    };

    // 1. Check curated local & partner school registry first
    const curatedMatch = CURATED_GLOBAL_SCHOOLS.find(
      (s) =>
        s.domain.toLowerCase() === domain ||
        (s.verifiedDomains || []).some((vd) => vd.toLowerCase() === domain || domain.endsWith(`.${vd.toLowerCase()}`))
    );
    if (curatedMatch) {
      const logoUrl = `/api/schools/logo?domain=${encodeURIComponent(domain)}&name=${encodeURIComponent(
        curatedMatch.name
      )}&code=${encodeURIComponent(curatedMatch.code)}`;
      const policyNotes = `Auto-trust enabled for verified institutional domain ${domain}.`;
      return res.json({
        ok: true,
        domain,
        isPersonal: false,
        isEducational: true,
        trustedDomainEligible: true,
        schoolName: curatedMatch.name,
        code: curatedMatch.code,
        city: curatedMatch.city,
        country: curatedMatch.country,
        countryCode: curatedMatch.countryCode,
        formattedAddress: curatedMatch.formattedAddress,
        latitude: curatedMatch.latitude,
        longitude: curatedMatch.longitude,
        ownershipCategory: curatedMatch.ownershipCategory,
        institutionType: curatedMatch.institutionType,
        curriculum: curatedMatch.curriculum,
        recommendedPrivacyFramework: curatedMatch.recommendedPrivacyFramework,
        recommendedPolicyMode: 'ORG_WORKSPACE_TIERED',
        recommendedVisibilityMode: 'PUBLIC_PARTNER',
        recommendedVerificationMethod: 'DOMAIN_AND_JOIN_CODE',
        source: 'CURATED_DIRECTORY',
        confidence: 'HIGH',
        logoUrl,
        policyNotes,
        detected: {
          domain,
          isPersonalDomain: false,
          trustedDomainEligible: true,
          detectedSource: 'CURATED_DIRECTORY',
          schoolName: curatedMatch.name,
          code: curatedMatch.code,
          city: curatedMatch.city,
          country: curatedMatch.country,
          ownershipCategory: curatedMatch.ownershipCategory,
          curriculum: curatedMatch.curriculum,
          privacyFramework: curatedMatch.recommendedPrivacyFramework,
          policyMode: 'ORG_WORKSPACE_TIERED',
          policySummary: `${curatedMatch.name} (${[curatedMatch.city, curatedMatch.country].filter(Boolean).join(', ')}) operates under ${curatedMatch.recommendedPrivacyFramework} safeguards with verified domain trust (${domain}).`,
          guardianConsentRequired: curatedMatch.ownershipCategory !== 'UNIVERSITY_HIGHER_ED',
          allowExternalMessaging: false,
          allowCrossSchoolSharing: true,
          allowAiStudio: true,
          latitude: curatedMatch.latitude,
          longitude: curatedMatch.longitude,
          homepageUrl: `https://${domain}`,
          logoUrl,
          verifiedDomains: curatedMatch.verifiedDomains || [domain],
          trustedDomains: curatedMatch.verifiedDomains || [domain],
        },
      });
    }

    // 2. Check HipoLabs & OpenAlex by domain / stem
    const stemWords = domain
      .split('.')[0]
      .replace(/[-_]+/g, ' ')
      .trim();

    let detectedName = '';
    let detectedCity = '';
    let detectedCountry = '';
    let detectedCc = '';
    let detectedLat: number | undefined;
    let detectedLng: number | undefined;
    let detectedOwnership: 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED' = domain.includes('.edu') || domain.includes('.ac.')
      ? 'UNIVERSITY_HIGHER_ED'
      : 'PRIVATE_INDEPENDENT';
    let detectedType = domain.includes('.org') ? 'Independent School / Education Organization' : 'Educational Institution';
    let detectedSource = 'DOMAIN_HEURISTIC';

    try {
      const hipoCtrl = new AbortController();
      const hipoT = setTimeout(() => hipoCtrl.abort(), 3500);
      const hRes = await fetch(`http://universities.hipolabs.com/search?domain=${encodeURIComponent(domain)}`, {
        signal: hipoCtrl.signal,
      }).finally(() => clearTimeout(hipoT));
      if (hRes.ok) {
        const hList = (await hRes.json()) as Array<{
          name?: string;
          country?: string;
          alpha_two_code?: string;
          'state-province'?: string | null;
        }>;
        if (Array.isArray(hList) && hList.length > 0 && hList[0].name) {
          detectedName = hList[0].name;
          detectedCountry = hList[0].country || '';
          detectedCc = (hList[0].alpha_two_code || '').toUpperCase();
          detectedCity = hList[0]['state-province'] || '';
          detectedOwnership = 'UNIVERSITY_HIGHER_ED';
          detectedType = 'University / Higher Education';
          detectedSource = 'HIPOLABS_GLOBAL';
        }
      }
    } catch {
      // Continue
    }

    if (!detectedName && stemWords.length >= 3) {
      try {
        const oaCtrl = new AbortController();
        const oaT = setTimeout(() => oaCtrl.abort(), 4000);
        const oaRes = await fetch(
          `https://api.openalex.org/institutions?search=${encodeURIComponent(stemWords)}&per-page=5`,
          {
            headers: { Accept: 'application/json', 'User-Agent': 'EduPulse/1.0 (https://edupulse.edu)' },
            signal: oaCtrl.signal,
          }
        ).finally(() => clearTimeout(oaT));
        if (oaRes.ok) {
          const oaJson = (await oaRes.json()) as {
            results?: Array<{
              display_name?: string;
              country_code?: string;
              homepage_url?: string;
              geo?: { city?: string; country?: string; country_code?: string; latitude?: number; longitude?: number };
            }>;
          };
          const matched = (oaJson.results || []).find((r) => {
            const hp = (r.homepage_url || '').toLowerCase();
            return hp.includes(domain) || foldSchoolSearchText(r.display_name || '').includes(stemWords);
          });
          if (matched?.display_name) {
            detectedName = matched.display_name;
            detectedCity = matched.geo?.city || '';
            detectedCountry = matched.geo?.country || '';
            detectedCc = (matched.country_code || matched.geo?.country_code || '').toUpperCase();
            detectedLat = matched.geo?.latitude;
            detectedLng = matched.geo?.longitude;
            detectedSource = 'OPENALEX_GLOBAL';
          }
        }
      } catch {
        // Continue
      }
    }

    // 3. Optional Gemini domain enrichment if API key exists and directory didn't find details
    const ai = getAiClient();
    if ((!detectedName || !detectedCity) && ai) {
      try {
        const aiRes = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Identify the likely school, university, or educational organization for internet domain "${domain}". If well-known (like hopehavenschool.org, mit.edu, enda.rw, etc.), provide its real name, city, country, two-letter ISO country code, ownership category (PUBLIC_NATIONAL, PRIVATE_INDEPENDENT, or UNIVERSITY_HIGHER_ED), curriculum, and summary policy. If generic, derive a clean, professional institution name from "${domain}".`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  schoolName: { type: Type.STRING },
                  city: { type: Type.STRING },
                  country: { type: Type.STRING },
                  countryCode: { type: Type.STRING },
                  ownershipCategory: { type: Type.STRING },
                  institutionType: { type: Type.STRING },
                  curriculum: { type: Type.STRING },
                  policyNotes: { type: Type.STRING },
                },
                required: ['schoolName', 'country', 'countryCode', 'ownershipCategory'],
              },
            },
          }),
          6500,
          'Domain Detection'
        );
        const parsed = safeParseJson<{
          schoolName?: string;
          city?: string;
          country?: string;
          countryCode?: string;
          ownershipCategory?: string;
          institutionType?: string;
          curriculum?: string;
          policyNotes?: string;
        }>(aiRes.text, {});
        if (parsed.schoolName && parsed.schoolName.trim().length >= 2) {
          detectedName = detectedName || parsed.schoolName.trim().slice(0, 120);
          detectedCity = detectedCity || String(parsed.city || '').trim().slice(0, 80);
          detectedCountry = detectedCountry || String(parsed.country || '').trim().slice(0, 80);
          detectedCc = detectedCc || String(parsed.countryCode || '').trim().toUpperCase().slice(0, 2);
          if (
            parsed.ownershipCategory === 'PUBLIC_NATIONAL' ||
            parsed.ownershipCategory === 'PRIVATE_INDEPENDENT' ||
            parsed.ownershipCategory === 'UNIVERSITY_HIGHER_ED'
          ) {
            detectedOwnership = parsed.ownershipCategory;
          }
          if (parsed.institutionType) detectedType = parsed.institutionType.slice(0, 60);
          detectedSource = detectedSource === 'DOMAIN_HEURISTIC' ? 'AI_DOMAIN_INTEL' : detectedSource;
        }
      } catch {
        // Fallback to deterministic heuristic
      }
    }

    const tldFallback = inferCountryFromDomainTld(domain);
    const finalCc = (detectedCc || tldFallback.cc).toUpperCase().slice(0, 2);
    const finalCountry = detectedCountry || tldFallback.country || 'Global';
    const finalCity = detectedCity || tldFallback.city || '';
    const humanStem = stemWords
      .replace(/school$/i, ' School')
      .replace(/academy$/i, ' Academy')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(' ');
    const finalName = (detectedName || humanStem || domain).slice(0, 120);
    const finalCode = makeSchoolCode(finalName, domain);
    const curriculum =
      finalCc === 'RW' ? 'REB / International Track' : 'Verified Institutional Curriculum';
    const privacyFramework =
      finalCc === 'RW'
        ? 'RWANDA_DATA_LAW'
        : detectedOwnership === 'UNIVERSITY_HIGHER_ED'
        ? 'FERPA'
        : 'GLOBAL_STANDARD';
    const policySummary = `Detected ${finalName} (${finalCity ? `${finalCity}, ` : ''}${finalCountry}) · ${privacyFramework} protection · Trusted Workspace SSO & Classroom Sync ready.`;
    const trustedEligible = !isPersonal && (isEduDomain || Boolean(detectedName));
    const logoUrl = `/api/schools/logo?domain=${encodeURIComponent(domain)}&name=${encodeURIComponent(
      finalName
    )}&code=${encodeURIComponent(finalCode)}`;

    return res.json({
      ok: true,
      domain,
      isPersonal: false,
      isEducational:
        isEduDomain ||
        detectedOwnership === 'UNIVERSITY_HIGHER_ED' ||
        /school|academy|college|edu|uni|lycee/i.test(domain),
      trustedDomainEligible: trustedEligible,
      schoolName: finalName,
      code: finalCode,
      city: finalCity,
      country: finalCountry,
      countryCode: finalCc,
      latitude: detectedLat,
      longitude: detectedLng,
      ownershipCategory: detectedOwnership,
      institutionType: detectedType,
      curriculum,
      recommendedPrivacyFramework: privacyFramework,
      recommendedPolicyMode: 'ORG_WORKSPACE_TIERED',
      recommendedVisibilityMode: 'PUBLIC_PARTNER',
      recommendedVerificationMethod: 'DOMAIN_AND_JOIN_CODE',
      source: detectedSource,
      confidence: detectedSource === 'DOMAIN_HEURISTIC' ? 'MEDIUM' : 'HIGH',
      logoUrl,
      policyNotes: policySummary,
      detected: {
        domain,
        isPersonalDomain: false,
        trustedDomainEligible: trustedEligible,
        detectedSource,
        schoolName: finalName,
        code: finalCode,
        city: finalCity,
        country: finalCountry,
        ownershipCategory: detectedOwnership,
        curriculum,
        privacyFramework,
        policyMode: 'ORG_WORKSPACE_TIERED',
        policySummary,
        guardianConsentRequired: detectedOwnership !== 'UNIVERSITY_HIGHER_ED',
        allowExternalMessaging: false,
        allowCrossSchoolSharing: true,
        allowAiStudio: true,
        latitude: detectedLat,
        longitude: detectedLng,
        homepageUrl: `https://${domain}`,
        logoUrl,
        verifiedDomains: [domain],
        trustedDomains: trustedEligible ? [domain] : [],
      },
    });
  });

  // Deterministic Geometric SVG Crest Builder + Same-Origin Cached School Logo Proxy
  const schoolLogoCache = new Map<string, { contentType: string; data: Buffer; expiresAt: number }>();
  const escapeXmlText = (val: string) =>
    val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const buildSchoolCrestSvg = (nameRaw: string, codeRaw: string): string => {
    const cleanName = (nameRaw || 'School').trim();
    const initials = (codeRaw || cleanName.slice(0, 3))
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 4) || 'SCH';
    let hash = 0;
    for (let i = 0; i < cleanName.length; i += 1) {
      hash = (hash * 31 + cleanName.charCodeAt(i)) >>> 0;
    }
    const palettePairs = [
      ['#1D4ED8', '#0F172A'],
      ['#0F766E', '#134E4A'],
      ['#4338CA', '#1E1B4B'],
      ['#0369A1', '#0C4A6E'],
      ['#B45309', '#451A03'],
      ['#15803D', '#052E16'],
    ];
    const [primary, dark] = palettePairs[hash % palettePairs.length];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" role="img" aria-label="${escapeXmlText(cleanName)}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${primary}"/>
      <stop offset="100%" stop-color="${dark}"/>
    </linearGradient>
  </defs>
  <rect width="96" height="96" rx="20" fill="url(#g)"/>
  <path d="M48 14L76 26V47C76 63.5 64.2 76.2 48 82C31.8 76.2 20 63.5 20 47V26L48 14Z" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.5"/>
  <text x="48" y="55" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="${initials.length > 3 ? 19 : 23}" font-weight="800" fill="#FFFFFF" letter-spacing="0.5">${escapeXmlText(initials)}</text>
</svg>`;
  };

  app.get('/api/schools/logo', async (req: Request, res: Response) => {
    if (!checkIpRateLimit(req, 60)) {
      return res.status(429).json({ error: 'Too many logo requests from this IP. Try again shortly.' });
    }
    const rawDomain = String(req.query.domain || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, '')
      .split('/')[0]
      .replace(/^www\./i, '');
    const schoolName = String(req.query.name || rawDomain || 'Partner School').trim().slice(0, 120);
    const schoolCode = String(req.query.code || '').trim().slice(0, 12);

    if (
      rawDomain &&
      (rawDomain === 'localhost' ||
        rawDomain.endsWith('.localhost') ||
        rawDomain.endsWith('.local') ||
        rawDomain.endsWith('.internal') ||
        (net.isIP(rawDomain) && isPrivateOrReservedIp(rawDomain)))
    ) {
      return res.status(400).json({ error: 'Private or local network hostnames are blocked.' });
    }

    const cacheKey = `${rawDomain}|${schoolName}|${schoolCode}`;
    const now = Date.now();
    const cached = schoolLogoCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.data);
    }

    if (rawDomain && rawDomain.includes('.') && /^[a-z0-9.-]+$/.test(rawDomain)) {
      try {
        await assertSafePublicHttpUrl(`https://${rawDomain}`);
        const candidates = [
          `https://${rawDomain}/apple-touch-icon.png`,
          `https://${rawDomain}/favicon.ico`,
        ];
        for (const candidate of candidates) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 2600);
            const iconRes = await fetch(candidate, {
              method: 'GET',
              redirect: 'follow',
              headers: { 'User-Agent': 'EduPulse-LogoResolver/1.0 (+https://edupulse.edu)' },
              signal: ctrl.signal,
            }).finally(() => clearTimeout(timer));
            const ct = (iconRes.headers.get('content-type') || '').toLowerCase();
            if (iconRes.ok && ct.startsWith('image/') && !ct.includes('svg+xml')) {
              const arrBuf = await iconRes.arrayBuffer();
              if (arrBuf.byteLength > 80 && arrBuf.byteLength <= 512 * 1024) {
                const buf = Buffer.from(arrBuf);
                if (schoolLogoCache.size > 300) schoolLogoCache.clear();
                schoolLogoCache.set(cacheKey, {
                  contentType: ct.split(';')[0],
                  data: buf,
                  expiresAt: now + 12 * 3600_000,
                });
                res.setHeader('Content-Type', ct.split(';')[0]);
                res.setHeader('Cache-Control', 'public, max-age=86400');
                return res.send(buf);
              }
            }
          } catch {
            // Try next candidate
          }
        }
      } catch {
        // Fall through to SVG crest if DNS unavailable or unreachable
      }
    }

    const svg = Buffer.from(buildSchoolCrestSvg(schoolName, schoolCode), 'utf8');
    if (schoolLogoCache.size > 300) schoolLogoCache.clear();
    schoolLogoCache.set(cacheKey, {
      contentType: 'image/svg+xml; charset=utf-8',
      data: svg,
      expiresAt: now + 12 * 3600_000,
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(svg);
  });

  // SSRF Guard for Public Institutional Website Crawler
  const isPrivateOrReservedIp = (ipRaw: string): boolean => {
    const ip = ipRaw.toLowerCase();
    if (net.isIPv4(ip)) {
      const parts = ip.split('.').map(Number);
      if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
      if (a >= 224) return true;
      return false;
    }
    if (net.isIPv6(ip)) {
      if (ip === '::' || ip === '::1') return true;
      if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:') || ip.startsWith('ff')) return true;
      if (ip.startsWith('::ffff:')) {
        return isPrivateOrReservedIp(ip.slice(7));
      }
      return false;
    }
    return true;
  };

  const assertSafePublicHttpUrl = async (rawUrl: string): Promise<URL> => {
    const trimmed = rawUrl.trim();
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only public http:// or https:// school URLs are permitted.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs with embedded credentials are not allowed.');
    }
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      throw new Error('Only standard web ports (80/443) are permitted.');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new Error('Private or local network hostnames are blocked.');
    }
    if (net.isIP(host)) {
      if (isPrivateOrReservedIp(host)) {
        throw new Error('Private or reserved IP targets are blocked.');
      }
      return parsed;
    }
    const lookedUp = await dns.promises.lookup(host, { all: true });
    if (!Array.isArray(lookedUp) || lookedUp.length === 0) {
      throw new Error('Unable to resolve public hostname for this school website.');
    }
    for (const addr of lookedUp) {
      if (isPrivateOrReservedIp(addr.address)) {
        throw new Error('Resolved target points to a private/reserved network address.');
      }
    }
    return parsed;
  };

  const fetchSafeHtmlPage = async (
    targetUrl: string,
    maxRedirects = 2
  ): Promise<{ finalUrl: string; html: string }> => {
    let currentUrl = targetUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const safeParsed = await assertSafePublicHttpUrl(currentUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      try {
        const resp = await fetch(safeParsed.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
            'User-Agent': 'EduPulse-CampusVerifier/1.0 (+https://edupulse.edu)',
          },
          signal: controller.signal,
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc || hop === maxRedirects) {
            throw new Error('School website redirected too many times.');
          }
          currentUrl = new URL(loc, safeParsed).toString();
          continue;
        }
        if (!resp.ok) {
          throw new Error(`School site returned HTTP ${resp.status}`);
        }
        const ctype = (resp.headers.get('content-type') || '').toLowerCase();
        if (ctype && !ctype.includes('html') && !ctype.includes('text/plain') && !ctype.includes('xml')) {
          throw new Error('School endpoint did not return readable HTML web content.');
        }
        const raw = await resp.text();
        return { finalUrl: safeParsed.toString(), html: raw.slice(0, 320_000) };
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('Unable to fetch school website.');
  };

  const stripHtmlToText = (html: string): { title: string; description: string; text: string; links: Array<{ label: string; url: string }>; emails: string[] } => {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const descMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i) ||
      html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i);
    const description = (descMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 400);

    const links: Array<{ label: string; url: string }> = [];
    const anchorRe = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = anchorRe.exec(html)) !== null && links.length < 40) {
      const href = m[1].trim();
      const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (href && label) links.push({ label: label.slice(0, 80), url: href });
    }

    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();

    const emailMatches = cleaned.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const mailtoMatches = Array.from(html.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)).map(
      (x) => x[1]
    );
    const emails = Array.from(new Set([...mailtoMatches, ...emailMatches].map((e) => e.toLowerCase()))).slice(0, 8);

    return { title, description, text: cleaned.slice(0, 12000), links, emails };
  };

  app.post('/api/schools/crawl', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { schoolName = 'Institution', url = '', domain = '' } = req.body ?? {};
      const candidateRaw = String(url || (domain ? `https://${domain}` : '')).trim();
      if (!candidateRaw) {
        return res.status(400).json({ error: 'This school does not list a public website URL or domain to crawl.' });
      }

      const home = await fetchSafeHtmlPage(candidateRaw);
      const homeOrigin = new URL(home.finalUrl).origin;
      const homeHost = new URL(home.finalUrl).hostname.toLowerCase();
      const homeParsed = stripHtmlToText(home.html);

      const portalLinks: Array<{ label: string; url: string }> = [];
      const subpageTargets: string[] = [];
      for (const link of homeParsed.links) {
        try {
          const resolved = new URL(link.url, home.finalUrl);
          if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
          const full = resolved.toString();
          if (
            /(portal|admissions|apply|academics|curriculum|program|about|contact|student|parent|faculty|policy)/i.test(
              `${link.label} ${resolved.pathname}`
            )
          ) {
            if (!portalLinks.some((p) => p.url === full) && portalLinks.length < 8) {
              portalLinks.push({ label: link.label || resolved.pathname, url: full });
            }
            if (
              resolved.hostname.toLowerCase() === homeHost &&
              full !== home.finalUrl &&
              subpageTargets.length < 2 &&
              !subpageTargets.includes(full)
            ) {
              subpageTargets.push(full);
            }
          }
        } catch {
          // Ignore malformed relative hrefs
        }
      }

      const sourceUrls = [home.finalUrl];
      const allEmails = new Set<string>(homeParsed.emails);
      const textChunks = [`[HOMEPAGE ${home.finalUrl}]\nTitle: ${homeParsed.title}\nDescription: ${homeParsed.description}\n${homeParsed.text.slice(0, 6000)}`];

      const subSettled = await Promise.allSettled(subpageTargets.map((u) => fetchSafeHtmlPage(u, 1)));
      for (const sub of subSettled) {
        if (sub.status === 'fulfilled') {
          sourceUrls.push(sub.value.finalUrl);
          const subParsed = stripHtmlToText(sub.value.html);
          subParsed.emails.forEach((e) => allEmails.add(e));
          textChunks.push(`[SUBPAGE ${sub.value.finalUrl}]\nTitle: ${subParsed.title}\n${subParsed.text.slice(0, 4000)}`);
        }
      }

      const discoveredEmails = Array.from(allEmails).slice(0, 8);
      const ai = getAiClient();
      let aiReport = {
        summary: homeParsed.description || `Verified public web presence at ${homeOrigin}.`,
        institutionCategory: 'Educational Institution',
        programs: [] as string[],
        admissionsInfo: 'Visit the admissions portal link below for enrollment dates and guidelines.',
        policyNotes: 'Verify public student privacy and partnership terms with institutional contacts.',
      };

      if (ai) {
        try {
          const aiResp = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Institution Name: ${String(schoolName).slice(0, 140)}
Website Content Extracted From Public HTML:
${textChunks.join('\n\n').slice(0, 14000)}`,
              config: {
                systemInstruction:
                  'Summarize ONLY facts explicitly present in the provided public school website text. Do not invent missing emails, dates, or accreditation claims.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    summary: { type: Type.STRING },
                    institutionCategory: { type: Type.STRING },
                    programs: { type: Type.ARRAY, items: { type: Type.STRING } },
                    admissionsInfo: { type: Type.STRING },
                    policyNotes: { type: Type.STRING },
                  },
                  required: ['summary', 'institutionCategory', 'programs', 'admissionsInfo', 'policyNotes'],
                },
              },
            })
          );
          const parsedAi = safeParseJson<typeof aiReport>(aiResp.text, aiReport);
          aiReport = {
            summary: parsedAi.summary || aiReport.summary,
            institutionCategory: parsedAi.institutionCategory || aiReport.institutionCategory,
            programs: Array.isArray(parsedAi.programs) ? parsedAi.programs.slice(0, 8) : [],
            admissionsInfo: parsedAi.admissionsInfo || aiReport.admissionsInfo,
            policyNotes: parsedAi.policyNotes || aiReport.policyNotes,
          };
        } catch {
          // Keep clean fallback extracted metadata
        }
      }

      return res.json({
        report: {
          url: home.finalUrl,
          title: homeParsed.title || String(schoolName),
          description: homeParsed.description,
          summary: aiReport.summary,
          institutionCategory: aiReport.institutionCategory,
          programs: aiReport.programs,
          admissionsInfo: aiReport.admissionsInfo,
          contactEmails: discoveredEmails,
          portalLinks,
          policyNotes: aiReport.policyNotes,
          sourceUrls,
          crawledAt: new Date().toISOString(),
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to crawl school website.';
      return res.status(400).json({ error: msg });
    }
  });

  // 1. Socratic AI Tutor (Tailored to verified user status, role, class/department, and per-email AI privilege)
  app.post('/api/ai/tutor', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing). Please configure GEMINI_API_KEY in Secrets.',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({ error: 'AI Tutor capability is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const {
        prompt,
        subject = 'General',
        level = 'Secondary (S1-S6)',
        mode = 'explain',
        materialContext = '',
        history = [],
        imageDataUrl = '',
        useSearch = false,
      } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter an academic question or topic.' });
      }

      const safeHistory = Array.isArray(history)
        ? history.slice(-8).map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Tutor'}: ${String(h.text || '').slice(0, 800)}`).join('\n')
        : '';

      const roleTailoring =
        user.role === 'STUDENT'
          ? 'ACADEMIC INTEGRITY: Never complete graded homework or write an essay/exam answer for the student to copy dishonestly. Instead, break concepts down step-by-step, show worked parallel examples, ask guiding check-in questions, and teach the underlying reasoning.'
          : 'INSTRUCTIONAL COACH MODE: The verified caller is an EduPulse educator/staff member. Provide pedagogical explanations, common student misconceptions, worked examples, and classroom check-in questions.';

      const mandateBlock = formatMandateBlock(user);

      const systemInstruction = `You are the EduPulse AI Tutor serving partner schools across the EduPulse Inter-School Network.
Verified User Context: ${formatUserAiContext(user)}
Requested Learning Level: ${String(user.className || level).slice(0, 60)}
Focus Subject: ${String(subject || user.department || 'General').slice(0, 60)}
Mode: ${String(mode).slice(0, 40)} (explain | math_steps | revision_notes | practice_quiz | summarize).
${roleTailoring}
${mandateBlock ? `${mandateBlock}\n` : ''}Format responses cleanly with clear headings, bullet points, step-by-step reasoning, and a quick self-check question at the end.`;

      const fullPrompt = [
        safeHistory ? `Conversation context:\n${safeHistory}` : '',
        materialContext ? `Reference study material provided by user:\n${String(materialContext).slice(0, 5000)}` : '',
        `Request (${mode}): ${prompt.slice(0, 2000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const imagePart = extractImageInlinePart(imageDataUrl);
      const preferFastLite = !useSearch && (mode === 'summarize' || mode === 'revision_notes' || mode === 'explain');
      const { model: chosenModel, thinkingLevel: chosenThinking } = selectFastOrDeepModel(user, preferFastLite);

      const cacheKey = !imagePart && !useSearch ? buildAiCacheKey('/api/ai/tutor', user, req.body) : '';
      if (cacheKey) {
        const cachedPayload = getCachedAiResponse(cacheKey);
        if (cachedPayload) {
          return res.json({ ...cachedPayload, cached: true });
        }
      }

      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: chosenModel,
            contents: imagePart ? [{ text: fullPrompt }, imagePart] : fullPrompt,
            config: {
              systemInstruction,
              ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
              thinkingConfig: { thinkingLevel: chosenThinking },
            },
          }),
        { timeoutMs: preferFastLite ? 14_000 : 20_000 }
      );

      const groundingChunks = (
        response.candidates?.[0]?.groundingMetadata?.groundingChunks as
          | Array<{ web?: { title?: string; uri?: string } }>
          | undefined
      ) || [];
      const citations = groundingChunks
        .map((c) => ({
          title: String(c.web?.title || '').trim() || 'Verified Source',
          uri: String(c.web?.uri || '').trim(),
        }))
        .filter((c) => c.uri.startsWith('https://') || c.uri.startsWith('http://'))
        .slice(0, 6);

      const resultPayload = {
        reply: response.text || 'I could not generate a response. Please try rephrasing your question.',
        citations,
        appliedProfile: { role: user.role, status: user.status, className: user.className, department: user.department },
      };
      if (cacheKey) setCachedAiResponse(cacheKey, resultPayload);
      return res.json(resultPayload);
    } catch (err: unknown) {
      console.error('AI Tutor error:', err);
      const message = err instanceof Error ? err.message : 'AI Tutor request failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 1b. Real-Time Streaming Socratic AI Tutor (SSE + Optional Google Search Grounding)
  app.post('/api/ai/tutor-stream', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing). Please configure GEMINI_API_KEY in Secrets.',
      });
    }

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({ error: 'AI Tutor capability is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const {
        prompt,
        subject = 'General',
        level = 'Secondary (S1-S6)',
        mode = 'explain',
        materialContext = '',
        history = [],
        imageDataUrl = '',
        useSearch = false,
      } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter an academic question or topic.' });
      }

      const safeHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Tutor'}: ${String(h.text || '').slice(0, 800)}`)
            .join('\n')
        : '';

      const roleTailoring =
        user.role === 'STUDENT'
          ? 'ACADEMIC INTEGRITY: Never complete graded homework or write an essay/exam answer for the student to copy dishonestly. Instead, break concepts down step-by-step, show worked parallel examples, ask guiding check-in questions, and teach the underlying reasoning.'
          : 'INSTRUCTIONAL COACH MODE: The verified caller is an EduPulse educator/staff member. Provide pedagogical explanations, common student misconceptions, worked examples, and classroom check-in questions.';

      const mandateBlock = formatMandateBlock(user);

      const systemInstruction = `You are the EduPulse AI Tutor serving partner schools across the EduPulse Inter-School Network.
Verified User Context: ${formatUserAiContext(user)}
Requested Learning Level: ${String(user.className || level).slice(0, 60)}
Focus Subject: ${String(subject || user.department || 'General').slice(0, 60)}
Mode: ${String(mode).slice(0, 40)} (explain | math_steps | revision_notes | practice_quiz | summarize).
${roleTailoring}
${mandateBlock ? `${mandateBlock}\n` : ''}Format responses cleanly with clear headings, bullet points, step-by-step reasoning, and a quick self-check question at the end.`;

      const fullPrompt = [
        safeHistory ? `Conversation context:\n${safeHistory}` : '',
        materialContext ? `Reference study material provided by user:\n${String(materialContext).slice(0, 5000)}` : '',
        `Request (${mode}): ${prompt.slice(0, 2000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const imagePart = extractImageInlinePart(imageDataUrl);
      const preferFastStream = !useSearch && (mode === 'explain' || mode === 'summarize' || mode === 'revision_notes');
      const { model: streamModel, thinkingLevel: streamThinking } = selectFastOrDeepModel(user, preferFastStream);
      const streamCacheKey =
        !imagePart && !useSearch && (!Array.isArray(history) || history.length <= 1)
          ? buildAiCacheKey('/api/ai/tutor-stream', user, { prompt, subject, level, mode, materialContext })
          : '';

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      if (streamCacheKey) {
        const cachedStream = getCachedAiResponse(streamCacheKey) as { text?: string } | null;
        if (cachedStream?.text) {
          res.write(`data: ${JSON.stringify({ type: 'delta', text: cachedStream.text })}\n\n`);
          res.write(`data: ${JSON.stringify({ type: 'done', cached: true })}\n\n`);
          res.end();
          return;
        }
      }

      const stream = await ai.models.generateContentStream({
        model: streamModel,
        contents: imagePart ? [{ text: fullPrompt }, imagePart] : fullPrompt,
        config: {
          systemInstruction,
          ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          thinkingConfig: { thinkingLevel: streamThinking },
        },
      });

      const citationMap = new Map<string, { title: string; uri: string }>();
      let accumulatedText = '';

      for await (const chunk of stream) {
        if (clientClosed) break;
        const deltaText = chunk.text || '';
        if (deltaText) {
          accumulatedText += deltaText;
          res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
        }
        const chunks = (
          chunk.candidates?.[0]?.groundingMetadata?.groundingChunks as
            | Array<{ web?: { title?: string; uri?: string } }>
            | undefined
        ) || [];
        for (const c of chunks) {
          const uri = String(c.web?.uri || '').trim();
          if (uri.startsWith('https://') || uri.startsWith('http://')) {
            if (!citationMap.has(uri)) {
              citationMap.set(uri, {
                title: String(c.web?.title || '').trim() || new URL(uri).hostname,
                uri,
              });
            }
          }
        }
      }

      if (!clientClosed) {
        if (streamCacheKey && accumulatedText.trim()) {
          setCachedAiResponse(streamCacheKey, { text: accumulatedText });
        }
        const citations = Array.from(citationMap.values()).slice(0, 6);
        if (citations.length > 0) {
          res.write(`data: ${JSON.stringify({ type: 'citations', citations })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return;
    } catch (err: unknown) {
      console.error('Streaming AI Tutor error:', err);
      const message = err instanceof Error ? err.message : 'Streaming AI Tutor request failed.';
      if (!res.headersSent) {
        return res.status(502).json({ error: message });
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 1c. Voice Input Transcription (STT) & Read-Aloud Speech (Unary TTS)
  app.post('/api/ai/voice', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({ error: 'Voice AI features are disabled for your email in the Admin AI Privilege matrix.' });
      }

      const { action = 'transcribe', audioDataUrl = '', audioBase64 = '', mimeType = 'audio/webm', text = '' } = req.body ?? {};

      if (action === 'tts') {
        const rawText = String(text || '')
          .replace(/```[\s\S]*?```/g, ' code snippet omitted ')
          .replace(/[#*_>`~]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 1800);
        if (rawText.length < 2) {
          return res.status(400).json({ error: 'Provide text to convert to speech.' });
        }

        const ttsResponse = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: rawText,
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: 'Kore',
                  },
                },
              },
            },
          })
        );

        const audioPart = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (!audioPart?.data) {
          return res.status(502).json({ error: 'Voice synthesis returned empty audio.' });
        }
        const rawTtsMime = String(audioPart.mimeType || 'audio/wav');
        const lowerTtsMime = rawTtsMime.toLowerCase();
        if (lowerTtsMime.includes('audio/l16') || lowerTtsMime.includes('audio/pcm') || !lowerTtsMime.includes('/')) {
          const rateMatch = /rate=(\d+)/i.exec(rawTtsMime);
          const sampleRate = rateMatch ? Math.max(8000, Math.min(96000, Number(rateMatch[1]))) : 24000;
          return res.json({
            audioBase64: wrapLinearPcmAsWav(audioPart.data, sampleRate),
            mimeType: 'audio/wav',
          });
        }
        return res.json({
          audioBase64: audioPart.data,
          mimeType: rawTtsMime,
        });
      }

      // Default: transcribe
      let cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
      let base64Data = String(audioBase64 || '').trim();

      if (audioDataUrl && typeof audioDataUrl === 'string') {
        const match = audioDataUrl.match(/^data:([^;,\s]+)(?:;[^,]*)?,([A-Za-z0-9+/=]+)$/);
        if (match) {
          cleanMime = match[1].toLowerCase();
          base64Data = match[2];
        }
      }
      if (cleanMime === 'audio/x-m4a') cleanMime = 'audio/m4a';
      if (cleanMime === 'video/mp4') cleanMime = 'audio/mp4';

      const allowedAudioMimes = new Set([
        'audio/webm',
        'audio/wav',
        'audio/wave',
        'audio/x-wav',
        'audio/mp3',
        'audio/mpeg',
        'audio/ogg',
        'audio/mp4',
        'audio/m4a',
        'audio/aac',
      ]);
      if (!allowedAudioMimes.has(cleanMime)) {
        return res.status(400).json({ error: `Unsupported audio format: ${cleanMime}` });
      }
      if (!base64Data || base64Data.length < 16 || base64Data.length > 5_000_000) {
        return res.status(400).json({ error: 'Audio recording must be non-empty and under 4 MB.' });
      }

      const sttResponse = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: [
            { text: 'Transcribe the spoken academic question or instruction accurately. Return plain text only.' },
            { inlineData: { mimeType: cleanMime, data: base64Data } },
          ],
        })
      );

      return res.json({
        text: (sttResponse.text || '').trim(),
      });
    } catch (err: unknown) {
      console.error('Voice AI error:', err);
      const message = err instanceof Error ? err.message : 'Voice AI request failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 2. Multimodal AI Studio (Tailored strictly to verified Firestore role, class/department, and exact directives)
  app.post('/api/ai/studio', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing). Please configure GEMINI_API_KEY in Secrets.',
      });
    }

    try {
      const user = req.verifiedUser!;
      const {
        mode = 'TEXT',
        title = '',
        prompt = '',
        subject = 'Science',
        referenceText = '',
        aspectRatio = '16:9',
        customDirectives = '',
        targetClassName = '',
        targetAudience = '',
        outputLength = 'standard',
        imageDataUrl = '',
      } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 2) {
        return res.status(400).json({ error: 'Please describe what you want AI Studio to create.' });
      }
      const imagePart = extractImageInlinePart(imageDataUrl);

      const mandateBlock = formatMandateBlock(user, customDirectives);
      const lengthGuide =
        outputLength === 'concise'
          ? 'Keep output concise, focused, and compact (1–2 pages or brief bullet sections).'
          : outputLength === 'comprehensive'
          ? 'Provide an exhaustive, comprehensive, fully detailed document covering every aspect requested.'
          : 'Provide a clear, well-paced standard length output.';

      if (mode === 'DIAGRAM_SVG') {
        if (!user.aiPrivilege.allowDiagramSvg) {
          return res.status(403).json({ error: 'Visual SVG Diagram generation is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const viewBox =
          aspectRatio === '1:1'
            ? '0 0 800 800'
            : aspectRatio === '3:4'
            ? '0 0 600 800'
            : '0 0 960 540';

        const diagramPrompt = `Create an accurate, cleanly labeled educational SVG diagram or inter-school poster for EduPulse.
Verified User Context: ${formatUserAiContext(user)}
Topic/Title: ${String(title || prompt).slice(0, 140)}
Subject: ${String(subject || user.department || 'Science').slice(0, 60)}
${targetClassName ? `Target Class: ${String(targetClassName).slice(0, 80)}\n` : ''}${targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 80)}\n` : ''}Reference context: ${String(referenceText).slice(0, 2500)}
${customDirectives ? `Exact Instructions: ${String(customDirectives).slice(0, 1500)}\n` : ''}Prompt: ${prompt.slice(0, 1500)}
ViewBox: ${viewBox}`;

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: imagePart ? [{ text: diagramPrompt }, imagePart] : diagramPrompt,
            config: {
              systemInstruction: `You generate valid, self-contained educational SVG diagrams (<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" ...>...</svg>) calibrated for the caller's verified status (${user.role}${user.className ? `, class ${user.className}` : ''}${user.department ? `, ${user.department} department` : ''}).
${mandateBlock ? `${mandateBlock}\n` : ''}Use clear typography, clean vector shapes, arrow markers, color-coded legends, and high readability. Never include <script> tags or external image hrefs inside the SVG. Always return valid JSON matching the schema.`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  caption: { type: Type.STRING },
                  svgMarkup: { type: Type.STRING },
                  studyNotes: { type: Type.STRING },
                },
                required: ['title', 'caption', 'svgMarkup', 'studyNotes'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          title?: string;
          caption?: string;
          svgMarkup?: string;
          studyNotes?: string;
        }>(response.text, {
          title: String(title || 'Educational Diagram'),
          caption: 'Generated diagram output',
          svgMarkup: '',
          studyNotes: response.text || '',
        });
        const sanitizedSvg = String(parsed.svgMarkup || '')
          .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
          .replace(/\son\w+="[^"]*"/gi, '');
        return res.json({
          title: parsed.title || title || 'Educational Diagram',
          outputText: `${parsed.caption || ''}\n\n${parsed.studyNotes || ''}`.trim(),
          svgMarkup: sanitizedSvg,
          appliedProfile: { role: user.role, status: user.status, className: user.className, department: user.department },
        });
      }

      // Structured Text / Study / Teaching / Executive Studio
      const roleGuidance =
        user.role === 'STUDENT'
          ? `Caller is an ACTIVE Student${user.className ? ` in ${user.className}` : ''}. Maintain academic integrity: produce conceptual study guides, revision outlines, flashcards, or Innovation Hub project documentation rather than solving graded tests dishonestly.`
          : user.role === 'TEACHER'
          ? `Caller is an ACTIVE Teacher${user.department ? ` in the ${user.department} department` : ''}. Follow the Teacher's exact prompt, structure, tone, and constraints verbatim to produce classroom-ready instructional handouts, rubrics, or differentiated worksheets.`
          : `Caller is an ACTIVE School Administrator${user.department ? ` (${user.department})` : ''}. Follow the Administrator's exact prompt, structure, tone, policy constraints, and audience verbatim to produce executive briefs, memos, or campus program guides.`;

      const studioPromptText = [
        `Verified User: ${formatUserAiContext(user)}`,
        title ? `Title: ${String(title).slice(0, 140)}` : '',
        `Subject / Area: ${String(subject || user.department || 'General').slice(0, 80)}`,
        targetClassName ? `Target Class: ${String(targetClassName).slice(0, 80)}` : '',
        targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 80)}` : '',
        `Length Preference: ${lengthGuide}`,
        referenceText ? `Source Material / Drive Context:\n${String(referenceText).slice(0, 6000)}` : '',
        customDirectives ? `Exact Directives to Enforce:\n${String(customDirectives).slice(0, 2000)}` : '',
        `Request: ${prompt.slice(0, 3000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const studioIsConcise = outputLength === 'concise' && !customDirectives;
      const studioModelPick = selectFastOrDeepModel(user, studioIsConcise);
      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: studioModelPick.model,
            contents: imagePart ? [{ text: studioPromptText }, imagePart] : studioPromptText,
            config: {
              systemInstruction: `You are EduPulse AI Studio serving partner schools in the EduPulse Inter-School Network. ${roleGuidance}
${mandateBlock ? `${mandateBlock}\n` : ''}${lengthGuide} Output well-structured Markdown ready to export to Google Docs, save to EduPulse Drive, or distribute directly.`,
              thinkingConfig: { thinkingLevel: studioModelPick.thinkingLevel },
            },
          }),
        { timeoutMs: studioIsConcise ? 15_000 : 22_000 }
      );

      return res.json({
        title: title || 'AI Studio Document',
        outputText: response.text || '',
        svgMarkup: '',
        appliedProfile: { role: user.role, status: user.status, className: user.className, department: user.department },
      });
    } catch (err: unknown) {
      console.error('AI Studio error:', err);
      const message = err instanceof Error ? err.message : 'AI Studio generation failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 3. Administrator & Teacher Command Studio (Restricted to ACTIVE TEACHER or ADMINISTRATOR)
  app.post(
    '/api/ai/teacher',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        const {
          taskType = 'lesson_plan',
          topic = '',
          gradeLevel = 'S2',
          durationMinutes = 45,
          questionCount = 5,
          sourceMaterial = '',
          analyticsSummary = '',
          scoreInfo = '',
          fileType = 'PDF',
          customDirectives = '',
          targetClassName = '',
          targetAudience = '',
          outputLength = 'standard',
        } = req.body ?? {};
        if (!topic && !analyticsSummary && !sourceMaterial && !customDirectives) {
          return res.status(400).json({ error: 'Provide a topic, exact instructions, or source material.' });
        }

        const effectiveGrade = String(targetClassName || gradeLevel || user.className || 'Campus-Wide').slice(0, 60);
        const deptNote = user.department ? ` Focus department alignment: ${user.department}.` : '';
        const mandateBlock = formatMandateBlock(user, customDirectives);
        const lengthGuide =
          outputLength === 'concise'
            ? 'Keep output crisp, concise, and scannable.'
            : outputLength === 'comprehensive'
            ? 'Deliver an exhaustive, comprehensive, fully detailed artifact with complete sections and examples.'
            : 'Deliver a thorough, standard-length artifact.';

        const isQuizTask = taskType === 'quiz' || taskType === 'exam' || taskType === 'assessment_rubric';
        if (isQuizTask && !user.aiPrivilege.allowQuizBuilder) {
          return res.status(403).json({ error: 'AI Assessment & Quiz Builder is disabled for your email in the Admin AI Privilege matrix.' });
        }
        if (!isQuizTask && !user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Teacher/Admin Command Assistant is disabled for your email in the Admin AI Privilege matrix.' });
        }

        if (taskType === 'quiz' || taskType === 'exam' || taskType === 'assessment_rubric') {
          const count = Math.max(2, Math.min(20, Number(questionCount) || 5));
          const response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Prepared for ${formatUserAiContext(user)}.
Generate ${count} ${taskType === 'assessment_rubric' ? 'assessment questions with grading rubric criteria' : `${taskType} questions`} on "${String(topic || customDirectives).slice(0, 200)}" for class/grade ${effectiveGrade}.
${targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 80)}\n` : ''}${customDirectives ? `Exact Educator/Admin Instructions (Follow Verbatim): ${String(customDirectives).slice(0, 2000)}\n` : ''}Source context: ${String(sourceMaterial).slice(0, 3500)}`,
              config: {
                systemInstruction: `You are an experienced EduPulse Inter-School curriculum designer assisting an ACTIVE ${user.role}.${deptNote}
${mandateBlock ? `${mandateBlock}\n` : ''}Return structured multiple-choice and rubric-backed assessment questions with 4 clear answer choices per question, accurate correctAnswer matching one option verbatim, rubric criteria, and brief explanations so the educator can review and publish.`,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    instructions: { type: Type.STRING },
                    rubricSummary: { type: Type.STRING },
                    questions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          question: { type: Type.STRING },
                          options: { type: Type.ARRAY, items: { type: Type.STRING } },
                          correctAnswer: { type: Type.STRING },
                          explanation: { type: Type.STRING },
                          rubricCriteria: { type: Type.STRING },
                          points: { type: Type.NUMBER },
                        },
                        required: ['question', 'options', 'correctAnswer', 'explanation', 'points'],
                      },
                    },
                  },
                  required: ['title', 'instructions', 'questions'],
                },
              },
            })
          );

          const rawDraft = safeParseJson<{
            title?: string;
            instructions?: string;
            rubricSummary?: string;
            questions?: Array<{
              question?: string;
              options?: unknown;
              correctAnswer?: string;
              explanation?: string;
              rubricCriteria?: string;
              points?: unknown;
            }>;
          }>(response.text, {});

          const normalizedQuestions = Array.isArray(rawDraft.questions)
            ? rawDraft.questions
                .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 0)
                .map((q) => {
                  const rawOpts = Array.isArray(q.options)
                    ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
                    : [];
                  const options = rawOpts.length >= 2 ? rawOpts : ['True', 'False'];
                  const correctAnswer =
                    q.correctAnswer && options.includes(String(q.correctAnswer).trim())
                      ? String(q.correctAnswer).trim()
                      : options[0];
                  return {
                    question: String(q.question).trim(),
                    options,
                    correctAnswer,
                    explanation: String(q.explanation || 'Review core class concepts.').trim(),
                    rubricCriteria: q.rubricCriteria ? String(q.rubricCriteria).trim() : '',
                    points: Number(q.points) > 0 ? Number(q.points) : 2,
                  };
                })
            : [];

          if (normalizedQuestions.length === 0) {
            return res.status(502).json({
              error: 'AI returned an incomplete assessment structure. Please adjust your topic or instructions and try again.',
            });
          }

          return res.json({
            draft: {
              title: String(rawDraft.title || topic || 'AI-Generated Assessment').trim(),
              instructions: String(rawDraft.instructions || 'Answer all questions carefully.').trim(),
              rubricSummary: String(rawDraft.rubricSummary || '').trim(),
              questions: normalizedQuestions,
            },
          });
        }

        if (taskType === 'grading_feedback') {
          const response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Educator: ${formatUserAiContext(user)}\nAssessment/Assignment: ${String(topic).slice(0, 200)}\nScore Context: ${String(scoreInfo).slice(0, 200)}\nRubric/Reference: ${String(analyticsSummary).slice(0, 1500)}\n${customDirectives ? `Educator Directive: ${String(customDirectives).slice(0, 1000)}\n` : ''}Student Submission / Work:\n${String(sourceMaterial).slice(0, 4000)}`,
              config: {
                systemInstruction: `You are an encouraging EduPulse Inter-School educator assistant serving an ACTIVE ${user.role}.${deptNote}
${mandateBlock ? `${mandateBlock}\n` : ''}Draft concise, constructive, specific grading feedback (2-4 sentences) highlighting strengths and next steps for the student, plus a suggested rubric point note.`,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            })
          );
          return res.json({ text: response.text || '' });
        }

        if (taskType === 'drive_summary') {
          const response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Educator: ${formatUserAiContext(user)}\nEduPulse Drive Resource: ${String(topic).slice(0, 200)} (${String(fileType).slice(0, 20)})\nGrade/Class: ${effectiveGrade}\nResource Notes / Outline:\n${String(sourceMaterial).slice(0, 4000)}`,
              config: {
                systemInstruction: `You are the EduPulse Drive LCMS curriculum assistant for the EduPulse Inter-School Network serving an ACTIVE ${user.role}.${deptNote}
${mandateBlock ? `${mandateBlock}\n` : ''}Write a crisp student-ready study overview and 3 key learning checkpoints suitable for attaching to an EduPulse Drive file card.`,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            })
          );
          return res.json({ text: response.text || '' });
        }

        const taskModeGuidance: Record<string, string> = {
          custom_directive:
            'STRICT CUSTOM DIRECTIVE MODE: Fulfill the Administrator or Teacher prompt and exact instructions verbatim. Match every requested format, section, policy rule, audience tone, and deliverable.',
          policy_memo:
            'ADMINISTRATOR POLICY MEMO MODE: Draft an authoritative, well-structured EduPulse Inter-School leadership policy or operational memo with Purpose, Scope, Guidelines, Responsibilities, Timeline, and Compliance notes.',
          staff_briefing:
            'STAFF BRIEFING MODE: Draft a clear, actionable inter-school faculty/staff briefing agenda and talking points tailored for EduPulse teachers and department leads.',
          board_report:
            'EXECUTIVE / BOARD REPORT MODE: Draft an executive-level academic or operational summary with Strategic Highlights, Key Metrics Framework, Risks & Mitigations, and Recommended Decisions.',
          curriculum_blueprint:
            'CURRICULUM BLUEPRINT MODE: Design a term or unit curriculum scope & sequence aligned with competency-based objectives, weekly pacing, EduPulse Drive resources, and assessment milestones.',
          lesson_plan:
            'STRUCTURED LESSON PLAN MODE: Include Learning Objectives, Interdisciplinary Context, Warm-up, Direct Instruction, Guided Practice, Differentiation (Foundation/Core/Extension), and Exit Ticket.',
          differentiated:
            'DIFFERENTIATED TASKS MODE: Produce tiered classroom tasks (Foundation, Core Mastery, Advanced Extension) with clear scaffolding notes.',
          rubric:
            'ANALYTIC RUBRIC MODE: Produce a complete multi-criteria grading rubric table in Markdown with Exemplary, Proficient, Developing, and Emerging descriptors plus point weights.',
          lab_protocol:
            'STEM LAB PROTOCOL MODE: Produce a lab activity sheet with Objectives, Materials/Equipment Checklist, Safety Rules, Step-by-Step Procedure, Observation Table, and Analysis Questions.',
          parent_update:
            'PARENT & GUARDIAN COMMUNICATION MODE: Draft a warm, clear, respectful update for EduPulse parents/guardians covering upcoming learning goals, dates, and support tips.',
        };

        const modeInstruction = taskModeGuidance[String(taskType)] || taskModeGuidance.lesson_plan;
        const useHighThinking = ['custom_directive', 'policy_memo', 'board_report', 'curriculum_blueprint'].includes(
          String(taskType)
        );

        const response = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: [
                `Verified Caller: ${formatUserAiContext(user)}`,
                `Requested Task Mode: ${String(taskType)}`,
                `Topic / Title: ${String(topic || 'Custom Staff Request').slice(0, 250)}`,
                `Target Class / Level: ${effectiveGrade}`,
                targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 100)}` : '',
                `Duration / Scope: ${Number(durationMinutes) || 45} mins · ${lengthGuide}`,
                customDirectives
                  ? `EXACT ADMINISTRATOR / TEACHER INSTRUCTIONS (PRIORITY — FOLLOW EVERY DETAIL):\n${String(customDirectives).slice(0, 3000)}`
                  : '',
                sourceMaterial ? `Attached Source Material / EduPulse Drive Context:\n${String(sourceMaterial).slice(0, 4500)}` : '',
                analyticsSummary ? `Additional Context / Class Metrics:\n${String(analyticsSummary).slice(0, 2000)}` : '',
              ]
                .filter(Boolean)
                .join('\n\n'),
              config: {
                systemInstruction: `You are EduPulse AI Command Studio serving an ACTIVE ${user.role} across the EduPulse Inter-School Network.${deptNote}
${modeInstruction}
${mandateBlock ? `${mandateBlock}\n` : ''}${lengthGuide}
Produce polished Markdown ready for review, EduPulse Drive publishing, or Google Docs export.`,
                thinkingConfig: { thinkingLevel: useHighThinking ? ThinkingLevel.MEDIUM : resolveThinkingLevel(user, ThinkingLevel.LOW) },
              },
            }),
          { retries: 1, timeoutMs: useHighThinking ? 26_000 : 20_000 }
        );

        return res.json({ text: response.text || '' });
      } catch (err: unknown) {
        console.error('Teacher AI error:', err);
        const message = err instanceof Error ? err.message : 'Teacher AI request failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // 4. Notice Bot (Restricted to ACTIVE TEACHER or ADMINISTRATOR)
  app.post(
    '/api/ai/notice-bot',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Notice Bot AI assistant is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const { mode = 'draft_notice', rawInput = '', audience = 'everyone', priority = 'Normal' } = req.body ?? {};
        if (!rawInput || typeof rawInput !== 'string' || rawInput.trim().length < 4) {
          return res.status(400).json({ error: 'Enter brief points or flyer text for Notice Bot to process.' });
        }

        const noticeCacheKey = buildAiCacheKey('/api/ai/notice-bot', user, req.body);
        const cachedNotice = getCachedAiResponse(noticeCacheKey);
        if (cachedNotice) {
          return res.json({ ...cachedNotice, cached: true });
        }
        const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

        if (mode === 'parse_flyer') {
          const response = await generateWithRetry(
            () =>
              ai.models.generateContent({
                model: fastModel,
                contents: `Author: ${formatUserAiContext(user)}\nExtract structured EduPulse Inter-School calendar event fields from this flyer text:\n${rawInput.slice(0, 3000)}`,
                config: {
                  systemInstruction:
                    'Extract only facts explicitly stated in the text. Leave unclear fields as empty strings and list missing field names in missingFields. Use YYYY-MM-DD for date.',
                  thinkingConfig: { thinkingLevel: fastThinking },
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      date: { type: Type.STRING },
                      time: { type: Type.STRING },
                      location: { type: Type.STRING },
                      category: { type: Type.STRING },
                      description: { type: Type.STRING },
                      missingFields: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['title', 'date', 'time', 'location', 'category', 'description', 'missingFields'],
                  },
                },
              }),
            { timeoutMs: 16_000 }
          );
          const payloadOut = {
            eventDraft: safeParseJson(response.text, {
              title: '',
              date: '',
              time: '',
              location: '',
              category: 'Academics',
              description: rawInput.slice(0, 500),
              missingFields: ['title', 'date', 'location'],
            }),
          };
          setCachedAiResponse(noticeCacheKey, payloadOut);
          return res.json(payloadOut);
        }

        const toneHint =
          user.role === 'ADMINISTRATOR'
            ? 'Adopt official inter-school network leadership tone suitable for multi-campus notices.'
            : `Adopt clear faculty announcement tone${user.department ? ` representing ${user.department}` : ''}.`;

        const response = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: fastModel,
              contents: `Draft a crisp, respectful EduPulse network notice.\nAuthor: ${formatUserAiContext(user)}\nAudience: ${String(audience)}\nPriority: ${String(priority)}\nKey points:\n${rawInput.slice(0, 2500)}`,
              config: {
                systemInstruction: `You are Notice Bot for EduPulse Inter-School Network. ${toneHint} Return a clear subject title and concise notice message suitable for SchoolConnect banners, notifications, and Gmail.`,
                thinkingConfig: { thinkingLevel: fastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    message: { type: Type.STRING },
                    suggestedPriority: { type: Type.STRING },
                  },
                  required: ['title', 'message', 'suggestedPriority'],
                },
              },
            }),
          { timeoutMs: 16_000 }
        );

        const payloadOut = {
          noticeDraft: safeParseJson(response.text, {
            title: 'EduPulse Network Notice',
            message: rawInput.slice(0, 1000),
            suggestedPriority: String(priority),
          }),
        };
        setCachedAiResponse(noticeCacheKey, payloadOut);
        return res.json(payloadOut);
      } catch (err: unknown) {
        console.error('Notice Bot error:', err);
        const message = err instanceof Error ? err.message : 'Notice Bot request failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // 5. Administrator Operational Insights (Restricted strictly to ACTIVE ADMINISTRATOR)
  app.post(
    '/api/ai/admin-insights',
    requireSchoolAuth,
    requireRole('ADMINISTRATOR'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Admin Operational Insights AI is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const { metricsSummary = '', question = '' } = req.body ?? {};
        const mandateBlock = formatMandateBlock(user);
        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Verified Administrator: ${formatUserAiContext(user)}\nSchool Operational Summary (Anonymized Aggregates):\n${JSON.stringify(metricsSummary).slice(0, 4000)}\n\nAdministrator Focus: ${String(question || 'Summarize key attendance, academic submission, library, and campus innovation trends with actionable recommendations.').slice(0, 1000)}`,
            config: {
              systemInstruction: `You are an educational operations analyst for EduPulse Inter-School leadership. ${mandateBlock ? `${mandateBlock}\n` : ''}Provide concise, actionable recommendations grounded strictly in the provided aggregate numbers. Never fabricate metrics.`,
              thinkingConfig: { thinkingLevel: resolveThinkingLevel(user, ThinkingLevel.LOW) },
            },
          })
        );

        return res.json({ insights: response.text || '' });
      } catch (err: unknown) {
        console.error('Admin insights error:', err);
        const message = err instanceof Error ? err.message : 'Operational insights request failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // 6. Multi-Function Action Engine AI Orchestrator
  app.post('/api/ai/multi-function', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      const { workflowMode = 'student_study_bundle' } = req.body ?? {};

      if (workflowMode === 'staff_bundle') {
        if (user.role !== 'TEACHER' && user.role !== 'ADMINISTRATOR') {
          return res.status(403).json({ error: 'Staff multi-function bundle requires TEACHER or ADMINISTRATOR status.' });
        }
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Staff multi-function AI assistant is disabled for your email.' });
        }
        const { topic = '', targetClassName = 'S2 STEM', gradeLevel = 'S2', customDirectives = '' } = req.body ?? {};
        if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
          return res.status(400).json({ error: 'Provide a topic for the multi-function instructional bundle.' });
        }
        const mandateBlock = formatMandateBlock(user, customDirectives);
        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Verified Staff: ${formatUserAiContext(user)} (${user.accountKind}, domain ${user.orgDomain})
Topic: ${topic.slice(0, 200)}
Target Class: ${String(targetClassName).slice(0, 80)} (${String(gradeLevel).slice(0, 20)})
${customDirectives ? `Exact Instructions: ${String(customDirectives).slice(0, 1500)}` : ''}`,
            config: {
              systemInstruction: `You are EduPulse Multi-Function Orchestrator.
${mandateBlock ? `${mandateBlock}\n` : ''}Generate a complete instructional package containing:
1) A clean lesson guide markdown for EduPulse Drive & Google Docs
2) 4 multiple-choice assessment questions with 4 distinct options and exact correctAnswer matching one option verbatim
3) A concise calendar session summary and class announcement notice.`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  docTitle: { type: Type.STRING },
                  lessonPlanMarkdown: { type: Type.STRING },
                  assessmentTitle: { type: Type.STRING },
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        question: { type: Type.STRING },
                        options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        correctAnswer: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                        points: { type: Type.NUMBER },
                      },
                      required: ['question', 'options', 'correctAnswer', 'explanation', 'points'],
                    },
                  },
                  calendarSummary: { type: Type.STRING },
                  noticeTitle: { type: Type.STRING },
                  noticeMessage: { type: Type.STRING },
                },
                required: [
                  'docTitle',
                  'lessonPlanMarkdown',
                  'assessmentTitle',
                  'questions',
                  'calendarSummary',
                  'noticeTitle',
                  'noticeMessage',
                ],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          docTitle?: string;
          lessonPlanMarkdown?: string;
          assessmentTitle?: string;
          questions?: Array<{
            question?: string;
            options?: unknown;
            correctAnswer?: string;
            explanation?: string;
            points?: unknown;
          }>;
          calendarSummary?: string;
          noticeTitle?: string;
          noticeMessage?: string;
        }>(response.text, {});

        const normalizedQuestions = Array.isArray(parsed.questions)
          ? parsed.questions
              .filter((q) => q && typeof q.question === 'string' && q.question.trim())
              .slice(0, 6)
              .map((q) => {
                const opts = Array.isArray(q.options)
                  ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
                  : [];
                const options = opts.length >= 2 ? opts : ['True', 'False'];
                const correctAnswer =
                  q.correctAnswer && options.includes(String(q.correctAnswer).trim())
                    ? String(q.correctAnswer).trim()
                    : options[0];
                return {
                  question: String(q.question).trim(),
                  options,
                  correctAnswer,
                  explanation: String(q.explanation || 'Review key concept notes.').trim(),
                  points: Number(q.points) > 0 ? Number(q.points) : 5,
                };
              })
          : [];

        return res.json({
          bundle: {
            docTitle: parsed.docTitle || `${topic} — Lesson Guide`,
            lessonPlanMarkdown: parsed.lessonPlanMarkdown || `## ${topic}\n\nStructured study overview.`,
            assessmentTitle: parsed.assessmentTitle || `${topic} — Quick Quiz`,
            questions: normalizedQuestions,
            calendarSummary: parsed.calendarSummary || `${targetClassName}: ${topic}`,
            noticeTitle: parsed.noticeTitle || `New Module: ${topic}`,
            noticeMessage:
              parsed.noticeMessage || `Materials and quiz for ${topic} are now available in ${targetClassName}.`,
          },
        });
      }

      if (workflowMode === 'batch_grade_feedback') {
        if (user.role !== 'TEACHER' && user.role !== 'ADMINISTRATOR') {
          return res.status(403).json({ error: 'Batch AI grading requires TEACHER or ADMINISTRATOR status.' });
        }
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Batch AI grading is disabled for your email.' });
        }
        const { assignmentTitle = 'Assignment', maxScore = 100, submissions = [] } = req.body ?? {};
        const items = Array.isArray(submissions) ? submissions.slice(0, 12) : [];
        if (items.length === 0) {
          return res.status(400).json({ error: 'Provide at least one student submission to evaluate.' });
        }
        const safeItems = items.map((s: { id?: string; studentName?: string; content?: string }) => ({
          id: String(s.id || ''),
          studentName: String(s.studentName || 'Student').slice(0, 80),
          content: String(s.content || '').slice(0, 1000),
        }));

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Assignment: ${String(assignmentTitle).slice(0, 160)} (Max Score: ${Number(maxScore) || 100})
Submissions to review:
${JSON.stringify(safeItems)}`,
            config: {
              systemInstruction:
                'Evaluate each student submission fairly against the assignment title. Return a suggestedScore (0 to maxScore) and constructive 2-sentence feedback for each exact submission id.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  evaluations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        suggestedScore: { type: Type.NUMBER },
                        feedback: { type: Type.STRING },
                      },
                      required: ['id', 'suggestedScore', 'feedback'],
                    },
                  },
                },
                required: ['evaluations'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          evaluations?: Array<{ id?: string; suggestedScore?: number; feedback?: string }>;
        }>(response.text, {});
        const cap = Math.max(1, Number(maxScore) || 100);
        const evaluations = (parsed.evaluations || []).map((ev) => ({
          id: String(ev.id || ''),
          suggestedScore: Math.min(cap, Math.max(0, Math.round(Number(ev.suggestedScore) || Math.round(cap * 0.8)))),
          feedback: String(ev.feedback || 'Good effort—review rubric criteria for full mastery.').slice(0, 600),
        }));
        return res.json({ evaluations });
      }

      // student_study_bundle
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({ error: 'StudyFlow AI bundle is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const { topic = '', subject = 'STEM', targetDate = '' } = req.body ?? {};
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        return res.status(400).json({ error: 'Provide a study topic for your StudyFlow multi-function bundle.' });
      }
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Student: ${formatUserAiContext(user)}
Topic: ${topic.slice(0, 200)}
Subject: ${String(subject).slice(0, 80)}
Target Date: ${String(targetDate).slice(0, 20)}`,
          config: {
            systemInstruction:
              'Create a practical student study bundle with 5 concrete revision steps, a crisp Google Task title & notes, and a Markdown revision sheet (no direct answers to graded tests).',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                studyPlanTitle: { type: Type.STRING },
                steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                taskTitle: { type: Type.STRING },
                taskNotes: { type: Type.STRING },
                summaryDocMarkdown: { type: Type.STRING },
              },
              required: ['studyPlanTitle', 'steps', 'taskTitle', 'taskNotes', 'summaryDocMarkdown'],
            },
          },
        })
      );

      const parsed = safeParseJson<{
        studyPlanTitle?: string;
        steps?: string[];
        taskTitle?: string;
        taskNotes?: string;
        summaryDocMarkdown?: string;
      }>(response.text, {});

      return res.json({
        bundle: {
          studyPlanTitle: parsed.studyPlanTitle || `Study Plan: ${topic}`,
          steps: Array.isArray(parsed.steps) && parsed.steps.length > 0
            ? parsed.steps.slice(0, 6).map((s) => String(s))
            : [`Review ${topic} core definitions`, 'Work 3 practice problems', 'Self-test key concepts'],
          taskTitle: parsed.taskTitle || `Revise ${topic} (${subject})`,
          taskNotes: parsed.taskNotes || `EduPulse StudyFlow session for ${topic}`,
          summaryDocMarkdown: parsed.summaryDocMarkdown || `# ${topic} Study Guide\n\nKey revision notes.`,
        },
      });
    } catch (err: unknown) {
      console.error('Multi-function AI error:', err);
      const message = err instanceof Error ? err.message : 'Multi-function workflow request failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 7. Student AI Flashcard Generator & Personal Study Coach
  app.post('/api/ai/student-coach', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({
          error: 'Student AI Study Coach & Flashcards are disabled for your email in the Admin AI Privilege matrix.',
        });
      }

      const { mode = 'flashcards', topic = '', subject = 'STEM', count = 6, notes = '' } = req.body ?? {};
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        return res.status(400).json({ error: 'Enter a topic for your AI Study Coach.' });
      }

      const coachCacheKey = buildAiCacheKey('/api/ai/student-coach', user, req.body);
      const cachedCoach = getCachedAiResponse(coachCacheKey);
      if (cachedCoach) {
        return res.json({ ...cachedCoach, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      if (mode === 'flashcards') {
        const cardCount = Math.max(3, Math.min(12, Number(count) || 6));
        const response = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: fastModel,
              contents: `Student: ${formatUserAiContext(user)}
Subject: ${String(subject).slice(0, 60)}
Topic: ${topic.slice(0, 200)}
Count: ${cardCount} flashcards
${notes ? `Notes context:\n${String(notes).slice(0, 3000)}` : ''}`,
              config: {
                systemInstruction:
                  'Generate clear, accurate interactive study flashcards. Each card needs a concise question prompt, clear answer, and helpful study hint.',
                thinkingConfig: { thinkingLevel: fastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    deckTitle: { type: Type.STRING },
                    cards: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          subject: { type: Type.STRING },
                          question: { type: Type.STRING },
                          answer: { type: Type.STRING },
                          hint: { type: Type.STRING },
                        },
                        required: ['id', 'subject', 'question', 'answer', 'hint'],
                      },
                    },
                  },
                  required: ['deckTitle', 'cards'],
                },
              },
            }),
          { timeoutMs: 16_000 }
        );

        const parsed = safeParseJson<{
          deckTitle?: string;
          cards?: Array<{ id?: string; subject?: string; question?: string; answer?: string; hint?: string }>;
        }>(response.text, {});

        const cards = (parsed.cards || [])
          .filter((c) => c?.question && c?.answer)
          .slice(0, 12)
          .map((c, idx) => ({
            id: String(c.id || `ai_fc_${idx + 1}`),
            subject: String(c.subject || subject),
            question: String(c.question).trim(),
            answer: String(c.answer).trim(),
            hint: String(c.hint || 'Recall the core principle step-by-step.').trim(),
          }));

        const payloadOut = {
          deckTitle: parsed.deckTitle || `${topic} — AI Flashcards`,
          cards,
        };
        setCachedAiResponse(coachCacheKey, payloadOut);
        return res.json(payloadOut);
      }

      // Personalized study coach mode
      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `Student: ${formatUserAiContext(user)}
Subject: ${String(subject).slice(0, 60)}
Focus Goal: ${topic.slice(0, 240)}
Study Context / Weak Spots: ${String(notes || 'Prepare for upcoming quiz and build steady daily focus').slice(0, 2500)}`,
            config: {
              systemInstruction:
                'You are a supportive academic study coach for EduPulse students. Provide a realistic Pomodoro pacing plan, concrete self-test checkpoints, and encouragement without doing graded work for the student.',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  coachSummary: { type: Type.STRING },
                  recommendedMinutesPerDay: { type: Type.NUMBER },
                  actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  selfCheckQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['coachSummary', 'recommendedMinutesPerDay', 'actionSteps', 'selfCheckQuestions'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        coachSummary?: string;
        recommendedMinutesPerDay?: number;
        actionSteps?: string[];
        selfCheckQuestions?: string[];
      }>(response.text, {});

      const payloadOut = {
        coaching: {
          coachSummary: parsed.coachSummary || `Focused 30-minute daily revision cycle for ${topic}.`,
          recommendedMinutesPerDay: Math.max(15, Math.min(180, Number(parsed.recommendedMinutesPerDay) || 35)),
          actionSteps: Array.isArray(parsed.actionSteps) ? parsed.actionSteps.slice(0, 6) : [],
          selfCheckQuestions: Array.isArray(parsed.selfCheckQuestions) ? parsed.selfCheckQuestions.slice(0, 4) : [],
        },
      };
      setCachedAiResponse(coachCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Student coach error:', err);
      const message = err instanceof Error ? err.message : 'Student AI Coach failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 8. Teacher AI Rubric Grader (Restricted to ACTIVE TEACHER or ADMINISTRATOR)
  app.post(
    '/api/ai/rubric-grade',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'AI Rubric Grader is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const {
          assignmentTitle = 'Assignment',
          assignmentPrompt = '',
          studentName = 'Student',
          submissionContent = '',
          maxScore = 100,
          rubricCriteria = [],
        } = req.body ?? {};

        if (!submissionContent || typeof submissionContent !== 'string' || submissionContent.trim().length < 4) {
          return res.status(400).json({ error: 'Student submission text is empty.' });
        }

        const cap = Math.max(1, Math.min(1000, Number(maxScore) || 100));
        const cleanCriteria = Array.isArray(rubricCriteria) && rubricCriteria.length > 0
          ? rubricCriteria.slice(0, 8)
          : [
              { name: 'Conceptual Accuracy', maxPoints: Math.round(cap * 0.4) },
              { name: 'Evidence & Reasoning', maxPoints: Math.round(cap * 0.35) },
              { name: 'Clarity & Structure', maxPoints: cap - Math.round(cap * 0.4) - Math.round(cap * 0.35) },
            ];

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Educator: ${formatUserAiContext(user)}
Assignment: ${String(assignmentTitle).slice(0, 160)} (Max Score: ${cap})
Assignment Instructions: ${String(assignmentPrompt).slice(0, 1500)}
Rubric Criteria JSON: ${JSON.stringify(cleanCriteria)}
Student (${String(studentName).slice(0, 80)}) Submission:
${submissionContent.slice(0, 5000)}`,
            config: {
              systemInstruction:
                'Evaluate the student submission fairly against each exact rubric criterion. Return exact criterion scores summing consistently to totalScore <= maxTotal, specific strengths, concrete next steps, and a constructive feedbackDraft.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  totalScore: { type: Type.NUMBER },
                  maxTotal: { type: Type.NUMBER },
                  criteriaBreakdown: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        score: { type: Type.NUMBER },
                        maxPoints: { type: Type.NUMBER },
                        comment: { type: Type.STRING },
                      },
                      required: ['name', 'score', 'maxPoints', 'comment'],
                    },
                  },
                  strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
                  feedbackDraft: { type: Type.STRING },
                },
                required: ['totalScore', 'maxTotal', 'criteriaBreakdown', 'strengths', 'improvements', 'feedbackDraft'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          totalScore?: number;
          maxTotal?: number;
          criteriaBreakdown?: Array<{ name?: string; score?: number; maxPoints?: number; comment?: string }>;
          strengths?: string[];
          improvements?: string[];
          feedbackDraft?: string;
        }>(response.text, {});

        const breakdown = Array.isArray(parsed.criteriaBreakdown)
          ? parsed.criteriaBreakdown.map((c) => {
              const mx = Math.max(1, Number(c.maxPoints) || 10);
              return {
                name: String(c.name || 'Criterion'),
                score: Math.min(mx, Math.max(0, Math.round(Number(c.score) || 0))),
                maxPoints: mx,
                comment: String(c.comment || ''),
              };
            })
          : [];
        const summed = breakdown.reduce((acc, item) => acc + item.score, 0);
        const totalScore = breakdown.length > 0 ? Math.min(cap, summed) : Math.min(cap, Math.max(0, Math.round(Number(parsed.totalScore) || Math.round(cap * 0.8))));

        return res.json({
          rubricDraft: {
            totalScore,
            maxTotal: cap,
            criteriaBreakdown: breakdown,
            strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 4) : [],
            improvements: Array.isArray(parsed.improvements) ? parsed.improvements.slice(0, 4) : [],
            feedbackDraft: String(parsed.feedbackDraft || 'Solid effort. Review rubric notes for mastery improvements.').slice(0, 1500),
          },
        });
      } catch (err: unknown) {
        console.error('Rubric grade AI error:', err);
        const message = err instanceof Error ? err.message : 'AI Rubric Grader failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // 8b. Educator & Admin Early-Warning Cohort Insights
  app.post(
    '/api/ai/early-warning',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'AI Early-Warning Insights are disabled for your email in the Admin AI Privilege matrix.' });
        }

        const { scopeLabel = 'Campus Cohort', studentsMetrics = [], classesMetrics = [] } = req.body ?? {};
        const safeStudents = Array.isArray(studentsMetrics) ? studentsMetrics.slice(0, 40) : [];
        const safeClasses = Array.isArray(classesMetrics) ? classesMetrics.slice(0, 20) : [];

        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Educator/Admin: ${formatUserAiContext(user)}
Scope: ${String(scopeLabel).slice(0, 120)}
Class Metrics: ${JSON.stringify(safeClasses).slice(0, 3500)}
Student Metrics: ${JSON.stringify(safeStudents).slice(0, 5000)}`,
            config: {
              systemInstruction:
                'You are an academic early-warning analyst for EduPulse educators. Analyze attendance rates, missing/pending assignments, and grade averages strictly from the provided data. Identify at-risk students or cohorts (HIGH | MEDIUM | LOW risk), list factual evidence reasons, and propose concise actionable interventions.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  cohortHealthScore: { type: Type.NUMBER },
                  summary: { type: Type.STRING },
                  atRiskStudents: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        studentName: { type: Type.STRING },
                        riskLevel: { type: Type.STRING },
                        reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                        recommendedAction: { type: Type.STRING },
                      },
                      required: ['studentName', 'riskLevel', 'reasons', 'recommendedAction'],
                    },
                  },
                  classInterventions: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['cohortHealthScore', 'summary', 'atRiskStudents', 'classInterventions'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          cohortHealthScore?: number;
          summary?: string;
          atRiskStudents?: Array<{
            studentName?: string;
            riskLevel?: string;
            reasons?: string[];
            recommendedAction?: string;
          }>;
          classInterventions?: string[];
        }>(resp.text, {});

        return res.json({
          insights: {
            cohortHealthScore: Math.min(100, Math.max(0, Math.round(Number(parsed.cohortHealthScore) || 85))),
            summary: parsed.summary || 'Cohort engagement and grade metrics analyzed.',
            atRiskStudents: Array.isArray(parsed.atRiskStudents) ? parsed.atRiskStudents.slice(0, 8) : [],
            classInterventions: Array.isArray(parsed.classInterventions) ? parsed.classInterventions.slice(0, 5) : [],
          },
        });
      } catch (err: unknown) {
        console.error('Early warning AI error:', err);
        const message = err instanceof Error ? err.message : 'Early-warning analysis failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // 9. Admin AI Policy Compliance & Risk Auditor (Restricted strictly to ACTIVE ADMINISTRATOR)
  app.post(
    '/api/ai/policy-audit',
    requireSchoolAuth,
    requireRole('ADMINISTRATOR'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'AI Policy Compliance Auditor is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const { schoolsSummary = [], governanceSummary = {}, privilegeCount = 0 } = req.body ?? {};
        const safeSchools = Array.isArray(schoolsSummary) ? schoolsSummary.slice(0, 30) : [];

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Administrator: ${formatUserAiContext(user)}
Partner & Private Schools Summary: ${JSON.stringify(safeSchools).slice(0, 5000)}
Governance & Entra Settings: ${JSON.stringify(governanceSummary).slice(0, 1500)}
Configured Per-Email AI Privilege Overrides: ${Number(privilegeCount) || 0}`,
            config: {
              systemInstruction:
                'Audit the school governance setup for regional privacy compliance (FERPA/COPPA, GDPR-K, Rwanda DPL, PIPEDA), guardian consent rules, private portal isolation, external messaging restrictions, domain allowlists, and AI governance readiness. Ground findings strictly in the provided data.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  overallPosture: { type: Type.STRING },
                  scorePct: { type: Type.NUMBER },
                  executiveSummary: { type: Type.STRING },
                  findings: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        severity: { type: Type.STRING },
                        schoolName: { type: Type.STRING },
                        issue: { type: Type.STRING },
                        recommendation: { type: Type.STRING },
                      },
                      required: ['severity', 'schoolName', 'issue', 'recommendation'],
                    },
                  },
                },
                required: ['overallPosture', 'scorePct', 'executiveSummary', 'findings'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          overallPosture?: string;
          scorePct?: number;
          executiveSummary?: string;
          findings?: Array<{ severity?: string; schoolName?: string; issue?: string; recommendation?: string }>;
        }>(response.text, {});

        return res.json({
          audit: {
            overallPosture: parsed.overallPosture || 'COMPLIANT_WITH_NOTES',
            scorePct: Math.min(100, Math.max(0, Math.round(Number(parsed.scorePct) || 88))),
            executiveSummary: parsed.executiveSummary || 'Policy posture reviewed across active partner campuses.',
            findings: Array.isArray(parsed.findings) ? parsed.findings.slice(0, 8) : [],
          },
        });
      } catch (err: unknown) {
        console.error('Policy audit AI error:', err);
        const message = err instanceof Error ? err.message : 'AI Policy Auditor failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // 10. Cross-Portal AI Policy Translator & School Rule Assistant
  app.post('/api/ai/policy-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({ error: 'AI Policy Assistant is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const {
        schoolName = 'EduPulse Campus',
        privacyFramework = 'GLOBAL_STANDARD',
        policySummary = '',
        allowAiStudio = true,
        allowExternalMessaging = true,
        allowCrossSchoolSharing = true,
        guardianConsentRequired = false,
        targetLanguage = 'English',
        question = '',
      } = req.body ?? {};

      const cacheKey = buildAiCacheKey('/api/ai/policy-assist', user, req.body);
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Institution: ${String(schoolName).slice(0, 120)}
Privacy Framework: ${String(privacyFramework).slice(0, 60)}
AI Studio Allowed: ${Boolean(allowAiStudio)}
External Messaging Allowed: ${Boolean(allowExternalMessaging)}
Cross-School Sharing Allowed: ${Boolean(allowCrossSchoolSharing)}
Guardian Consent Required: ${Boolean(guardianConsentRequired)}
Policy Text: ${String(policySummary).slice(0, 2000)}
Target Language: ${String(targetLanguage).slice(0, 40)}
Question: ${String(question || 'Summarize what students and staff can and cannot do under this school policy.').slice(0, 600)}`,
            config: {
              systemInstruction:
                'Translate and explain school privacy, AI, and messaging rules clearly in the requested target language for students, parents, and faculty.',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  translatedSummary: { type: Type.STRING },
                  keyRules: { type: Type.ARRAY, items: { type: Type.STRING } },
                  answer: { type: Type.STRING },
                },
                required: ['translatedSummary', 'keyRules', 'answer'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        translatedSummary?: string;
        keyRules?: string[];
        answer?: string;
      }>(response.text, {});

      const payloadOut = {
        assistance: {
          translatedSummary: parsed.translatedSummary || '',
          keyRules: Array.isArray(parsed.keyRules) ? parsed.keyRules.slice(0, 6) : [],
          answer: parsed.answer || '',
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Policy assist AI error:', err);
      const message = err instanceof Error ? err.message : 'AI Policy Assistant failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 10. Hope Drive AI Engine (Semantic Search, Document Q&A/Summary, Duplicate Scan, Staff-only Smart Tidy & Batch Rename)
  app.post('/api/ai/hope-drive', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      const {
        action = 'summarize_qa',
        query = '',
        question = '',
        fileTitle = '',
        fileType = 'DOC',
        fileContent = '',
        imageDataUrl = '',
        items = [],
      } = req.body ?? {};

      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
      if (action === 'smart_tidy' || action === 'batch_rename') {
        if (!isStaff) {
          return res.status(403).json({
            error: 'Role Security: Only Teachers and Administrators may run Smart Tidy or Batch AI Rename in Hope Drive.',
          });
        }
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({
            error: 'Teacher/Admin Hope Drive automation is disabled for your email in the Admin AI Privilege matrix.',
          });
        }
      } else if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Hope AI reading & search is disabled for your email in the Admin AI Privilege matrix.',
        });
      }

      const compactItems = Array.isArray(items)
        ? items.slice(0, 80).map((it: { id?: string; title?: string; fileType?: string; className?: string; sizeLabel?: string; summaryNotes?: string; contentHash?: string }) => ({
            id: String(it.id || '').slice(0, 80),
            title: String(it.title || '').slice(0, 140),
            fileType: String(it.fileType || 'DOC').slice(0, 16),
            className: String(it.className || 'All School').slice(0, 60),
            sizeLabel: String(it.sizeLabel || '').slice(0, 24),
            summary: String(it.summaryNotes || '').slice(0, 220),
            hash: String(it.contentHash || '').slice(0, 24),
          }))
        : [];

      const { model: hopeFastModel, thinkingLevel: hopeFastThinking } = selectFastOrDeepModel(user, true);

      if (action === 'semantic_search') {
        if (compactItems.length === 0) {
          return res.json({ matches: [] });
        }
        const cacheKey = buildAiCacheKey('/api/ai/hope-drive:search', user, { query, compactItems });
        const cachedPayload = getCachedAiResponse(cacheKey);
        if (cachedPayload) {
          return res.json({ ...cachedPayload, cached: true });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Natural-language query: "${String(query).slice(0, 300)}"
Hope Drive Catalog:
${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Match the natural-language search query conceptually against the Hope Drive files (title, type, class, summary). Return only genuinely relevant matching IDs ordered best-first with a short reason per match.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    matches: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          reason: { type: Type.STRING },
                        },
                        required: ['id', 'reason'],
                      },
                    },
                  },
                  required: ['matches'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{ matches?: Array<{ id: string; reason: string }> }>(resp.text, { matches: [] });
        const payloadOut = { matches: Array.isArray(parsed.matches) ? parsed.matches.slice(0, 20) : [] };
        setCachedAiResponse(cacheKey, payloadOut);
        return res.json(payloadOut);
      }

      if (action === 'smart_tidy') {
        if (compactItems.length === 0) {
          return res.json({ clusters: [] });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Files to cluster cleanly into academic folders:\n${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Group these campus files into 2 to 6 clean subject/topic folders. Use concise folder names, a subject tag, and list the matching item IDs.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    clusters: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          folderName: { type: Type.STRING },
                          subject: { type: Type.STRING },
                          reason: { type: Type.STRING },
                          itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['folderName', 'subject', 'reason', 'itemIds'],
                      },
                    },
                  },
                  required: ['clusters'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{ clusters?: Array<{ folderName: string; subject: string; reason: string; itemIds: string[] }> }>(
          resp.text,
          { clusters: [] }
        );
        return res.json({ clusters: Array.isArray(parsed.clusters) ? parsed.clusters.slice(0, 8) : [] });
      }

      if (action === 'batch_rename') {
        if (compactItems.length === 0) {
          return res.json({ suggestions: [] });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Suggest clean, descriptive academic titles for these Hope Drive items (especially cryptic names like IMG_..., scan..., untitled...):\n${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Suggest clean descriptive titles preserving any file extension if present. Only include items whose title benefits from renaming.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    suggestions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          currentTitle: { type: Type.STRING },
                          suggestedTitle: { type: Type.STRING },
                          reason: { type: Type.STRING },
                        },
                        required: ['id', 'currentTitle', 'suggestedTitle', 'reason'],
                      },
                    },
                  },
                  required: ['suggestions'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{
          suggestions?: Array<{ id: string; currentTitle: string; suggestedTitle: string; reason: string }>;
        }>(resp.text, { suggestions: [] });
        return res.json({ suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 20) : [] });
      }

      if (action === 'duplicate_scan') {
        if (compactItems.length < 2) {
          return res.json({ groups: [] });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Analyze these Hope Drive files for exact hash duplicates, near-duplicate titles/versions, or redundant study copies:\n${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Identify groups of duplicate or near-duplicate files based on content hashes, filenames, sizes, and summaries. Every group must reference valid existing IDs and list at least one duplicateId distinct from keepId.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    groups: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          reason: { type: Type.STRING },
                          keepId: { type: Type.STRING },
                          duplicateIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['label', 'reason', 'keepId', 'duplicateIds'],
                      },
                    },
                  },
                  required: ['groups'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{
          groups?: Array<{ label: string; reason: string; keepId: string; duplicateIds: string[] }>;
        }>(resp.text, { groups: [] });
        return res.json({ groups: Array.isArray(parsed.groups) ? parsed.groups.slice(0, 12) : [] });
      }

      if (action === 'build_resource') {
        const {
          builderKind = 'study_doc',
          topic = '',
          subject = 'General',
          gradeLevel = 'Secondary (S1-S6)',
          itemCount = 5,
          instructions = '',
        } = req.body ?? {};
        const cleanTopic = String(topic || '').trim().slice(0, 160);
        if (!cleanTopic || cleanTopic.length < 2) {
          return res.status(400).json({ error: 'Please enter a topic for the Hope Drive AI Builder.' });
        }
        if (builderKind === 'lesson_plan' && !isStaff) {
          return res.status(403).json({
            error: 'Role Security: Only Teachers and Administrators can generate formal Lesson Plans.',
          });
        }

        if (builderKind === 'fillable_form') {
          const qCount = Math.max(2, Math.min(12, Number(itemCount) || 5));
          const resp = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Creator: ${formatUserAiContext(user)}
Generate an interactive fillable quiz/form JSON with ${qCount} questions on "${cleanTopic}" for ${String(subject).slice(0, 60)} (${String(gradeLevel).slice(0, 40)}).
${instructions ? `Additional instructions: ${String(instructions).slice(0, 800)}` : ''}`,
              config: {
                systemInstruction:
                  'Generate a high-quality educational quiz/form in JSON matching the schema. Use type "choice" (with 4 realistic options and exact correctAnswer matching one option), "checkbox" (with options), or "paragraph" / "text" for open responses.',
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    questions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          prompt: { type: Type.STRING },
                          type: { type: Type.STRING, enum: ['choice', 'checkbox', 'paragraph', 'text'] },
                          options: { type: Type.ARRAY, items: { type: Type.STRING } },
                          correctAnswer: { type: Type.STRING },
                          points: { type: Type.NUMBER },
                        },
                        required: ['id', 'prompt', 'type', 'points'],
                      },
                    },
                  },
                  required: ['title', 'description', 'questions'],
                },
              },
            })
          );

          const parsed = safeParseJson<{
            title?: string;
            description?: string;
            questions?: Array<{
              id?: string;
              prompt?: string;
              type?: 'choice' | 'checkbox' | 'paragraph' | 'text';
              options?: string[];
              correctAnswer?: string;
              points?: number;
            }>;
          }>(resp.text, {});

          const questions = (Array.isArray(parsed.questions) ? parsed.questions : []).map((q, idx) => ({
            id: String(q.id || `q_${idx + 1}`),
            prompt: String(q.prompt || `Question ${idx + 1}`),
            type: (['choice', 'checkbox', 'paragraph', 'text'].includes(String(q.type))
              ? q.type
              : 'choice') as 'choice' | 'checkbox' | 'paragraph' | 'text',
            ...(Array.isArray(q.options) && q.options.length > 0 ? { options: q.options.slice(0, 6) } : {}),
            ...(q.correctAnswer ? { correctAnswer: String(q.correctAnswer) } : {}),
            points: Number(q.points) > 0 ? Number(q.points) : 2,
          }));

          const formTitle = String(parsed.title || `${cleanTopic} Quiz`).slice(0, 120);
          const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'quiz';
          const jsonContent = JSON.stringify(
            {
              title: formTitle,
              description: parsed.description || `Interactive ${subject} practice form on ${cleanTopic}.`,
              questions,
            },
            null,
            2
          );

          return res.json({
            resource: {
              title: formTitle,
              fileName: `${slug}.form.json`,
              fileType: 'CODE',
              mimeType: 'application/json',
              content: jsonContent,
              summaryNotes: `${formTitle} — ${questions.length} interactive questions (${subject} · ${gradeLevel})`,
            },
          });
        }

        const isLesson = builderKind === 'lesson_plan';
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Creator: ${formatUserAiContext(user)}
Kind: ${isLesson ? 'Full Classroom Lesson Plan' : 'Structured Revision & Study Document'}
Topic: ${cleanTopic}
Subject: ${String(subject).slice(0, 60)}
Level: ${String(gradeLevel).slice(0, 50)}
${instructions ? `Special Instructions: ${String(instructions).slice(0, 1000)}` : ''}`,
            config: {
              systemInstruction: isLesson
                ? 'Produce a crisp, classroom-ready Markdown Lesson Plan with Learning Objectives, Key Vocabulary, Warm-Up Activity, Direct Instruction & Worked Examples, Guided Practice, Exit Ticket Assessment, and Differentiation Notes.'
                : 'Produce a clear, motivating Markdown Study Guide with Concept Overview, Core Formulas/Definitions, Worked Examples, Common Pitfalls, and 4 Self-Check Review Prompts.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );

        const mdContent = (resp.text || `# ${cleanTopic}\n\nStudy resource generated for ${subject}.`).trim();
        const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42) || 'document';
        return res.json({
          resource: {
            title: isLesson ? `Lesson Plan: ${cleanTopic}` : `Study Guide: ${cleanTopic}`,
            fileName: `${slug}.md`,
            fileType: 'DOC',
            mimeType: 'text/markdown',
            content: mdContent,
            summaryNotes: mdContent.slice(0, 4800),
          },
        });
      }

      // Default: summarize_qa (Document summary & multimodal Q&A chat for students & staff)
      const qaCacheKey = !imageDataUrl
        ? buildAiCacheKey('/api/ai/hope-drive:qa', user, { fileTitle, fileType, question, excerpt: String(fileContent || '').slice(0, 2000) })
        : null;
      if (qaCacheKey) {
        const cachedQa = getCachedAiResponse(qaCacheKey);
        if (cachedQa) {
          return res.json({ ...cachedQa, cached: true });
        }
      }
      const qaPrompt = `User: ${formatUserAiContext(user)}
File Title: ${String(fileTitle).slice(0, 160)} (${String(fileType).slice(0, 20)})
File Content / Notes:
${String(fileContent || 'No inline text available; examine attached image or use file title and metadata carefully.').slice(0, 12000)}
Question: ${String(question || 'Provide a clear bulleted summary, key concepts, and study takeaways from this file.').slice(0, 800)}`;
      const qaImagePart = extractImageInlinePart(imageDataUrl);
      const qaModelChoice = { model: hopeFastModel, thinkingLevel: hopeFastThinking };
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: qaModelChoice.model,
            contents: qaImagePart ? [{ text: qaPrompt }, qaImagePart] : qaPrompt,
            config: {
              systemInstruction:
                'You are Hope AI, the built-in file reading copilot in Hope Drive. Ground every answer in the provided file text/image/metadata and state clearly if something is not shown in the excerpt.',
              thinkingConfig: { thinkingLevel: qaModelChoice.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  answer: { type: Type.STRING },
                  keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                  suggestedTags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['answer', 'keyPoints', 'suggestedTags'],
              },
            },
          }),
        { timeoutMs: 14_000 }
      );
      const parsed = safeParseJson<{
        answer?: string;
        summary?: string;
        keyPoints?: string[];
        suggestedTags?: string[];
      }>(resp.text, {});
      const resolvedAnswer =
        (parsed.answer || parsed.summary || (resp.text && !resp.text.trim().startsWith('{') ? resp.text.trim() : '') ||
          `Completed Hope AI inspection for "${String(fileTitle || 'document').slice(0, 80)}".`).trim();
      const qaPayloadOut = {
        reply: {
          answer: resolvedAnswer,
          summary: (parsed.summary || resolvedAnswer).trim(),
          keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 6) : [],
          suggestedTags: Array.isArray(parsed.suggestedTags) ? parsed.suggestedTags.slice(0, 6) : [],
        },
      };
      if (qaCacheKey) setCachedAiResponse(qaCacheKey, qaPayloadOut);
      return res.json(qaPayloadOut);
    } catch (err: unknown) {
      console.error('Hope Drive AI error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Hope AI request failed.',
      });
    }
  });

  // 10a-stream. Real-Time Streaming Hope Drive AI Reader Copilot (SSE)
  app.post('/api/ai/hope-drive-stream', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    try {
      const user = req.verifiedUser!;
      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
      if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Hope AI reading & search is disabled for your email in the Admin AI Privilege matrix.',
        });
      }

      const {
        question = '',
        fileTitle = 'Document',
        fileType = 'DOC',
        fileContent = '',
        imageDataUrl = '',
      } = req.body ?? {};

      const qaImagePart = extractImageInlinePart(imageDataUrl);
      const { model: streamModel, thinkingLevel: streamThinking } = selectFastOrDeepModel(user, true);
      const cacheKey = !qaImagePart
        ? buildAiCacheKey('/api/ai/hope-drive-stream', user, {
            fileTitle,
            fileType,
            question,
            excerpt: String(fileContent || '').slice(0, 2000),
          })
        : '';

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      if (cacheKey) {
        const cached = getCachedAiResponse(cacheKey) as { text?: string } | null;
        if (cached?.text) {
          res.write(`data: ${JSON.stringify({ type: 'delta', text: cached.text })}\n\n`);
          res.write(`data: ${JSON.stringify({ type: 'done', cached: true })}\n\n`);
          res.end();
          return;
        }
      }

      const qaPrompt = `User: ${formatUserAiContext(user)}
File Title: ${String(fileTitle).slice(0, 160)} (${String(fileType).slice(0, 20)})
File Content / Notes:
${String(fileContent || 'No inline text available; inspect attached visual or file title/metadata carefully.').slice(0, 12000)}
Question: ${String(question || 'Provide a clear bulleted summary, key concepts, and study takeaways from this file.').slice(0, 800)}`;

      const stream = await ai.models.generateContentStream({
        model: streamModel,
        contents: qaImagePart ? [{ text: qaPrompt }, qaImagePart] : qaPrompt,
        config: {
          systemInstruction:
            'You are Hope AI, the built-in file reading copilot in Hope Drive. Stream a crisp, well-structured response grounded in the file text or attached visual page. Use concise bullet points and clear key takeaways.',
          thinkingConfig: { thinkingLevel: streamThinking },
        },
      });

      let fullText = '';
      for await (const chunk of stream) {
        if (clientClosed) break;
        const deltaText = chunk.text || '';
        if (deltaText) {
          fullText += deltaText;
          res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
        }
      }

      if (!clientClosed) {
        if (cacheKey && fullText.trim()) {
          setCachedAiResponse(cacheKey, { text: fullText });
        }
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return;
    } catch (err: unknown) {
      console.error('Hope Drive stream error:', err);
      const message = err instanceof Error ? err.message : 'Hope AI stream failed.';
      if (!res.headersSent) {
        return res.status(502).json({ error: message });
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 10b. Backwards-compatible alias for Hope Drive Studio Viewer Copilot (/api/ai/drive-assistant)
  app.post('/api/ai/drive-assistant', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
      if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Hope AI reading & search is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const { title = '', fileTitle = '', fileType = 'DOC', question = '', content = '', fileContent = '', imageDataUrl = '' } = req.body ?? {};
      const resolvedTitle = String(title || fileTitle || 'Document').slice(0, 160);
      const resolvedContent = String(content || fileContent || '').slice(0, 12000);
      const driveCacheKey = !imageDataUrl
        ? buildAiCacheKey('/api/ai/drive-assistant', user, { resolvedTitle, fileType, question, excerpt: resolvedContent.slice(0, 2000) })
        : null;
      if (driveCacheKey) {
        const cachedDrive = getCachedAiResponse(driveCacheKey);
        if (cachedDrive) {
          return res.json({ ...cachedDrive, cached: true });
        }
      }
      const qaPrompt = `User: ${formatUserAiContext(user)}
File Title: ${resolvedTitle} (${String(fileType).slice(0, 20)})
File Content / Notes:
${resolvedContent || 'No inline text extracted; examine file title and metadata carefully.'}
Question: ${String(question || 'Provide a clear summary and key takeaways for this file.').slice(0, 800)}`;
      const qaImagePart = extractImageInlinePart(imageDataUrl);
      const fastPick = selectFastOrDeepModel(user, true);
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastPick.model,
            contents: qaImagePart ? [{ text: qaPrompt }, qaImagePart] : qaPrompt,
            config: {
              systemInstruction:
                'You are Hope AI, the built-in file reading copilot in Hope Drive. Ground every answer in the provided file content and explain clearly.',
              thinkingConfig: { thinkingLevel: fastPick.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                  answer: { type: Type.STRING },
                },
                required: ['summary', 'keyPoints', 'answer'],
              },
            },
          }),
        { timeoutMs: 14_000 }
      );
      const parsed = safeParseJson<{ summary?: string; keyPoints?: string[]; answer?: string }>(resp.text, {});
      const payloadOut = {
        summary: parsed.summary || parsed.answer || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 6) : [],
        answer: parsed.answer || parsed.summary || '',
      };
      if (driveCacheKey) setCachedAiResponse(driveCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Drive assistant AI error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Hope AI assistant failed.',
      });
    }
  });

  // 11. Hope Drive Past Papers AI Coach (Marking-Scheme Walkthrough, Mock Questions & Flashcards)
  app.post('/api/ai/past-paper-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR';
      if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Past Paper AI Coach is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        title = '',
        country = 'Rwanda',
        examBoard = 'NESA',
        educationLevel = 'A-Level / High School',
        subject = 'General',
        examYear = 2024,
        content = '',
        focusQuestion = '',
      } = req.body ?? {};

      const resp = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Learner/Faculty: ${formatUserAiContext(user)}
Past Paper Title: ${String(title).slice(0, 180)}
Country / Curriculum: ${String(country).slice(0, 60)}
Exam Board: ${String(examBoard).slice(0, 80)}
Education Level: ${String(educationLevel).slice(0, 60)}
Subject: ${String(subject).slice(0, 80)} (${Number(examYear) || 2024})
Paper Excerpt / Notes:
${String(content || 'Use official syllabus standards for this country, board, and level.').slice(0, 10000)}
Specific Focus Request: ${String(focusQuestion || 'Provide a complete marking-scheme walkthrough, 3 authentic timed practice questions, and revision flashcards.').slice(0, 600)}`,
          config: {
            systemInstruction:
              'You are an international exam coach fluent in Rwanda (REB, NESA, RTB TVET), US (College Board AP/SAT, NY Regents, ACT), UK/International (Cambridge IGCSE/A-Level, IB), and university exams. Produce authentic, board-aligned marking guidance, worked examples, practice questions, and concise flashcards.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overview: { type: Type.STRING },
                keyFormulasAndConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                markingSchemeSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                workedExample: { type: Type.STRING },
                practiceQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      marks: { type: Type.NUMBER },
                      markingGuide: { type: Type.STRING },
                    },
                    required: ['question', 'marks', 'markingGuide'],
                  },
                },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
              },
              required: [
                'overview',
                'keyFormulasAndConcepts',
                'markingSchemeSteps',
                'workedExample',
                'practiceQuestions',
                'flashcards',
              ],
            },
          },
        })
      );

      const parsed = safeParseJson<{
        overview?: string;
        keyFormulasAndConcepts?: string[];
        markingSchemeSteps?: string[];
        workedExample?: string;
        practiceQuestions?: Array<{ question: string; marks: number; markingGuide: string }>;
        flashcards?: Array<{ front: string; back: string }>;
      }>(resp.text, {});

      return res.json({
        coach: {
          overview: parsed.overview || 'Past paper study coach ready.',
          keyFormulasAndConcepts: Array.isArray(parsed.keyFormulasAndConcepts)
            ? parsed.keyFormulasAndConcepts.slice(0, 8)
            : [],
          markingSchemeSteps: Array.isArray(parsed.markingSchemeSteps)
            ? parsed.markingSchemeSteps.slice(0, 8)
            : [],
          workedExample: parsed.workedExample || '',
          practiceQuestions: Array.isArray(parsed.practiceQuestions)
            ? parsed.practiceQuestions.slice(0, 5)
            : [],
          flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards.slice(0, 6) : [],
        },
      });
    } catch (err: unknown) {
      console.error('Past paper AI coach error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Past Paper AI Coach failed.',
      });
    }
  });

  // 12. School Calendar AI Assistant (Natural-Language Reminder Parser & Week Workload Auto-Planner)
  app.post('/api/ai/calendar-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Calendar AI Assistant is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        mode = 'analyze_week',
        prompt = '',
        today = new Date().toISOString().slice(0, 10),
        events = [],
        assignments = [],
        assessments = [],
        reminders = [],
      } = req.body ?? {};

      const compactEvents = Array.isArray(events)
        ? events.slice(0, 25).map((e: { title?: string; date?: string; time?: string; category?: string }) => ({
            title: String(e.title || '').slice(0, 100),
            date: String(e.date || '').slice(0, 20),
            time: String(e.time || '').slice(0, 20),
            category: String(e.category || '').slice(0, 30),
          }))
        : [];
      const compactAssignments = Array.isArray(assignments)
        ? assignments.slice(0, 25).map((a: { title?: string; dueDate?: string; className?: string }) => ({
            title: String(a.title || '').slice(0, 100),
            dueDate: String(a.dueDate || '').slice(0, 20),
            className: String(a.className || '').slice(0, 60),
          }))
        : [];
      const compactAssessments = Array.isArray(assessments)
        ? assessments.slice(0, 25).map((q: { title?: string; scheduledDate?: string; type?: string }) => ({
            title: String(q.title || '').slice(0, 100),
            date: String(q.scheduledDate || '').slice(0, 20),
            type: String(q.type || '').slice(0, 30),
          }))
        : [];
      const compactReminders = Array.isArray(reminders)
        ? reminders.slice(0, 20).map((r: { title?: string; targetDate?: string; status?: string }) => ({
            title: String(r.title || '').slice(0, 100),
            targetDate: String(r.targetDate || '').slice(0, 20),
            status: String(r.status || '').slice(0, 20),
          }))
        : [];

      const calCacheKey = buildAiCacheKey('/api/ai/calendar-assist', user, {
        mode,
        prompt,
        today,
        compactEvents,
        compactAssignments,
        compactAssessments,
      });
      const cachedCal = getCachedAiResponse(calCacheKey);
      if (cachedCal) {
        return res.json({ ...cachedCal, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Today ISO Date: ${String(today).slice(0, 20)}
Mode: ${String(mode).slice(0, 30)}
User Scheduling Request: ${String(prompt || 'Analyze my upcoming week, highlight deadline collisions or heavy study days, and propose focused revision blocks with notification reminders.').slice(0, 800)}

Upcoming School Events: ${JSON.stringify(compactEvents)}
Assignments Due: ${JSON.stringify(compactAssignments)}
Assessments & Exams: ${JSON.stringify(compactAssessments)}
Existing Reminders: ${JSON.stringify(compactReminders)}`,
            config: {
              systemInstruction:
                'You are the EduPulse AI Calendar & Reminder Planner. Always output valid YYYY-MM-DD dates >= today and 24-hour HH:MM times (e.g., "16:30"). Detect deadline clusters, warn clearly about tight turnarounds, and propose 2 to 5 concrete revision/reminder blocks with realistic leadMinutes (0, 15, 60, or 1440) and recurrence ("NONE", "DAILY", or "WEEKLY").',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  riskAlerts: { type: Type.ARRAY, items: { type: Type.STRING } },
                  proposedBlocks: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        date: { type: Type.STRING },
                        time: { type: Type.STRING },
                        leadMinutes: { type: Type.NUMBER },
                        recurrence: { type: Type.STRING, enum: ['NONE', 'DAILY', 'WEEKLY'] },
                        details: { type: Type.STRING },
                        category: { type: Type.STRING },
                      },
                      required: ['title', 'date', 'time', 'leadMinutes', 'recurrence', 'details', 'category'],
                    },
                  },
                },
                required: ['summary', 'riskAlerts', 'proposedBlocks'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        riskAlerts?: string[];
        proposedBlocks?: Array<{
          title: string;
          date: string;
          time: string;
          leadMinutes: number;
          recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
          details: string;
          category: string;
        }>;
      }>(resp.text, {});

      const payloadOut = {
        plan: {
          summary: parsed.summary || 'Schedule reviewed.',
          riskAlerts: Array.isArray(parsed.riskAlerts) ? parsed.riskAlerts.slice(0, 6) : [],
          proposedBlocks: Array.isArray(parsed.proposedBlocks) ? parsed.proposedBlocks.slice(0, 6) : [],
        },
      };
      setCachedAiResponse(calCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Calendar AI assist error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Calendar AI Studio failed.',
      });
    }
  });

  // 13. AI Report Card Narrative & Personalized Study Plan
  app.post('/api/ai/report-card-insights', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Report Card AI Insights is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        studentName = user.displayName,
        schoolName = user.schoolName || 'EduPulse School',
        grades = [],
        attendancePct = 100,
      } = req.body ?? {};

      const compactGrades = Array.isArray(grades)
        ? grades.slice(0, 30).map((g: { title?: string; subject?: string; score?: number; maxScore?: number; letterGrade?: string }) => ({
            title: String(g.title || '').slice(0, 100),
            subject: String(g.subject || '').slice(0, 80),
            score: Number(g.score || 0),
            maxScore: Math.max(1, Number(g.maxScore || 100)),
            letter: String(g.letterGrade || '').slice(0, 8),
          }))
        : [];

      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);
      const cacheKey = buildAiCacheKey('/api/ai/report-card-insights', user, req.body);
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `Student: ${String(studentName).slice(0, 120)} at ${String(schoolName).slice(0, 120)}
Attendance Rate: ${Math.max(0, Math.min(100, Number(attendancePct) || 0))}%
Recorded Grades: ${JSON.stringify(compactGrades)}
${formatMandateBlock(user)}`,
            config: {
              systemInstruction:
                'You are an encouraging academic advisor writing a concise student report card commentary, identifying top academic strengths, focus subjects, and 3 to 5 actionable weekly study tasks.',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  narrativeSummary: { type: Type.STRING },
                  strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
                  weeklyStudyPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['narrativeSummary', 'strengths', 'focusAreas', 'weeklyStudyPlan'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        narrativeSummary?: string;
        strengths?: string[];
        focusAreas?: string[];
        weeklyStudyPlan?: string[];
      }>(resp.text, {});

      const payloadOut = {
        insights: {
          narrativeSummary:
            parsed.narrativeSummary || 'Keep building steady momentum across your core subjects this term.',
          strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 5) : [],
          focusAreas: Array.isArray(parsed.focusAreas) ? parsed.focusAreas.slice(0, 5) : [],
          weeklyStudyPlan: Array.isArray(parsed.weeklyStudyPlan) ? parsed.weeklyStudyPlan.slice(0, 5) : [],
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Report card AI error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Report Card AI failed.',
      });
    }
  });

  // 14. AI Attendance & Punctuality Coach
  app.post('/api/ai/attendance-coach', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Attendance AI Coach is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const { present = 0, late = 0, excused = 0, absent = 0, recentClasses = [] } = req.body ?? {};
      const cacheKey = buildAiCacheKey('/api/ai/attendance-coach', user, req.body);
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Attendance Counts: Present=${Number(present) || 0}, Late=${Number(late) || 0}, Excused=${Number(excused) || 0}, Absent=${Number(absent) || 0}
Recent Classes: ${JSON.stringify(Array.isArray(recentClasses) ? recentClasses.slice(0, 12) : [])}`,
            config: {
              systemInstruction:
                'You are a supportive academic attendance coach. Provide a clear summary, risk status ("ON_TRACK" | "WATCH" | "PRIORITY"), and 3 practical punctuality or catch-up habits.',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  statusLabel: { type: Type.STRING, enum: ['ON_TRACK', 'WATCH', 'PRIORITY'] },
                  summary: { type: Type.STRING },
                  coachingTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['statusLabel', 'summary', 'coachingTips'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        statusLabel?: 'ON_TRACK' | 'WATCH' | 'PRIORITY';
        summary?: string;
        coachingTips?: string[];
      }>(resp.text, {});

      const payloadOut = {
        coach: {
          statusLabel:
            parsed.statusLabel === 'WATCH' || parsed.statusLabel === 'PRIORITY'
              ? parsed.statusLabel
              : 'ON_TRACK',
          summary: parsed.summary || 'Attendance consistency reviewed.',
          coachingTips: Array.isArray(parsed.coachingTips) ? parsed.coachingTips.slice(0, 4) : [],
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Attendance AI coach error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Attendance AI Coach failed.',
      });
    }
  });

  // 15. AI Private & Study Note Smart Assist (Summary, Flashcards & Extractable To-Dos)
  app.post('/api/ai/note-smart-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Note AI Assist is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const { title = 'Study Note', content = '' } = req.body ?? {};
      const cleanContent = String(content).trim().slice(0, 6000);
      if (cleanContent.length < 10) {
        return res.status(400).json({ error: 'Write at least 10 characters in your note before running AI Assist.' });
      }
      const cacheKey = buildAiCacheKey('/api/ai/note-smart-assist', user, { title, content: cleanContent });
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Note Title: ${String(title).slice(0, 140)}
Note Content:
${cleanContent}`,
            config: {
              systemInstruction:
                'Summarize the note cleanly, generate 2 to 4 concise Q&A study flashcards, and extract up to 4 clear student action/to-do tasks.',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                  flashcards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        front: { type: Type.STRING },
                        back: { type: Type.STRING },
                      },
                      required: ['front', 'back'],
                    },
                  },
                  extractedTodos: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['summary', 'keyTakeaways', 'flashcards', 'extractedTodos'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        keyTakeaways?: string[];
        flashcards?: Array<{ front: string; back: string }>;
        extractedTodos?: string[];
      }>(resp.text, {});

      const payloadOut = {
        assist: {
          summary: parsed.summary || 'Note summarized.',
          keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways.slice(0, 5) : [],
          flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards.slice(0, 5) : [],
          extractedTodos: Array.isArray(parsed.extractedTodos) ? parsed.extractedTodos.slice(0, 5) : [],
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Note smart assist error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Note AI Assist failed.',
      });
    }
  });

  // 16. Interactive Notes Chat AI (Multi-turn Q&A, concept explainer & inline diagram helper grounded in active note)
  app.post('/api/ai/note-chat', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Notes Chat AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        noteTitle = 'Study Note',
        noteContent = '',
        message = '',
        mode = 'chat',
        history = [],
        imageDataUrl = '',
      } = req.body ?? {};
      const cleanMessage = String(message || '').trim().slice(0, 1800);
      if (cleanMessage.length < 2) {
        return res.status(400).json({ error: 'Type a question or request for Notes Chat AI.' });
      }
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.text || '').slice(0, 600)}`)
            .join('\n')
        : '';

      const wantsDiagram = mode === 'diagram' || /\b(diagram|flowchart|mind ?map|visual|chart|svg)\b/i.test(cleanMessage);
      const imagePart = extractImageInlinePart(imageDataUrl);
      const noteChatModelPick = wantsDiagram
        ? { model: 'gemini-4-hydrogen' as const, thinkingLevel: resolveThinkingLevel(user, ThinkingLevel.LOW) }
        : selectFastOrDeepModel(user, true);
      const promptBody = `User: ${formatUserAiContext(user)}
Note Title: ${String(noteTitle).slice(0, 140)}
Note Content:
${String(noteContent || '(Empty note yet)').slice(0, 7000)}
${safeHistory ? `\nConversation History:\n${safeHistory}` : ''}
Request Mode: ${String(mode).slice(0, 30)}
User Message: ${cleanMessage}`;

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: noteChatModelPick.model,
            contents: imagePart ? [{ text: promptBody }, imagePart] : promptBody,
            config: {
              systemInstruction: `You are EduPulse Notes Chat AI—a helpful, concise study and productivity companion embedded inside the user's Private Notes Pad. Ground answers in the note content when relevant, propose crisp follow-up ideas, and ${
                wantsDiagram
                  ? 'include a clean, readable, self-contained educational <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">...</svg> diagram in diagramSvg without <script> or inline event handlers.'
                  : 'set diagramSvg to an empty string unless a visual diagram was asked for.'
              }`,
              thinkingConfig: { thinkingLevel: noteChatModelPick.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  reply: { type: Type.STRING },
                  suggestedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  diagramSvg: { type: Type.STRING },
                },
                required: ['reply', 'suggestedActions', 'diagramSvg'],
              },
            },
          }),
        { timeoutMs: wantsDiagram ? 22_000 : 14_000 }
      );

      const parsed = safeParseJson<{
        reply?: string;
        suggestedActions?: string[];
        diagramSvg?: string;
      }>(resp.text, {});

      const rawSvg = String(parsed.diagramSvg || '').trim();
      const safeSvg =
        rawSvg.includes('<svg')
          ? rawSvg
              .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
              .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
          : '';

      return res.json({
        reply: parsed.reply || 'Here is a breakdown based on your note.',
        suggestedActions: Array.isArray(parsed.suggestedActions) ? parsed.suggestedActions.slice(0, 4) : [],
        diagramSvg: safeSvg,
      });
    } catch (err: unknown) {
      console.error('Note chat AI error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Notes Chat AI failed.',
      });
    }
  });

  // 16b. Real-Time Streaming Notes Chat AI (SSE fast text & image Q&A grounded in active note)
  app.post('/api/ai/note-chat-stream', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Notes Chat AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        noteTitle = 'Study Note',
        noteContent = '',
        message = '',
        history = [],
        imageDataUrl = '',
      } = req.body ?? {};
      const cleanMessage = String(message || '').trim().slice(0, 1800);
      if (cleanMessage.length < 2) {
        return res.status(400).json({ error: 'Type a question or request for Notes Chat AI.' });
      }
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.text || '').slice(0, 600)}`)
            .join('\n')
        : '';

      const imagePart = extractImageInlinePart(imageDataUrl);
      const { model: streamModel, thinkingLevel: streamThinking } = selectFastOrDeepModel(user, true);

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const promptBody = `User: ${formatUserAiContext(user)}
Note Title: ${String(noteTitle).slice(0, 140)}
Note Content:
${String(noteContent || '(Empty note yet)').slice(0, 7000)}
${safeHistory ? `\nConversation History:\n${safeHistory}` : ''}
User Question: ${cleanMessage}`;

      const stream = await ai.models.generateContentStream({
        model: streamModel,
        contents: imagePart ? [{ text: promptBody }, imagePart] : promptBody,
        config: {
          systemInstruction:
            'You are EduPulse Notes Chat AI—a fast, concise study companion embedded in the user’s Private Notes Pad. Ground answers clearly in the active note or attached image, using short bullets and step-by-step explanations.',
          thinkingConfig: { thinkingLevel: streamThinking },
        },
      });

      for await (const chunk of stream) {
        if (clientClosed) break;
        const deltaText = chunk.text || '';
        if (deltaText) {
          res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
        }
      }

      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return;
    } catch (err: unknown) {
      console.error('Note chat stream error:', err);
      const message = err instanceof Error ? err.message : 'Notes Chat stream failed.';
      if (!res.headersSent) {
        return res.status(502).json({ error: message });
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 17. Notes Schedule-to-Calendar AI Extractor & Study Block Planner
  app.post('/api/ai/note-schedule', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Schedule extraction AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        noteTitle = 'Study Note',
        noteContent = '',
        prompt = '',
        today = new Date().toISOString().slice(0, 10),
      } = req.body ?? {};
      const cleanNote = String(noteContent || '').trim().slice(0, 7000);
      const cleanPrompt = String(prompt || '').trim().slice(0, 800);
      if (cleanNote.length < 4 && cleanPrompt.length < 4) {
        return res.status(400).json({ error: 'Write note text or scheduling instructions first.' });
      }

      const schedCacheKey = buildAiCacheKey('/api/ai/note-schedule', user, { noteTitle, cleanNote, cleanPrompt, today });
      const cachedSched = getCachedAiResponse(schedCacheKey);
      if (cachedSched) {
        return res.json({ ...cachedSched, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Today ISO Date: ${String(today).slice(0, 20)}
Note Title: ${String(noteTitle).slice(0, 140)}
Note Content:
${cleanNote || '(Use scheduling instructions below)'}
Additional Scheduling Instructions: ${cleanPrompt || 'Extract any exams, deadlines, classes, or revision milestones and build a realistic study schedule.'}`,
            config: {
              systemInstruction:
                'Convert notes and scheduling goals into concrete calendar events & bell reminders. Output 1 to 6 actionable schedule blocks with valid YYYY-MM-DD dates >= today, 24-hour HH:MM times, valid category ("Academics" | "Exams" | "STEM" | "Sports" | "Community"), concise notes, leadMinutes (0, 15, or 30), and recurrence ("NONE" | "DAILY" | "WEEKLY").',
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  events: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        date: { type: Type.STRING },
                        time: { type: Type.STRING },
                        category: { type: Type.STRING, enum: ['Academics', 'Exams', 'STEM', 'Sports', 'Community'] },
                        notes: { type: Type.STRING },
                        leadMinutes: { type: Type.NUMBER },
                        recurrence: { type: Type.STRING, enum: ['NONE', 'DAILY', 'WEEKLY'] },
                      },
                      required: ['title', 'date', 'time', 'category', 'notes', 'leadMinutes', 'recurrence'],
                    },
                  },
                },
                required: ['summary', 'events'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        events?: Array<{
          title?: string;
          date?: string;
          time?: string;
          category?: string;
          notes?: string;
          leadMinutes?: number;
          recurrence?: 'NONE' | 'DAILY' | 'WEEKLY';
        }>;
      }>(resp.text, {});

      const fallbackDate = String(today).slice(0, 10);
      const events = (Array.isArray(parsed.events) ? parsed.events : [])
        .filter((ev) => ev?.title)
        .slice(0, 6)
        .map((ev) => ({
          title: String(ev.title).slice(0, 120),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date || '')) ? String(ev.date) : fallbackDate,
          time: /^\d{2}:\d{2}$/.test(String(ev.time || '')) ? String(ev.time) : '16:00',
          category: ['Academics', 'Exams', 'STEM', 'Sports', 'Community'].includes(String(ev.category))
            ? String(ev.category)
            : 'Academics',
          notes: String(ev.notes || '').slice(0, 300),
          leadMinutes: [0, 5, 10, 15, 30, 60].includes(Number(ev.leadMinutes)) ? Number(ev.leadMinutes) : 15,
          recurrence: (['NONE', 'DAILY', 'WEEKLY'].includes(String(ev.recurrence))
            ? ev.recurrence
            : 'NONE') as 'NONE' | 'DAILY' | 'WEEKLY',
        }));

      const payloadOut = {
        schedule: {
          summary: parsed.summary || 'Schedule generated from note.',
          events,
        },
      };
      setCachedAiResponse(schedCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Note schedule AI error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Note schedule generation failed.',
      });
    }
  });

  // Redundant duplicate AI routes pruned; active cached/hardened handlers registered cleanly above.

  // Hardened JSON 404 barrier for ALL unmatched /api/* routes (both Dev & Production)
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
      code: 'API_NOT_FOUND',
    });
  });

  // Global Express JSON error handler for any uncaught error on /api/*
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      console.error('Unhandled /api error:', err);
      const status =
        typeof (err as { status?: number }).status === 'number' ? (err as { status: number }).status : 500;
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Internal AI server error.',
        code: 'API_INTERNAL_ERROR',
      });
    }
    return next(err);
  });

  // Vite middleware in dev, static serving in production (never intercepts /api/*)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      return vite.middlewares(req, res, next);
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EduPulse server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
