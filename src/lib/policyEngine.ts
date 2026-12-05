import {
  AccountKind,
  AccountStatus,
  EffectivePermissions,
  School,
  SchoolPolicyMode,
  UserProfile,
  UserRole,
} from '../types/academic';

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

export function isPersonalDomain(domain: string | null | undefined): boolean {
  const clean = (domain || '').trim().toLowerCase();
  if (!clean) return true;
  return PERSONAL_DOMAINS.has(clean);
}

export function isTrustedInstitutionalDomain(
  domain: string | null | undefined,
  schools: School[] = []
): boolean {
  const clean = (domain || '').trim().toLowerCase();
  if (!clean || PERSONAL_DOMAINS.has(clean)) return false;

  const matchesSchoolAllowlist = schools.some((s) => {
    if (s.status === 'ARCHIVED') return false;
    const domains = new Set<string>(
      [s.domain || '', ...(s.verifiedDomains || []), ...(s.trustedDomains || [])]
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean)
    );
    return domains.has(clean) || Array.from(domains).some((d) => clean.endsWith(`.${d}`));
  });
  if (matchesSchoolAllowlist) return true;

  if (
    clean.endsWith('.edu') ||
    /\.edu\.[a-z]{2,}$/.test(clean) ||
    /\.ac\.[a-z]{2,}$/.test(clean) ||
    /\.sch\.[a-z]{2,}$/.test(clean) ||
    /\.k12\.[a-z]{2,}\.us$/.test(clean) ||
    clean.endsWith('.org')
  ) {
    return true;
  }
  return false;
}

export interface DetectedAccountIdentity {
  authProvider: string;
  accountKind: AccountKind;
  orgDomain: string;
  isManagedOrg: boolean;
}

export function detectAccountIdentity(input: {
  email?: string | null;
  providerIds?: string[];
  hostedDomainClaim?: string | null;
  tenantIdClaim?: string | null;
  fallbackProvider?: string;
  fallbackAccountKind?: AccountKind;
  fallbackOrgDomain?: string;
}): DetectedAccountIdentity {
  const email = (input.email || '').trim().toLowerCase();
  const emailDomain = email.includes('@') ? email.split('@')[1] : '';
  const providers = (input.providerIds || []).map((p) => p.toLowerCase());
  const hd = (input.hostedDomainClaim || '').trim().toLowerCase();
  const tenantId = (input.tenantIdClaim || '').trim();

  let authProvider = input.fallbackProvider || 'google.com';
  if (providers.includes('microsoft.com')) {
    authProvider = 'microsoft.com';
  } else if (providers.includes('google.com')) {
    authProvider = 'google.com';
  }

  const orgDomain = hd || input.fallbackOrgDomain || emailDomain || 'edupulse.edu';
  const isPersonal = PERSONAL_DOMAINS.has(orgDomain);

  let accountKind: AccountKind = input.fallbackAccountKind || 'PERSONAL_VERIFIED';
  if (authProvider === 'microsoft.com') {
    accountKind = tenantId || !isPersonal ? 'MICROSOFT_ENTRA_ORG' : 'PERSONAL_VERIFIED';
  } else if (hd || !isPersonal) {
    accountKind = 'GOOGLE_WORKSPACE_ORG';
  } else {
    accountKind = 'PERSONAL_VERIFIED';
  }

  return {
    authProvider,
    accountKind,
    orgDomain,
    isManagedOrg: accountKind !== 'PERSONAL_VERIFIED',
  };
}

export function matchSchoolPolicy(
  orgDomain: string,
  schools: School[],
  preferredSchoolId?: string,
  allowFallback = true
): School | null {
  const cleanDomain = orgDomain.trim().toLowerCase();
  if (preferredSchoolId) {
    const direct = schools.find((s) => s.id === preferredSchoolId && s.status !== 'ARCHIVED');
    if (direct) return direct;
  }
  if (cleanDomain) {
    const byDomain = schools.find((s) => {
      if (s.status === 'ARCHIVED') return false;
      const domains = [s.domain || '', ...(s.verifiedDomains || []), ...(s.trustedDomains || [])]
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      return domains.includes(cleanDomain) || domains.some((d) => cleanDomain.endsWith(`.${d}`));
    });
    if (byDomain) return byDomain;
  }
  if (!allowFallback) return null;
  return schools.find((s) => s.status === 'ACTIVE') || schools[0] || null;
}

export function evaluateAccessPolicy(
  user: UserProfile,
  schools: School[],
  overrides?: {
    simulatedRole?: UserRole;
    simulatedStatus?: AccountStatus;
    simulatedPolicyMode?: SchoolPolicyMode;
  }
): EffectivePermissions {
  const identity = detectAccountIdentity({
    email: user.email,
    fallbackProvider: user.authProvider,
    fallbackAccountKind: user.accountKind,
    fallbackOrgDomain: user.orgDomain,
  });

  const matchedSchool = matchSchoolPolicy(identity.orgDomain, schools, user.policyMatchedSchoolId || user.schoolId);
  const effectiveRole = overrides?.simulatedRole || user.role;
  const effectiveStatus = overrides?.simulatedStatus || user.status;
  const policyMode: SchoolPolicyMode =
    overrides?.simulatedPolicyMode ||
    matchedSchool?.policyMode ||
    (identity.isManagedOrg ? 'ORG_WORKSPACE_TIERED' : 'ALWAYS_ACTIVE_FULL');

  const isActive = effectiveStatus === 'ACTIVE';
  const isStaff = effectiveRole === 'TEACHER' || effectiveRole === 'ADMINISTRATOR';
  const isAdmin = effectiveRole === 'ADMINISTRATOR';

  const schoolAllowsAi = matchedSchool?.allowAiStudio !== false;
  const schoolAllowsWorkspace = matchedSchool?.allowWorkspaceSync !== false;
  const schoolAllowsRestricted =
    matchedSchool?.allowRestrictedScopes !== undefined
      ? matchedSchool.allowRestrictedScopes
      : policyMode !== 'RESTRICTED_EXTERNAL_COMMS';

  const allowExternalMessaging =
    matchedSchool?.allowExternalMessaging !== undefined
      ? matchedSchool.allowExternalMessaging
      : policyMode !== 'RESTRICTED_EXTERNAL_COMMS';
  const allowCrossSchoolSharing = matchedSchool?.allowCrossSchoolSharing !== false;
  const guardianConsentRequired = Boolean(matchedSchool?.guardianConsentRequired);

  const trustedDomainMatched =
    Boolean(user.trustedDomainMatched) ||
    isTrustedInstitutionalDomain(identity.orgDomain, schools) ||
    (matchedSchool !== null &&
      matchedSchool.autoTrustVerified !== false &&
      [matchedSchool.domain || '', ...(matchedSchool.verifiedDomains || []), ...(matchedSchool.trustedDomains || [])]
        .map((d) => d.trim().toLowerCase())
        .includes(identity.orgDomain));

  const restrictions: string[] = [];

  if (!isActive) {
    restrictions.push(
      `Account status is ${effectiveStatus}: interactive campus workflows, AI Studio, and Workspace sync are locked until ACTIVE.`
    );
  }
  if (!schoolAllowsAi) {
    restrictions.push(`School policy (${matchedSchool?.name || identity.orgDomain}) disables Gemini AI Studio.`);
  }
  if (!schoolAllowsWorkspace) {
    restrictions.push(`School policy (${matchedSchool?.name || identity.orgDomain}) disables Google Workspace OAuth sync.`);
  }
  if (policyMode === 'RESTRICTED_EXTERNAL_COMMS' || !schoolAllowsRestricted || !allowExternalMessaging) {
    restrictions.push(
      'Organization policy limits external restricted scopes (Gmail send/read & Google Chat); least-privilege Drive/Docs/Forms/Calendar/Classroom remain enabled.'
    );
  }
  if (!allowCrossSchoolSharing) {
    restrictions.push(
      `Private campus policy (${matchedSchool?.name || 'Campus'}) keeps resources and leaderboards isolated inside this institution.`
    );
  }
  if (guardianConsentRequired && effectiveRole === 'STUDENT') {
    restrictions.push(
      `Regional privacy framework (${matchedSchool?.privacyFramework || 'GLOBAL_STANDARD'}) requires verified guardian consent on file.`
    );
  }
  if (effectiveRole === 'STUDENT') {
    restrictions.push('Student status scopes access to personal StudyFlow, assigned coursework, and Socratic AI integrity mode.');
  }

  const canAccessPortal = isActive;
  const canUseAiStudio = isActive && schoolAllowsAi;
  const canUseTeacherAi = canUseAiStudio && isStaff;
  const canUseAdminAi = canUseAiStudio && isAdmin;
  const canRunMultiWorkflows = isActive;
  const canBatchGradeAndNotify = isActive && isStaff;
  const canConnectWorkspaceTier1 =
    isActive && schoolAllowsWorkspace && identity.authProvider !== 'microsoft.com_only';
  const canConnectWorkspaceTier2 =
    canConnectWorkspaceTier1 &&
    policyMode !== 'RESTRICTED_EXTERNAL_COMMS' &&
    schoolAllowsRestricted &&
    allowExternalMessaging;
  const canManagePolicies = isActive && isAdmin;
  const trustedSyncEligible =
    canConnectWorkspaceTier1 &&
    (trustedDomainMatched || matchedSchool?.trustedSyncEnabled !== false);

  const kindLabel =
    identity.accountKind === 'MICROSOFT_ENTRA_ORG'
      ? `Microsoft Campus (${identity.orgDomain})`
      : identity.accountKind === 'GOOGLE_WORKSPACE_ORG'
      ? `School Account (${identity.orgDomain})`
      : `Personal Account (${identity.orgDomain})`;

  const policySummary = isActive
    ? `${kindLabel}${matchedSchool ? ` · ${matchedSchool.name}` : ''}`
    : `${kindLabel} · Status ${effectiveStatus}`;

  return {
    effectiveRole,
    effectiveStatus,
    accountKind: identity.accountKind,
    authProvider: identity.authProvider,
    orgDomain: identity.orgDomain,
    isManagedOrg: identity.isManagedOrg,
    matchedSchool,
    policyMode,
    canAccessPortal,
    canUseAiStudio,
    canUseTeacherAi,
    canUseAdminAi,
    canRunMultiWorkflows,
    canBatchGradeAndNotify,
    canConnectWorkspaceTier1,
    canConnectWorkspaceTier2,
    canManagePolicies,
    trustedDomainMatched,
    trustedSyncEligible,
    allowExternalMessaging,
    allowCrossSchoolSharing,
    guardianConsentRequired,
    restrictions,
    policySummary,
  };
}

export function isStudentDomainLocked(
  user: Pick<UserProfile, 'role' | 'orgDomain' | 'email' | 'externalOrgVerified' | 'schoolId'> | null | undefined,
  permissions?: Pick<EffectivePermissions, 'orgDomain'> | null
): boolean {
  if (!user || user.role !== 'STUDENT') return false;
  const domain =
    permissions?.orgDomain ||
    user.orgDomain ||
    (user.email && user.email.includes('@') ? user.email.split('@')[1] : '');
  return Boolean(user.externalOrgVerified) && !isPersonalDomain(domain) && Boolean(user.schoolId);
}

const CONFIDENTIAL_OPTIONAL_EMAIL_HASHES = new Set([
  'e8ff115802d7b67dbd2b36937604bdf8d1ce85ad5d70d30d0c57f701f9d5a7b9',
  '63e733ac9ed1bb63b160201694bfcf63a86e673644da63e340a47441edbdda7a',
]);

export function isInstitutionalOrgExtension(domain: string | null | undefined): boolean {
  const clean = (domain || '').trim().toLowerCase();
  if (!clean || PERSONAL_DOMAINS.has(clean)) return false;
  return (
    clean.endsWith('.edu') ||
    clean.endsWith('.org') ||
    /\.edu\.[a-z]{2,}$/.test(clean) ||
    /\.ac\.[a-z]{2,}$/.test(clean) ||
    /\.k12\.[a-z]{2,}\.us$/.test(clean)
  );
}

export async function isConfidentialOptionalEmail(email?: string | null): Promise<boolean> {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  try {
    const digest = await sha256Hex(clean);
    return CONFIDENTIAL_OPTIONAL_EMAIL_HASHES.has(digest);
  } catch {
    return false;
  }
}

export function requiresHomeSchoolLinkGate(
  user: Pick<UserProfile, 'role' | 'orgDomain' | 'email' | 'schoolAccountVerified'> | null | undefined,
  isAuthorizedTest = false
): boolean {
  if (!user) return false;
  if (user.role === 'ADMINISTRATOR' || isAuthorizedTest) return false;
  const domain =
    user.orgDomain ||
    (user.email && user.email.includes('@') ? user.email.split('@')[1] : '');
  if (user.role === 'TEACHER' && isInstitutionalOrgExtension(domain)) {
    return false;
  }
  return isPersonalDomain(domain) && user.schoolAccountVerified !== true;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeSchoolJoinCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function generateRandomJoinCode(schoolCode = 'EDU'): string {
  const prefix = (schoolCode || 'EDU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'EDU';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  const part1 = Array.from(arr.slice(0, 4))
    .map((n) => chars[n % chars.length])
    .join('');
  const part2 = Array.from(arr.slice(4, 8))
    .map((n) => chars[n % chars.length])
    .join('');
  return `${prefix}-${part1}-${part2}`;
}


