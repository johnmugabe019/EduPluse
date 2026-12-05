import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Filter,
  Globe,
  KeyRound,
  Languages,
  Lock,
  Mail,
  MapPin,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { BrandLogo, getSchoolLogoUrl, resolveSchoolLogo } from '../../lib/branding';
import { callServerAI, connectWorkspaceScopes } from '../../lib/firebase';
import {
  addPartnerSchoolFromDirectory,
  connectToSchoolWithPolicy,
  createOrJoinDetectedSchoolWorkspace,
  deletePartnerSchoolWithCleanup,
  lookupSchoolJoinCode,
  markPrivateCampusJoinRequestJoined,
  recordSchoolConnectionOutreach,
  submitPrivateCampusJoinRequest,
  submitSchoolConnectionRequest,
  verifyAndJoinSchoolByCode,
  verifyApplicantPrivateCampusOtp,
} from '../../lib/firestoreService';
import { ModuleContextProps } from '../../lib/roleTheme';
import { sendGmailMessage } from '../../lib/workspace';
import {
  DetectedDomainInstitution,
  EffectivePermissions,
  GlobalSchoolCrawlReport,
  GlobalSchoolResult,
  PartnershipOutreachMethod,
  PrivateCampusJoinRequest,
  School,
  SchoolConnectionRequest,
  SchoolJoinCodeRecord,
  SchoolVerificationMethod,
  SchoolVisibilityMode,
} from '../../types/academic';
import { isPersonalDomain } from '../../lib/policyEngine';
import { GlobalSchoolsMap, MapSearchAreaPayload } from '../GlobalSchoolsMap';
import {
  IllustratedEmptyState,
  SkeletonCardGrid,
} from '../MemphisIllustration';

interface GlobalSchoolsViewProps extends ModuleContextProps {
  schools: School[];
  permissions: EffectivePermissions;
  connectionRequests: SchoolConnectionRequest[];
  privateCampusRequests?: PrivateCampusJoinRequest[];
}

type DirectoryTypeFilter = 'all' | 'public_national' | 'private_international' | 'university' | 'partners';

const COUNTRY_PRESETS = [
  { label: 'All Countries', value: '' },
  { label: 'Rwanda (RW)', value: 'RW' },
  { label: 'Kenya (KE)', value: 'KE' },
  { label: 'Uganda (UG)', value: 'UG' },
  { label: 'United Kingdom (GB)', value: 'GB' },
  { label: 'United States (US)', value: 'US' },
  { label: 'Canada (CA)', value: 'CA' },
  { label: 'India (IN)', value: 'IN' },
  { label: 'France (FR)', value: 'FR' },
  { label: 'Germany (DE)', value: 'DE' },
  { label: 'Japan (JP)', value: 'JP' },
  { label: 'Brazil (BR)', value: 'BR' },
];

function formatFrameworkLabel(val?: string): string {
  switch (val) {
    case 'RWANDA_DPL':
      return 'Rwanda DPL';
    case 'GDPR_K':
      return 'EU / UK GDPR-K';
    case 'PIPEDA':
      return 'Canada PIPEDA';
    case 'AUSTRALIA_APP':
      return 'Australia APPs';
    case 'FERPA / COPPA':
      return 'US FERPA / COPPA';
    case 'GLOBAL_STANDARD':
    default:
      return 'Global Standard';
  }
}

function formatVerificationLabel(val?: string): string {
  switch (val) {
    case 'DOMAIN_SSO':
      return 'Domain SSO';
    case 'PRIVATE_JOIN_CODE':
      return 'Private Join Code';
    case 'DOMAIN_AND_JOIN_CODE':
      return 'Domain SSO + Join Code';
    case 'ADMIN_ASSIGNED':
      return 'Admin Verified';
    case 'SELF_SELECTED':
      return 'Campus Selection';
    default:
      return 'Verified Affiliation';
  }
}

function formatPolicyModeLabel(val?: string): string {
  switch (val) {
    case 'ALWAYS_ACTIVE_FULL':
      return 'Full Campus Access';
    case 'ORG_WORKSPACE_TIERED':
      return 'Organization Tiered Access';
    case 'RESTRICTED_EXTERNAL_COMMS':
      return 'Internal Campus Only';
    default:
      return 'Standard Campus Policy';
  }
}

function formatDirectorySource(source?: string): string {
  switch (source) {
    case 'GOOGLE_PLACES':
      return 'Google Maps';
    case 'OPENSTREETMAP':
      return 'OpenStreetMap';
    case 'CURATED_DIRECTORY':
      return 'National & Local Registry';
    case 'HIPOLABS_GLOBAL':
      return 'Global Higher Ed';
    case 'OPENALEX':
      return 'Academic Registry';
    default:
      return 'Global Directory';
  }
}

function formatInstitutionTypeLabel(val?: string): string {
  if (!val) return 'School';
  return val
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatOutreachLabel(val?: string): string {
  switch (val) {
    case 'GMAIL_API':
      return 'Sent via Gmail';
    case 'MAILTO_DRAFT':
      return 'Email Draft';
    case 'COPIED_INVITE':
      return 'Copied Invite';
    default:
      return 'Logged Internally';
  }
}

function formatRequestStatusLabel(val?: string): string {
  switch (val) {
    case 'APPROVED':
      return 'Approved';
    case 'REJECTED':
      return 'Declined';
    case 'IN_REVIEW':
      return 'In Review';
    case 'PENDING_ADMIN_OTP':
      return 'Awaiting Verification Code';
    case 'OTP_SENT':
      return 'Code Sent';
    case 'GMAIL_VERIFIED':
      return 'Email Verified';
    case 'CONNECT_CODE_SENT':
      return 'Connect Code Sent';
    case 'JOINED':
      return 'Joined';
    case 'DECLINED':
      return 'Declined';
    default:
      return 'Pending';
  }
}

function buildPartnershipInvitationText(input: {
  schoolName: string;
  country: string;
  city: string;
  privacyFramework: string;
  visibilityMode: SchoolVisibilityMode;
  verificationMethod: SchoolVerificationMethod;
  requesterName: string;
  requesterEmail: string;
  rationale: string;
  policySummary: string;
}) {
  return [
    `Dear Partnership & Academic Leadership Team at ${input.schoolName},`,
    '',
    `${input.requesterName} (${input.requesterEmail}) would like to invite ${input.schoolName} (${[input.city, input.country]
      .filter(Boolean)
      .join(', ') || 'Global'}) to join the EduPulse Inter-School Academic Network.`,
    '',
    'Proposed Institutional Setup & Safeguards:',
    `- Visibility Mode: ${input.visibilityMode}`,
    `- Verification Method: ${input.verificationMethod}`,
    `- Regional Privacy Framework: ${input.privacyFramework}`,
    `- Policy Summary: ${input.policySummary}`,
    '',
    `Partnership Purpose: ${input.rationale}`,
    '',
    'Please reply to confirm your authorized institutional domain, preferred policy controls, or private campus setup.',
    '',
    'Warm regards,',
    `${input.requesterName} via EduPulse Inter-School Network`,
  ].join('\n');
}

export const GlobalSchoolsView: React.FC<GlobalSchoolsViewProps> = ({
  user,
  palette,
  notify,
  askConfirm,
  schools,
  permissions,
  connectionRequests,
  privateCampusRequests = [],
}) => {
  const isAdmin = user.role === 'ADMINISTRATOR';
  const [queryText, setQueryText] = useState('');
  const [areaQuery, setAreaQuery] = useState('');
  const [areaRadius, setAreaRadius] = useState(15000);
  const [areaCenter, setAreaCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [areaLabel, setAreaLabel] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<DirectoryTypeFilter>('all');
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [globalResults, setGlobalResults] = useState<GlobalSchoolResult[]>([]);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [searchWarning, setSearchWarning] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedMapSchool, setSelectedMapSchool] = useState<GlobalSchoolResult | null>(null);
  const [searchingArea, setSearchingArea] = useState(false);

  // Live Institutional Website / Portal Crawler modal
  const [crawlTargetSchool, setCrawlTargetSchool] = useState<GlobalSchoolResult | null>(null);
  const [crawlingPortal, setCrawlingPortal] = useState(false);
  const [crawlError, setCrawlError] = useState<string | null>(null);
  const [crawlReport, setCrawlReport] = useState<GlobalSchoolCrawlReport | null>(null);

  // AI Policy Translator & School Rule Assistant modal
  const [policyAiTarget, setPolicyAiTarget] = useState<{
    schoolName: string;
    privacyFramework: string;
    policySummary: string;
    allowAiStudio: boolean;
    allowExternalMessaging: boolean;
    allowCrossSchoolSharing: boolean;
    guardianConsentRequired: boolean;
  } | null>(null);
  const [policyAiLang, setPolicyAiLang] = useState('English');
  const [policyAiQuestion, setPolicyAiQuestion] = useState('');
  const [policyAiLoading, setPolicyAiLoading] = useState(false);
  const [policyAiResult, setPolicyAiResult] = useState<{
    translatedSummary: string;
    keyRules: string[];
    answer: string;
  } | null>(null);

  // Private Join Code & Manual Gmail Verification flow
  const [privatePortalTab, setPrivatePortalTab] = useState<'code' | 'verify'>('code');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [matchedCodePreview, setMatchedCodePreview] = useState<{
    record: SchoolJoinCodeRecord;
    school: School | null;
  } | null>(null);
  const [codePolicyAgreed, setCodePolicyAgreed] = useState(false);
  const [joiningByCode, setJoiningByCode] = useState(false);

  const [pvSchoolId, setPvSchoolId] = useState<string>('');
  const [pvCustomCampusName, setPvCustomCampusName] = useState('');
  const [pvEmail, setPvEmail] = useState(user.email || '');
  const [pvRole, setPvRole] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [pvRationale, setPvRationale] = useState('');
  const [pvSubmitting, setPvSubmitting] = useState(false);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [verifyingOtpId, setVerifyingOtpId] = useState<string | null>(null);

  // Direct partner school connection modal
  const [connectTarget, setConnectTarget] = useState<School | null>(null);
  const [connectAgreed, setConnectAgreed] = useState(false);
  const [connectingDirect, setConnectingDirect] = useState(false);

  // Global School Connection, Policy & Real-Time Email Outreach Modal
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [reqSchoolName, setReqSchoolName] = useState('');
  const [reqCountry, setReqCountry] = useState('');
  const [reqCity, setReqCity] = useState('');
  const [reqDomain, setReqDomain] = useState('');
  const [reqContactEmail, setReqContactEmail] = useState('');
  const [reqType, setReqType] = useState('school');
  const [reqSource, setReqSource] = useState<
    | 'OPENALEX'
    | 'HIPOLABS'
    | 'GOOGLE_PLACES'
    | 'OPENSTREETMAP'
    | 'CURATED_DIRECTORY'
    | 'EDUPULSE_PARTNER'
    | 'MANUAL'
  >('MANUAL');
  const [reqExternalId, setReqExternalId] = useState('');
  const [reqVisibility, setReqVisibility] = useState<SchoolVisibilityMode>('PUBLIC_PARTNER');
  const [reqVerification, setReqVerification] = useState<SchoolVerificationMethod>('DOMAIN_AND_JOIN_CODE');
  const [reqPrivacy, setReqPrivacy] = useState('GLOBAL_STANDARD');
  const [reqGuardianConsent, setReqGuardianConsent] = useState(true);
  const [reqAllowAi, setReqAllowAi] = useState(true);
  const [reqAllowExtMsg, setReqAllowExtMsg] = useState(false);
  const [reqAllowCrossShare, setReqAllowCrossShare] = useState(false);
  const [reqDefaultRole, setReqDefaultRole] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [reqPolicyText, setReqPolicyText] = useState('');
  const [reqRationale, setReqRationale] = useState('');
  const [reqOutreachMode, setReqOutreachMode] = useState<PartnershipOutreachMethod>('GMAIL_API');
  const [reqOutreachSubject, setReqOutreachSubject] = useState('');
  const [reqPolicyAgreed, setReqPolicyAgreed] = useState(false);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [outreachBusyId, setOutreachBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Institutional (.edu / .org / school domain) Auto-Detector & Workspace Joiner
  const [orgDetectInput, setOrgDetectInput] = useState(user.orgDomain || user.email || '');
  const [detectingOrg, setDetectingOrg] = useState(false);
  const [detectedOrg, setDetectedOrg] = useState<DetectedDomainInstitution | null>(null);
  const [detectedOrgAgreed, setDetectedOrgAgreed] = useState(false);
  const [joiningDetectedOrg, setJoiningDetectedOrg] = useState(false);
  const [addingDirectoryId, setAddingDirectoryId] = useState<string | null>(null);
  const [removingSchoolId, setRemovingSchoolId] = useState<string | null>(null);

  const visiblePartnerSchools = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const cf = countryFilter.trim().toLowerCase();
    return schools
      .filter((s) => {
        if (s.status === 'ARCHIVED') return false;
        const vis = s.visibilityMode || 'PUBLIC_PARTNER';
        if (user.role === 'ADMINISTRATOR') return true;
        if (user.schoolId === s.id || user.policyMatchedSchoolId === s.id) return true;
        if (vis === 'UNLISTED_INVITE_ONLY') return false;
        if (vis === 'PRIVATE_PORTAL') {
          const dom = (user.orgDomain || '').toLowerCase();
          return (
            Boolean(dom) &&
            ((s.domain || '').toLowerCase() === dom ||
              (s.verifiedDomains || []).some((d) => d.toLowerCase() === dom))
          );
        }
        return true;
      })
      .filter((s) => {
        if (cf) {
          const countryMatch =
            (s.country || '').toLowerCase().includes(cf) ||
            (cf === 'rw' && (s.country || '').toLowerCase() === 'rwanda');
          if (!countryMatch) return false;
        }
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.city || '').toLowerCase().includes(q) ||
          (s.country || '').toLowerCase().includes(q) ||
          (s.domain || '').toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q)
        );
      });
  }, [schools, user.role, user.schoolId, user.policyMatchedSchoolId, user.orgDomain, queryText, countryFilter]);

  const runLiveGlobalSearch = async (
    qRaw: string,
    countryRaw: string,
    tFilter: DirectoryTypeFilter,
    signal?: AbortSignal,
    areaCoords?: MapSearchAreaPayload,
    areaRaw = areaQuery,
    targetPage = 1,
    append = false
  ) => {
    const q = qRaw.trim();
    const areaTrim = areaRaw.trim();
    const countryTrim = countryRaw.trim();
    if (
      tFilter === 'partners' ||
      (q.length < 2 && areaTrim.length < 2 && !countryTrim && !areaCoords)
    ) {
      setGlobalResults([]);
      setPage(1);
      setTotalCount(0);
      setHasMore(false);
      setHasSearched(false);
      setSearchWarning(null);
      setSearching(false);
      setLoadingMore(false);
      setSearchingArea(false);
      return;
    }

    if (areaCoords || areaTrim.length >= 2) {
      setSearchingArea(true);
    }
    if (append) {
      setLoadingMore(true);
    } else {
      setSearching(true);
    }
    setSearchWarning(null);
    try {
      const params = new URLSearchParams({
        type: tFilter,
        page: String(targetPage),
        pageSize: '40',
      });
      if (q) params.set('q', q);
      if (areaTrim.length >= 2) {
        params.set('area', areaTrim);
        params.set('radius', String(areaRadius));
      }
      if (countryTrim) params.set('country', countryTrim);
      if (areaCoords) {
        params.set('lat', String(areaCoords.lat));
        params.set('lng', String(areaCoords.lng));
        params.set('radius', String(areaCoords.radius));
        if (areaCoords.bounds) {
          params.set('south', String(areaCoords.bounds.south));
          params.set('west', String(areaCoords.bounds.west));
          params.set('north', String(areaCoords.bounds.north));
          params.set('east', String(areaCoords.bounds.east));
        }
      }
      const res = await fetch(`/api/schools/search?${params.toString()}`, { signal });
      const json = (await res.json()) as {
        results?: GlobalSchoolResult[];
        totalCount?: number;
        page?: number;
        hasMore?: boolean;
        warning?: string;
        areaCenter?: { lat: number; lng: number };
        areaLabel?: string;
        quotaExceeded?: boolean;
      };
      if (signal?.aborted) return;
      if (json.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (json.areaCenter) {
        setAreaCenter(json.areaCenter);
      }
      if (json.areaLabel) {
        setAreaLabel(json.areaLabel);
      }
      const incoming = Array.isArray(json.results) ? json.results : [];
      if (append) {
        setGlobalResults((prev) => {
          const map = new Map<string, GlobalSchoolResult>();
          prev.forEach((item) => map.set(item.externalId || `${item.name}_${item.country}`, item));
          incoming.forEach((item) => map.set(item.externalId || `${item.name}_${item.country}`, item));
          return Array.from(map.values());
        });
      } else {
        setGlobalResults(incoming);
      }
      setPage(typeof json.page === 'number' ? json.page : targetPage);
      setTotalCount(typeof json.totalCount === 'number' ? json.totalCount : incoming.length);
      setHasMore(Boolean(json.hasMore));
      setSearchWarning(json.warning || null);
      setHasSearched(true);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setSearchWarning('Could not reach worldwide school search service right now.');
      if (!append) {
        setGlobalResults([]);
        setTotalCount(0);
        setHasMore(false);
      }
      setHasSearched(true);
    } finally {
      if (!signal?.aborted) {
        setSearching(false);
        setLoadingMore(false);
        setSearchingArea(false);
      }
    }
  };

  // Debounced instant live search (350ms) across worldwide directories
  useEffect(() => {
    const q = queryText.trim();
    const areaTrim = areaQuery.trim();
    if ((q.length < 2 && areaTrim.length < 2 && !countryFilter.trim()) || typeFilter === 'partners') {
      setGlobalResults([]);
      setPage(1);
      setTotalCount(0);
      setHasMore(false);
      setHasSearched(false);
      setSearchWarning(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void runLiveGlobalSearch(q, countryFilter, typeFilter, controller.signal, undefined, areaTrim, 1, false);
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [queryText, areaQuery, areaRadius, countryFilter, typeFilter]);

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLiveGlobalSearch(queryText, countryFilter, typeFilter, undefined, undefined, areaQuery, 1, false);
  };

  const handleCrawlSchool = async (school: GlobalSchoolResult) => {
    setCrawlTargetSchool(school);
    setCrawlReport(null);
    setCrawlError(null);
    setCrawlingPortal(true);
    try {
      const data = await callServerAI<{ report: GlobalSchoolCrawlReport }>('/api/schools/crawl', {
        schoolName: school.name,
        url: school.homepageUrl || '',
        domain: school.domain || '',
      });
      setCrawlReport(data.report);
    } catch (err: unknown) {
      setCrawlError(err instanceof Error ? err.message : 'Unable to crawl public school portal.');
    } finally {
      setCrawlingPortal(false);
    }
  };

  const openPolicyAssistant = (target: {
    schoolName: string;
    privacyFramework: string;
    policySummary: string;
    allowAiStudio: boolean;
    allowExternalMessaging: boolean;
    allowCrossSchoolSharing: boolean;
    guardianConsentRequired: boolean;
  }) => {
    setPolicyAiTarget(target);
    setPolicyAiResult(null);
    setPolicyAiQuestion('');
  };

  const handleRunPolicyAssist = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!policyAiTarget) return;
    setPolicyAiLoading(true);
    try {
      const res = await callServerAI<{
        assistance: { translatedSummary: string; keyRules: string[]; answer: string };
      }>('/api/ai/policy-assist', {
        ...policyAiTarget,
        targetLanguage: policyAiLang,
        question: policyAiQuestion.trim() || undefined,
      });
      setPolicyAiResult(res.assistance);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to run AI Policy Assistant.', 'error');
    } finally {
      setPolicyAiLoading(false);
    }
  };

  const openRequestFromGlobal = (item?: GlobalSchoolResult) => {
    if (item) {
      const defaultEmail = item.suggestedContactEmail || (item.domain ? `partnerships@${item.domain}` : '');
      setReqSchoolName(item.name);
      setReqCountry(item.country || '');
      setReqCity(item.city || '');
      setReqDomain(item.domain || '');
      setReqContactEmail(defaultEmail);
      setReqType(item.institutionType || 'education');
      setReqSource(
        item.source === 'GOOGLE_PLACES'
          ? 'GOOGLE_PLACES'
          : item.source === 'OPENSTREETMAP'
          ? 'OPENSTREETMAP'
          : item.source === 'CURATED_DIRECTORY'
          ? 'CURATED_DIRECTORY'
          : item.source === 'HIPOLABS_GLOBAL'
          ? 'HIPOLABS'
          : 'OPENALEX'
      );
      setReqExternalId(item.externalId || '');
      setReqPrivacy(item.recommendedPrivacyFramework || 'GLOBAL_STANDARD');
      setReqPolicyText(
        `${item.name} requires members to comply with ${item.recommendedPrivacyFramework || 'GLOBAL_STANDARD'} learner privacy safeguards, verified campus identity, and institutional AI integrity guidelines.`
      );
      setReqOutreachSubject(`EduPulse Inter-School Partnership Invitation — ${item.name}`);
    } else {
      const nameGuess = queryText.trim();
      setReqSchoolName(nameGuess);
      setReqCountry('');
      setReqCity('');
      setReqDomain('');
      setReqContactEmail('');
      setReqType('secondary_school');
      setReqSource('MANUAL');
      setReqExternalId('');
      setReqPrivacy('GLOBAL_STANDARD');
      setReqPolicyText(
        'Members agree to uphold student privacy protections, verifiable campus conduct, and responsible AI learning rules.'
      );
      setReqOutreachSubject(`EduPulse Inter-School Partnership Invitation${nameGuess ? ` — ${nameGuess}` : ''}`);
    }
    setReqVisibility('PUBLIC_PARTNER');
    setReqVerification('DOMAIN_AND_JOIN_CODE');
    setReqGuardianConsent(true);
    setReqAllowAi(true);
    setReqAllowExtMsg(false);
    setReqAllowCrossShare(false);
    setReqDefaultRole('STUDENT');
    setReqRationale('');
    setReqOutreachMode(permissions.canConnectWorkspaceTier2 ? 'GMAIL_API' : 'MAILTO_DRAFT');
    setReqPolicyAgreed(false);
    setRequestModalOpen(true);
  };

  const handleLookupCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyingCode(true);
    setMatchedCodePreview(null);
    setCodePolicyAgreed(false);
    try {
      const found = await lookupSchoolJoinCode(joinCodeInput);
      setMatchedCodePreview({ record: found.record, school: found.school });
      notify(`Verified private code for ${found.record.schoolName}. Review policy to join.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to verify join code.', 'error');
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleCompleteJoinByCode = async () => {
    if (!matchedCodePreview) return;
    setJoiningByCode(true);
    try {
      const res = await verifyAndJoinSchoolByCode(user, joinCodeInput, codePolicyAgreed);
      const matchingSent = privateCampusRequests.filter(
        (r) =>
          r.applicantUid === user.uid &&
          r.status === 'CONNECT_CODE_SENT' &&
          (r.schoolId === res.schoolId ||
            r.schoolName.toLowerCase() === res.schoolName.toLowerCase())
      );
      for (const reqItem of matchingSent) {
        await markPrivateCampusJoinRequestJoined(reqItem.id).catch(() => {});
      }
      notify(`Connected to ${res.schoolName} (${res.privacyFramework}).`, 'success');
      setJoinCodeInput('');
      setMatchedCodePreview(null);
      setCodePolicyAgreed(false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to join private campus.', 'error');
    } finally {
      setJoiningByCode(false);
    }
  };

  const handleSubmitPrivateVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = schools.find((s) => s.id === pvSchoolId);
    const schoolId = chosen ? chosen.id : 'CUSTOM_CAMPUS';
    const schoolName = chosen ? chosen.name : pvCustomCampusName.trim();
    if (!schoolName) {
      notify('Select a private campus or enter the campus name you are joining.', 'error');
      return;
    }
    setPvSubmitting(true);
    try {
      await submitPrivateCampusJoinRequest(user, {
        schoolId,
        schoolName,
        applicantEmail: pvEmail,
        requestedRole: pvRole,
        rationale: pvRationale,
      });
      setPvCustomCampusName('');
      setPvRationale('');
      notify(
        `Gmail verification request sent to campus admin for ${schoolName}. Check your Gmail for a 6-digit code.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to submit Gmail verification request.', 'error');
    } finally {
      setPvSubmitting(false);
    }
  };

  const handleVerifyGmailOtp = async (req: PrivateCampusJoinRequest) => {
    const code = otpInputs[req.id] || '';
    setVerifyingOtpId(req.id);
    try {
      await verifyApplicantPrivateCampusOtp(user, req, code);
      setOtpInputs((prev) => ({ ...prev, [req.id]: '' }));
      notify(
        `Gmail verified! Your campus administrator can now send your Private Campus Connect Code to ${req.applicantEmail}.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Verification failed.', 'error');
    } finally {
      setVerifyingOtpId(null);
    }
  };

  const handleDirectConnect = async () => {
    if (!connectTarget) return;
    setConnectingDirect(true);
    try {
      const dom = (user.orgDomain || '').toLowerCase();
      const matchesDomain =
        Boolean(dom) &&
        ((connectTarget.domain || '').toLowerCase() === dom ||
          (connectTarget.verifiedDomains || []).some((d) => d.toLowerCase() === dom));
      await connectToSchoolWithPolicy(
        user,
        connectTarget,
        connectAgreed,
        matchesDomain ? 'DOMAIN_SSO' : 'SELF_SELECTED'
      );
      notify(`Connected to ${connectTarget.name} with policy agreement recorded.`, 'success');
      setConnectTarget(null);
      setConnectAgreed(false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to connect to school.', 'error');
    } finally {
      setConnectingDirect(false);
    }
  };

  const handleDetectInstitutionalWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = orgDetectInput.trim();
    if (!raw || (!raw.includes('.') && !raw.includes('@'))) {
      notify('Enter a valid .edu, .org, or institutional school email/domain.', 'error');
      return;
    }
    setDetectingOrg(true);
    setDetectedOrg(null);
    setDetectedOrgAgreed(false);
    try {
      const res = await fetch('/api/schools/detect-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: raw }),
      });
      const data = (await res.json()) as {
        detected?: DetectedDomainInstitution;
        error?: string;
      };
      if (!res.ok || !data.detected) {
        throw new Error(data.error || 'Could not detect institutional details.');
      }
      setDetectedOrg(data.detected);
      notify(
        `Detected ${data.detected.schoolName} (${data.detected.privacyFramework})`,
        data.detected.isPersonalDomain ? 'info' : 'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Domain detection failed.', 'error');
    } finally {
      setDetectingOrg(false);
    }
  };

  const handleCreateAndJoinDetectedWorkspace = async () => {
    if (!detectedOrg) return;
    setJoiningDetectedOrg(true);
    try {
      const joinedSchool = await createOrJoinDetectedSchoolWorkspace(
        user,
        detectedOrg,
        detectedOrgAgreed
      );
      notify(
        `Workspace created & connected: ${joinedSchool.name} (${joinedSchool.privacyFramework})!`,
        'success'
      );
      setDetectedOrg(null);
      setDetectedOrgAgreed(false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create/join detected workspace.', 'error');
    } finally {
      setJoiningDetectedOrg(false);
    }
  };

  const handleAdminAddPartner = async (inst: GlobalSchoolResult) => {
    if (!isAdmin) return;
    setAddingDirectoryId(inst.externalId);
    try {
      await addPartnerSchoolFromDirectory(user, inst);
      notify(`Added ${inst.name} to Partner Schools Directory!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to add partner school.', 'error');
    } finally {
      setAddingDirectoryId(null);
    }
  };

  const handleAdminRemovePartner = (sch: School) => {
    if (!isAdmin) return;
    askConfirm({
      title: 'Remove Partner School',
      description: `Remove "${sch.name}" (${sch.code}) and revoke its active join codes from EduPulse Partner Schools? Historical classes remain readable.`,
      confirmLabel: 'Remove Partner School',
      variant: 'danger',
      onConfirm: async () => {
        setRemovingSchoolId(sch.id);
        try {
          await deletePartnerSchoolWithCleanup(user, sch);
          notify(`Removed partner school "${sch.name}".`, 'info');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to remove partner school.', 'error');
        } finally {
          setRemovingSchoolId(null);
        }
      },
    });
  };

  const invitationPreviewText = useMemo(
    () =>
      buildPartnershipInvitationText({
        schoolName: reqSchoolName || 'Partner Institution',
        country: reqCountry || 'Global',
        city: reqCity,
        privacyFramework: reqPrivacy,
        visibilityMode: reqVisibility,
        verificationMethod: reqVerification,
        requesterName: user.displayName,
        requesterEmail: user.email,
        rationale:
          reqRationale ||
          `Requesting global partner connection and policy setup for ${reqSchoolName || 'institution'}.`,
        policySummary: reqPolicyText,
      }),
    [
      reqSchoolName,
      reqCountry,
      reqCity,
      reqPrivacy,
      reqVisibility,
      reqVerification,
      user.displayName,
      user.email,
      reqRationale,
      reqPolicyText,
    ]
  );

  const handleAuthorizeGmailOutreach = async () => {
    setConnectingGmail(true);
    try {
      await connectWorkspaceScopes('calendar_gmail');
      notify('Gmail outreach permissions authorized for this session.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gmail authorization cancelled.', 'error');
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleSubmitConnectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const subjectText =
      reqOutreachSubject.trim() || `EduPulse Inter-School Partnership Invitation — ${reqSchoolName}`;
    const contactClean = reqContactEmail.trim().toLowerCase();

    if (reqOutreachMode === 'GMAIL_API' && !contactClean.includes('@')) {
      notify('Enter a valid school partnership email to send via Gmail.', 'error');
      return;
    }

    setSubmittingRequest(true);
    let achievedMethod: PartnershipOutreachMethod = 'NONE';
    let sentAt = '';

    try {
      if (reqOutreachMode === 'GMAIL_API' && contactClean) {
        if (!permissions.canConnectWorkspaceTier2) {
          throw new Error(
            'Your current campus policy disables Gmail external messaging. Choose Email Draft or Copy Invite instead.'
          );
        }
        await sendGmailMessage({
          to: contactClean,
          subject: subjectText,
          body: invitationPreviewText,
        });
        achievedMethod = 'GMAIL_API';
        sentAt = new Date().toISOString();
      } else if (reqOutreachMode === 'COPIED_INVITE') {
        await navigator.clipboard.writeText(`Subject: ${subjectText}\n\n${invitationPreviewText}`);
        achievedMethod = 'COPIED_INVITE';
        sentAt = new Date().toISOString();
      } else if (reqOutreachMode === 'MAILTO_DRAFT') {
        achievedMethod = 'MAILTO_DRAFT';
        sentAt = new Date().toISOString();
      }

      await submitSchoolConnectionRequest(user, {
        schoolName: reqSchoolName,
        country: reqCountry || 'Global',
        city: reqCity,
        domain: reqDomain,
        institutionType: reqType,
        externalSource: reqSource,
        externalId: reqExternalId,
        requestedVisibilityMode: reqVisibility,
        verificationMethod: reqVerification,
        privacyFramework: reqPrivacy,
        guardianConsentRequired: reqGuardianConsent,
        allowAiStudio: reqAllowAi,
        allowExternalMessaging: reqAllowExtMsg,
        allowCrossSchoolSharing: reqAllowCrossShare,
        defaultRoleOnJoin: reqDefaultRole,
        policyAgreementText: reqPolicyText,
        policyAcknowledged: reqPolicyAgreed,
        rationale:
          reqRationale || `Requesting global partner connection and policy setup for ${reqSchoolName}.`,
        contactEmail: contactClean,
        outreachMethod: achievedMethod,
        outreachSubject: subjectText,
        outreachSentAt: sentAt,
      });

      if (achievedMethod === 'GMAIL_API') {
        notify(`Partnership request submitted & live Gmail invitation sent to ${contactClean}!`, 'success');
      } else if (achievedMethod === 'COPIED_INVITE') {
        notify(`Partnership request submitted & formal invitation copied to clipboard.`, 'success');
      } else if (achievedMethod === 'MAILTO_DRAFT') {
        const mailtoUrl = `mailto:${encodeURIComponent(contactClean)}?subject=${encodeURIComponent(
          subjectText
        )}&body=${encodeURIComponent(invitationPreviewText)}`;
        window.location.href = mailtoUrl;
        notify(`Partnership request logged & opened email draft for ${contactClean || reqSchoolName}.`, 'success');
      } else {
        notify(`Submitted partnership request & policy setup for ${reqSchoolName}.`, 'success');
      }
      setRequestModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to submit connection request.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        notify(
          'Click "Authorize Gmail Send" below first, or switch outreach mode to Email Draft / Copy Invite.',
          'info'
        );
      } else {
        notify(msg, 'error');
      }
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleFollowUpOutreach = async (
    req: SchoolConnectionRequest,
    method: 'GMAIL_API' | 'COPIED_INVITE'
  ) => {
    const emailTarget =
      req.contactEmail || (req.domain ? `partnerships@${req.domain}` : '');
    const subject =
      req.outreachSubject || `EduPulse Inter-School Partnership Invitation — ${req.schoolName}`;
    const body = buildPartnershipInvitationText({
      schoolName: req.schoolName,
      country: req.country,
      city: req.city || '',
      privacyFramework: req.privacyFramework,
      visibilityMode: req.requestedVisibilityMode,
      verificationMethod: req.verificationMethod,
      requesterName: req.requesterName,
      requesterEmail: req.requesterEmail,
      rationale: req.rationale,
      policySummary: req.policyAgreementText || `${req.schoolName} compliance policy`,
    });

    setOutreachBusyId(req.id);
    try {
      if (method === 'GMAIL_API') {
        if (!emailTarget.includes('@')) {
          notify('No contact email on file for this institution.', 'error');
          return;
        }
        if (!permissions.canConnectWorkspaceTier2) {
          notify('School policy blocks Gmail Tier 2 sending. Use Copy Proposal instead.', 'error');
          return;
        }
        await sendGmailMessage({ to: emailTarget, subject, body });
      } else {
        await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
        setCopiedId(req.id);
        window.setTimeout(() => setCopiedId(null), 2000);
      }

      await recordSchoolConnectionOutreach(user, req.id, req.schoolName, {
        contactEmail: emailTarget,
        outreachMethod: method,
        outreachSubject: subject,
        outreachSentAt: new Date().toISOString(),
      });
      notify(
        method === 'GMAIL_API'
          ? `Sent partnership invitation via Gmail to ${emailTarget}.`
          : `Copied partnership proposal for ${req.schoolName} and logged outreach.`,
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to complete outreach.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes('calendar_gmail');
          notify('Gmail connected. Click Send via Gmail again to dispatch.', 'info');
        } catch {
          notify('Gmail authorization cancelled.', 'info');
        }
      } else {
        notify(msg, 'error');
      }
    } finally {
      setOutreachBusyId(null);
    }
  };

  const myActiveSchool = useMemo(
    () => schools.find((s) => s.id === (user.schoolId || user.policyMatchedSchoolId)) || permissions.matchedSchool,
    [schools, user.schoolId, user.policyMatchedSchoolId, permissions.matchedSchool]
  );

  const myRequests = useMemo(
    () =>
      connectionRequests.filter(
        (r) => user.role === 'ADMINISTRATOR' || r.requesterUid === user.uid
      ),
    [connectionRequests, user.role, user.uid]
  );

  const myPrivateCampusRequests = useMemo(
    () =>
      privateCampusRequests.filter(
        (r) => r.applicantUid === user.uid
      ),
    [privateCampusRequests, user.uid]
  );

  const partnerMatchForGlobal = (item: GlobalSchoolResult): School | undefined =>
    schools.find(
      (s) =>
        (item.domain && (s.domain || '').toLowerCase() === item.domain.toLowerCase()) ||
        s.name.toLowerCase() === item.name.toLowerCase()
    );

  const visibleMapSchools = useMemo(() => {
    const seenKeys = new Set<string>();
    const combined: GlobalSchoolResult[] = [];

    globalResults.forEach((item) => {
      const match = partnerMatchForGlobal(item);
      const entry = match ? { ...item, partnerSchool: match } : item;
      const k = (entry.externalId || entry.name).toLowerCase();
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        combined.push(entry);
      }
    });

    schools.forEach((sch) => {
      if (
        sch.status === 'ARCHIVED' ||
        typeof sch.latitude !== 'number' ||
        typeof sch.longitude !== 'number'
      ) {
        return;
      }
      const alreadyMatched = combined.some(
        (c) =>
          c.partnerSchool?.id === sch.id ||
          (sch.domain && (c.domain || '').toLowerCase() === sch.domain.toLowerCase()) ||
          c.name.toLowerCase() === sch.name.toLowerCase()
      );
      if (!alreadyMatched) {
        combined.push({
          externalId: `partner_${sch.id}`,
          name: sch.name,
          country: sch.country || 'Global',
          city: sch.city || '',
          domain: sch.domain || '',
          latitude: sch.latitude,
          longitude: sch.longitude,
          ownershipCategory: sch.ownershipCategory || 'PARTNER',
          institutionType: sch.curriculum || 'partner_school',
          code: sch.code,
          source: 'EDUPULSE_PARTNER',
          partnerSchool: sch,
          recommendedPrivacyFramework: sch.privacyFramework || 'GLOBAL_STANDARD',
        });
      }
    });

    if (typeFilter === 'partners') {
      return combined.filter((item) => Boolean(item.partnerSchool));
    }
    if (typeFilter === 'public_national') {
      return combined.filter((item) => item.ownershipCategory !== 'PRIVATE_INDEPENDENT');
    }
    if (typeFilter === 'private_international') {
      return combined.filter(
        (item) =>
          item.ownershipCategory === 'PRIVATE_INDEPENDENT' ||
          /private|international|academy|notre dame|hope haven/i.test(item.name)
      );
    }
    if (typeFilter === 'university') {
      return combined.filter((item) => item.ownershipCategory === 'UNIVERSITY_HIGHER_ED');
    }
    return combined;
  }, [globalResults, schools, typeFilter]);

  if (user.role === 'STUDENT') {
    return (
      <div className="glass-card p-8 text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-slate-400" />
        <h3 className="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">
          Staff Directory Access
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
          The Global Schools Directory and Partnership Outreach Console is available exclusively to verified Teachers and School Administrators.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-5 p-6">
        <div className="flex items-center gap-4">
          <div className={`hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 sm:flex dark:border-slate-700 dark:bg-slate-800/80`}>
            <Globe className={`h-7 w-7 ${palette.primaryText}`} />
          </div>
          <div>
            <div className={`text-xs font-semibold uppercase tracking-wider ${palette.primaryText}`}>
              Worldwide Institution Network · Live Partnership Outreach
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Global Schools Directory &amp; Private Campuses
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Search schools and universities worldwide in real time, inspect institutional policies, send partnership
              invitations via Gmail or email draft, and track governance onboarding end-to-end.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openRequestFromGlobal()}
          className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-xs ${palette.primaryBg} ${palette.primaryHover}`}
        >
          <Plus className="h-4 w-4" />
          <span>Request New School</span>
        </button>
      </div>

      {/* Top Grid: Instant Worldwide Search + Private Join Code Portal */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Global Search Bar & Filters */}
        <div className="glass-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Globe className={`h-4 w-4 ${palette.primaryText}`} />
              <span>Worldwide Local, Public, Private &amp; International Search</span>
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Worldwide Public, Private, National &amp; Higher-Ed Registry
            </span>
          </div>

          <form onSubmit={handleGlobalSearchSubmit} className="mt-3 space-y-2.5">
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  placeholder="School or university name (optional if picking an area)..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-8 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                {queryText && (
                  <button
                    type="button"
                    onClick={() => setQueryText('')}
                    aria-label="Clear search query"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={searching}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2.5 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover} disabled:opacity-60`}
              >
                <Search className="h-3.5 w-3.5" />
                <span>{searching ? 'Searching...' : 'Search Live'}</span>
              </button>
            </div>

            {/* Area / City / District Picker Row */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-blue-500" />
                <input
                  type="text"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  placeholder="Pick city, district, or area (e.g., Kigali, Gasabo, Nairobi, Brooklyn)..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-8 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                {areaQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setAreaQuery('');
                      setAreaCenter(null);
                      setAreaLabel('');
                    }}
                    aria-label="Clear area filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <select
                aria-label="Area scan radius"
                value={areaRadius}
                onChange={(e) => setAreaRadius(Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={5000}>5 km radius</option>
                <option value={15000}>15 km radius</option>
                <option value={30000}>30 km radius</option>
                <option value={50000}>50 km radius</option>
              </select>
            </div>

            {/* Filter Row: Country & Institution Type */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <Filter className="h-3.5 w-3.5" />
                <span>Filters:</span>
              </div>
              <select
                aria-label="Filter by country"
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {COUNTRY_PRESETS.map((c) => (
                  <option key={c.label} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All Schools' },
                    { id: 'public_national', label: 'Public & National' },
                    { id: 'private_international', label: 'Private & International' },
                    { id: 'university', label: 'Universities & Colleges' },
                    { id: 'partners', label: 'EduPulse Partners' },
                  ] as Array<{ id: DirectoryTypeFilter; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTypeFilter(t.id)}
                    className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      typeFilter === t.id
                        ? `${palette.primaryBg} text-white`
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </form>

          {searchWarning && (
            <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
              {searchWarning}
            </p>
          )}

          {myActiveSchool && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="flex items-center gap-2.5">
                <BrandLogo
                  src={resolveSchoolLogo({ school: myActiveSchool, schools }).src}
                  alt={`${myActiveSchool.name} Logo`}
                  className="h-9 w-9 rounded-lg border border-slate-200 bg-white p-0.5 object-contain dark:border-slate-700"
                />
                <div>
                  <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Active Affiliation: {myActiveSchool.name}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {formatFrameworkLabel(myActiveSchool.privacyFramework)} ·{' '}
                    {formatVerificationLabel(user.verificationSource)} · Policy v
                    {user.policyAcknowledgedVersion || myActiveSchool.policyVersion || '2026.1'}
                  </div>
                </div>
              </div>
              <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                {myActiveSchool.code}
              </span>
            </div>
          )}
        </div>

        {/* Private Campus Join Code & Manual Gmail Verification Portal */}
        <div className="glass-card p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <KeyRound className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <span>Private Campus Connection &amp; Gmail Verification</span>
            </h3>
          </div>

          <div className="mt-2.5 flex gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setPrivatePortalTab('code')}
              className={`flex-1 rounded-lg px-2.5 py-1.5 transition ${
                privatePortalTab === 'code'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Enter Connect Code
            </button>
            <button
              type="button"
              onClick={() => setPrivatePortalTab('verify')}
              className={`flex-1 rounded-lg px-2.5 py-1.5 transition ${
                privatePortalTab === 'verify'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Request Gmail Verification
            </button>
          </div>

          {privatePortalTab === 'code' ? (
            <>
              <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                Received your Private Campus Connect Code via Gmail from an administrator? Enter it below to join.
              </p>
              <form onSubmit={handleLookupCode} className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g., EASC-4X9K-2M7P"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs uppercase text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={verifyingCode || joinCodeInput.trim().length < 6}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-300 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900"
                >
                  {verifyingCode ? 'Checking...' : 'Verify Code'}
                </button>
              </form>

              {matchedCodePreview && (
                <div className="mt-3 space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs dark:border-blue-900/50 dark:bg-blue-950/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {matchedCodePreview.record.schoolName}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                      {formatFrameworkLabel(matchedCodePreview.record.privacyFramework)}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {matchedCodePreview.record.policyAgreementSummary}
                  </p>
                  <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={codePolicyAgreed}
                      onChange={(e) => setCodePolicyAgreed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <span>
                      I accept {matchedCodePreview.record.schoolName}&apos;s privacy, AI integrity, and data-sharing policy.
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={!codePolicyAgreed || joiningByCode}
                    onClick={handleCompleteJoinByCode}
                    className={`w-full rounded-xl px-3 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover} disabled:opacity-50`}
                  >
                    {joiningByCode ? 'Joining Private Campus...' : 'Join Private Campus'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSubmitPrivateVerification} className="mt-3 space-y-2.5 text-xs">
              <p className="text-slate-500 dark:text-slate-400">
                Verify your Gmail with the campus admin first: they send a 6-digit OTP to your Gmail, then unlock and email your Connect Code.
              </p>
              <select
                value={pvSchoolId}
                onChange={(e) => setPvSchoolId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Select private / partner campus (or type below)...</option>
                {schools
                  .filter((s) => s.status !== 'ARCHIVED')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
              </select>
              {!pvSchoolId && (
                <input
                  value={pvCustomCampusName}
                  onChange={(e) => setPvCustomCampusName(e.target.value)}
                  placeholder="Or enter unlisted private campus name..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              )}
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  type="email"
                  value={pvEmail}
                  onChange={(e) => setPvEmail(e.target.value)}
                  placeholder="Your Gmail address"
                  className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <select
                  value={pvRole}
                  onChange={(e) => setPvRole(e.target.value as 'STUDENT' | 'TEACHER')}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="STUDENT">Student</option>
                  <option value="TEACHER">Teacher</option>
                </select>
              </div>
              <input
                value={pvRationale}
                onChange={(e) => setPvRationale(e.target.value)}
                placeholder="Class, department, or invite reason (optional)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={pvSubmitting}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 font-semibold text-white ${palette.primaryBg} ${palette.primaryHover} disabled:opacity-50`}
              >
                <Mail className="h-3.5 w-3.5" />
                <span>{pvSubmitting ? 'Requesting...' : 'Request Manual Gmail Verification'}</span>
              </button>
            </form>
          )}

          {/* My Private Campus Verification Status Pipeline */}
          {myPrivateCampusRequests.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                My Private Campus Verification Status ({myPrivateCampusRequests.length})
              </div>
              {myPrivateCampusRequests.map((req) => (
                <div
                  key={req.id}
                  className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 font-semibold text-slate-900 dark:text-white">
                      {req.schoolName}{' '}
                      <span className="font-mono text-[11px] font-normal text-slate-500">
                        · {req.applicantEmail}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[10px] font-bold ${
                        req.status === 'GMAIL_VERIFIED' || req.status === 'JOINED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : req.status === 'CONNECT_CODE_SENT'
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : req.status === 'OTP_SENT'
                          ? 'text-blue-600 dark:text-blue-400'
                          : req.status === 'DECLINED'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {formatRequestStatusLabel(req.status)}
                    </span>
                  </div>

                  {req.status === 'PENDING_ADMIN_OTP' && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Waiting for campus administrator to send a 6-digit verification code to your Gmail.
                    </p>
                  )}

                  {req.status === 'OTP_SENT' && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-blue-700 dark:text-blue-300">
                        Check your Gmail ({req.applicantEmail}) for the 6-digit verification code and enter it below:
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpInputs[req.id] || ''}
                          onChange={(e) =>
                            setOtpInputs((prev) => ({
                              ...prev,
                              [req.id]: e.target.value.replace(/\D/g, '').slice(0, 6),
                            }))
                          }
                          placeholder="6-digit OTP"
                          className="w-36 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs tracking-widest text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={verifyingOtpId === req.id || (otpInputs[req.id] || '').length !== 6}
                          onClick={() => void handleVerifyGmailOtp(req)}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          {verifyingOtpId === req.id ? 'Verifying...' : 'Verify Gmail Code'}
                        </button>
                      </div>
                    </div>
                  )}

                  {req.status === 'GMAIL_VERIFIED' && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      Gmail confirmed. Your campus admin can now send your Private Campus Connect Code to {req.applicantEmail}.
                    </p>
                  )}

                  {req.status === 'CONNECT_CODE_SENT' && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-indigo-700 dark:text-indigo-300">
                        Connect Code emailed to {req.applicantEmail}!
                      </span>
                      <button
                        type="button"
                        onClick={() => setPrivatePortalTab('code')}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        Enter Connect Code
                      </button>
                    </div>
                  )}

                  {req.status === 'JOINED' && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      Connected to {req.schoolName}.
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* .edu / .org / Institutional Domain Auto-Detect & Workspace Builder */}
      <div className="glass-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
              <span>Auto-Detect School, Location &amp; Policies from .edu / .org Account</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Enter any school or organization email or domain (e.g., <span className="font-mono">enda.rw</span>,{' '}
              <span className="font-mono">hopehavenschool.org</span>, or <span className="font-mono">student@mit.edu</span>) to auto-detect campus location, compliance framework, and build your workspace.
            </p>
          </div>
          <form onSubmit={handleDetectInstitutionalWorkspace} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={orgDetectInput}
              onChange={(e) => setOrgDetectInput(e.target.value)}
              placeholder="e.g., teacher@hopehavenschool.org or mit.edu"
              className="min-w-[240px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={detectingOrg}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{detectingOrg ? 'Detecting...' : 'Detect School & Policies'}</span>
            </button>
          </form>
        </div>

        {detectedOrg && (
          <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50/50 p-4 text-xs dark:border-blue-900/50 dark:bg-blue-950/20">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    {detectedOrg.schoolName}
                  </span>
                  <span className="rounded bg-blue-100 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                    {detectedOrg.domain}
                  </span>
                  {detectedOrg.trustedDomainEligible && (
                    <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                      Trusted SSO &amp; Sync Ready
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  Location: <strong>{[detectedOrg.city, detectedOrg.country].filter(Boolean).join(', ') || 'Global'}</strong> ·{' '}
                  Privacy Framework: <strong>{formatFrameworkLabel(detectedOrg.privacyFramework)}</strong> ·{' '}
                  Policy Mode: <span className="font-medium">{formatPolicyModeLabel(detectedOrg.policyMode)}</span>
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {detectedOrg.policySummary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetectedOrg(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label="Close detection preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detectedOrg.isPersonalDomain ? (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                Personal email domain detected. Use a school/organization domain (.edu, .org, .rw, etc.) or enter your Private Campus Connect Code above.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-blue-200/70 pt-3 dark:border-blue-900/50">
                <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={detectedOrgAgreed}
                    onChange={(e) => setDetectedOrgAgreed(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    I acknowledge {detectedOrg.schoolName}&apos;s {detectedOrg.privacyFramework} policies &amp; create/join this workspace.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={!detectedOrgAgreed || joiningDetectedOrg}
                  onClick={() => void handleCreateAndJoinDetectedWorkspace()}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{joiningDetectedOrg ? 'Building Workspace...' : 'Create & Join Workspace'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Worldwide Interactive Google Map School Locator & Floating School Picker */}
      <GlobalSchoolsMap
        schools={visibleMapSchools}
        partnerSchools={schools}
        selectedSchool={selectedMapSchool}
        areaCenter={areaCenter}
        areaLabel={areaLabel}
        activeTypeFilter={typeFilter}
        onChangeTypeFilter={(f) => setTypeFilter(f)}
        onSelectSchool={(school) => setSelectedMapSchool(school)}
        onClearSelection={() => setSelectedMapSchool(null)}
        onRequestPartnership={(school) => openRequestFromGlobal(school)}
        onConnectPartner={(school) => {
          if (school.partnerSchool) {
            setConnectTarget(school.partnerSchool);
            setConnectAgreed(false);
          }
        }}
        onAddToPartnership={(school) => handleAdminAddPartner(school)}
        onCrawlSchool={(school) => void handleCrawlSchool(school)}
        isAdmin={isAdmin}
        addingPartnerId={addingDirectoryId}
        onSearchArea={(coords) => {
          const nextType = typeFilter === 'partners' ? 'all' : typeFilter;
          if (typeFilter === 'partners') {
            setTypeFilter('all');
          }
          void runLiveGlobalSearch(
            queryText,
            countryFilter,
            nextType,
            undefined,
            coords,
            ''
          );
        }}
        searchingArea={searchingArea}
      />

      {/* Live Worldwide Search Results (Loading Skeleton OR Matches) */}
      {(searching || hasSearched) && typeFilter !== 'partners' && (
        <div className="glass-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {searching
                  ? `Searching worldwide institutions${queryText.trim() ? ` for “${queryText.trim()}”` : ' in this area'}...`
                  : `Showing ${globalResults.length}${totalCount > globalResults.length ? ` of ${totalCount}` : ''} Institutions`}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Local, government, private, international, and higher-education schools synchronized with the interactive map.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openRequestFromGlobal()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Can&apos;t find it? Add Manually</span>
            </button>
          </div>

          {searching ? (
            <div className="mt-4">
              <SkeletonCardGrid count={6} />
            </div>
          ) : globalResults.length === 0 ? (
            <div className="mt-4">
              <IllustratedEmptyState
                scene="global_schools"
                title={`No worldwide registry entries matched "${queryText || 'this map area'}"`}
                description="Try panning the map, searching another city or country, or adding the institution directly with a custom partnership request."
                action={
                  <button
                    type="button"
                    onClick={() => openRequestFromGlobal()}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Request Partnership Manually</span>
                  </button>
                }
              />
            </div>
          ) : (
            <>
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {globalResults.map((inst) => {
                const existingPartner = partnerMatchForGlobal(inst);
                const isMapSelected = selectedMapSchool?.externalId === inst.externalId;
                return (
                  <div
                    key={inst.externalId}
                    onClick={() => setSelectedMapSchool(inst)}
                    className={`flex cursor-pointer flex-col justify-between rounded-2xl border p-4 transition ${
                      isMapSelected
                        ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-950/20'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <BrandLogo
                            src={
                              existingPartner
                                ? resolveSchoolLogo({ school: existingPartner, schools }).src
                                : getSchoolLogoUrl(inst.domain, inst.name)
                            }
                            alt={inst.name}
                            schoolName={inst.name}
                            schoolCode={existingPartner?.code}
                            className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                              {inst.name}
                            </div>
                            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {[inst.city, inst.country].filter(Boolean).join(', ')} ·{' '}
                              {formatInstitutionTypeLabel(inst.institutionType)}
                            </div>
                          </div>
                        </div>
                        {typeof inst.rating === 'number' && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-700 tabular-nums dark:bg-amber-950/40 dark:text-amber-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            {inst.rating.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div className="mt-3 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {inst.formattedAddress && (
                          <div className="flex items-start gap-1 text-slate-500 dark:text-slate-400">
                            <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                            <span className="line-clamp-1">{inst.formattedAddress}</span>
                          </div>
                        )}
                        <div>
                          Domain:{' '}
                          <span className="font-mono font-medium text-slate-900 dark:text-white">
                            {inst.domain || 'Not listed'}
                          </span>
                        </div>
                        {inst.suggestedContactEmail && (
                          <div className="truncate">
                            Contact:{' '}
                            <span className="font-mono text-slate-800 dark:text-slate-200">
                              {inst.suggestedContactEmail}
                            </span>
                          </div>
                        )}
                        <div>
                          Policy:{' '}
                          <span className="font-semibold text-blue-700 dark:text-blue-400">
                            {formatFrameworkLabel(inst.recommendedPrivacyFramework)}
                          </span>{' '}
                          <span className="text-slate-400">
                            · {existingPartner ? 'EduPulse Partner' : formatDirectorySource(inst.source)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {(inst.homepageUrl || inst.domain) && (
                          <button
                            type="button"
                            onClick={() => void handleCrawlSchool(inst)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            <Globe className="h-3 w-3" />
                            <span>Crawl Portal</span>
                          </button>
                        )}
                        {inst.homepageUrl && (
                          <a
                            href={inst.homepageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                          >
                            <span>Website</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {inst.googleMapsUri && (
                          <a
                            href={inst.googleMapsUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <span>Maps</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openPolicyAssistant({
                              schoolName: inst.name,
                              privacyFramework: inst.recommendedPrivacyFramework,
                              policySummary: `${inst.name} follows ${inst.recommendedPrivacyFramework} learner data safeguards and verified campus onboarding rules.`,
                              allowAiStudio: true,
                              allowExternalMessaging: false,
                              allowCrossSchoolSharing: true,
                              guardianConsentRequired: inst.ownershipCategory !== 'UNIVERSITY_HIGHER_ED',
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-600 hover:underline dark:text-violet-400"
                        >
                          <Languages className="h-3 w-3" />
                          <span>AI Policy</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {existingPartner ? (
                          <button
                            type="button"
                            onClick={() => {
                              setConnectTarget(existingPartner);
                              setConnectAgreed(false);
                            }}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Connect Partner</span>
                          </button>
                        ) : (
                          <>
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={addingDirectoryId === inst.externalId}
                                onClick={() => void handleAdminAddPartner(inst)}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>
                                  {addingDirectoryId === inst.externalId ? 'Adding...' : 'Add to Partner Schools'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openRequestFromGlobal(inst)}
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
                            >
                              <Send className="h-3 w-3" />
                              <span>Request Partnership</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div className="mt-4 flex justify-center border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() =>
                    void runLiveGlobalSearch(
                      queryText,
                      countryFilter,
                      typeFilter,
                      undefined,
                      undefined,
                      areaQuery,
                      page + 1,
                      true
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>{loadingMore ? 'Loading More Schools...' : `Load More Schools (${globalResults.length}${totalCount > globalResults.length ? ` of ${totalCount}` : ''} loaded)`}</span>
                </button>
              </div>
            )}
            </>
          )}
        </div>
      )}

      {/* Partner Schools Directory (School Info Cards display school private logos!) */}
      <div className="glass-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Building2 className={`h-4 w-4 ${palette.primaryText}`} />
              <span>EduPulse Partner &amp; Private School Directory ({visiblePartnerSchools.length})</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Private institution emblems appear strictly on verified school information cards below.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visiblePartnerSchools.map((sch) => {
            const schoolBrand = resolveSchoolLogo({ school: sch, schools });
            const isConnected = user.schoolId === sch.id || user.policyMatchedSchoolId === sch.id;
            const vis = sch.visibilityMode || 'PUBLIC_PARTNER';
            const verMethod = sch.verificationMethod || 'DOMAIN_SSO';
            return (
              <div
                key={sch.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                  isConnected
                    ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800 dark:bg-emerald-950/20'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/50'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <BrandLogo
                        src={schoolBrand.src}
                        alt={schoolBrand.alt}
                        schoolName={sch.name}
                        schoolCode={sch.code}
                        className="h-12 w-12 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                      />
                      <div className="min-w-0">
                        <h4 className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                          {sch.name}
                        </h4>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {sch.code} · {[sch.city, sch.country].filter(Boolean).join(', ') || 'Global'}
                        </div>
                      </div>
                    </div>
                    {isConnected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Joined</span>
                      </span>
                    )}
                  </div>

                  {/* Organization Policy & Verification Summary */}
                  <div className="mt-3 space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Privacy Compliance</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatFrameworkLabel(sch.privacyFramework)}
                        {sch.guardianConsentRequired ? ' · Guardian Consent' : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Visibility &amp; Auth</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {vis === 'UNLISTED_INVITE_ONLY'
                          ? 'Unlisted Invite-Only'
                          : vis === 'PRIVATE_PORTAL'
                          ? 'Private Portal'
                          : 'Public Partner'}{' '}
                        · {formatVerificationLabel(verMethod)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">AI &amp; Messaging Limits</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {sch.allowAiStudio !== false ? 'AI On' : 'AI Off'} ·{' '}
                        {sch.allowExternalMessaging !== false ? 'External Msgs On' : 'Internal Only'} ·{' '}
                        {sch.allowCrossSchoolSharing !== false ? 'Shared' : 'Campus Isolated'}
                      </span>
                    </div>
                    {sch.policyAgreementSummary && (
                      <p className="border-t border-slate-200 pt-1.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-400">
                        {sch.policyAgreementSummary}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {sch.domain || 'Private Campus'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openPolicyAssistant({
                          schoolName: sch.name,
                          privacyFramework: sch.privacyFramework || 'GLOBAL_STANDARD',
                          policySummary:
                            sch.policyAgreementSummary ||
                            `${sch.name} operates under ${sch.privacyFramework || 'GLOBAL_STANDARD'} compliance rules.`,
                          allowAiStudio: sch.allowAiStudio !== false,
                          allowExternalMessaging: sch.allowExternalMessaging !== false,
                          allowCrossSchoolSharing: sch.allowCrossSchoolSharing !== false,
                          guardianConsentRequired: Boolean(sch.guardianConsentRequired),
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-600 hover:underline dark:text-violet-400"
                    >
                      <Languages className="h-3 w-3" />
                      <span>AI Rule Guide</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {verMethod === 'PRIVATE_JOIN_CODE' && !isConnected ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        <Lock className="h-3.5 w-3.5" />
                        <span>Use Join Code Above</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConnectTarget(sch);
                          setConnectAgreed(false);
                        }}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          isConnected
                            ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                            : `text-white ${palette.primaryBg} ${palette.primaryHover}`
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{isConnected ? 'Re-Acknowledge Policy' : 'Connect & Agree'}</span>
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={removingSchoolId === sch.id}
                        onClick={() => handleAdminRemovePartner(sch)}
                        title="Remove partner school"
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-xl border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{removingSchoolId === sch.id ? 'Removing...' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Multi-Stage Partnership Requests & Outreach Tracker */}
      {myRequests.length > 0 && (
        <div className="glass-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
              <span>Real-Time Partnership Requests &amp; Outreach Tracker ({myRequests.length})</span>
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Live Firestore status sync
            </span>
          </div>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {myRequests.map((req) => {
              const outreachSent = Boolean(req.outreachMethod && req.outreachMethod !== 'NONE');
              const inReviewOrDone =
                req.status === 'IN_REVIEW' || req.status === 'APPROVED' || req.status === 'REJECTED';
              const onboardedSchool = schools.find(
                (s) =>
                  s.name.toLowerCase() === req.schoolName.toLowerCase() ||
                  (req.domain && (s.domain || '').toLowerCase() === req.domain.toLowerCase())
              );
              return (
                <div key={req.id} className="space-y-3 py-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {req.schoolName}{' '}
                        <span className="font-normal text-slate-500">
                          ({[req.city, req.country].filter(Boolean).join(', ')})
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {req.requestedVisibilityMode === 'UNLISTED_INVITE_ONLY'
                          ? 'Invite-Only'
                          : req.requestedVisibilityMode === 'PRIVATE_PORTAL'
                          ? 'Private Portal'
                          : 'Public Partner'}{' '}
                        · {formatVerificationLabel(req.verificationMethod)} ·{' '}
                        {formatFrameworkLabel(req.privacyFramework)} ·{' '}
                        {req.allowAiStudio ? 'AI Enabled' : 'AI Disabled'} ·{' '}
                        {req.allowExternalMessaging ? 'External Msgs On' : 'Internal Only'}
                      </div>
                      {(req.contactEmail || outreachSent) && (
                        <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                          Outreach:{' '}
                          <span className="font-medium">{formatOutreachLabel(req.outreachMethod)}</span>
                          {req.contactEmail ? ` · To: ${req.contactEmail}` : ''}
                        </div>
                      )}
                      {req.reviewNotes && (
                        <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                          Reviewer note: {req.reviewNotes}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        className={`text-[11px] font-bold ${
                          req.status === 'APPROVED'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : req.status === 'REJECTED'
                            ? 'text-rose-600 dark:text-rose-400'
                            : req.status === 'IN_REVIEW'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatRequestStatusLabel(req.status)}
                      </span>
                      {req.status === 'APPROVED' && onboardedSchool && (
                        <button
                          type="button"
                          onClick={() => {
                            setConnectTarget(onboardedSchool);
                            setConnectAgreed(false);
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Connect to School</span>
                        </button>
                      )}
                      {(req.status === 'PENDING' || req.status === 'IN_REVIEW') && (
                        <>
                          {permissions.canConnectWorkspaceTier2 && (req.contactEmail || req.domain) && (
                            <button
                              type="button"
                              disabled={outreachBusyId === req.id}
                              onClick={() => handleFollowUpOutreach(req, 'GMAIL_API')}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Mail className="h-3 w-3" />
                              <span>{outreachBusyId === req.id ? 'Sending...' : 'Send via Gmail'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={outreachBusyId === req.id}
                            onClick={() => handleFollowUpOutreach(req, 'COPIED_INVITE')}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {copiedId === req.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            <span>{copiedId === req.id ? 'Copied' : 'Copy Proposal'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 4-Stage Pipeline Bar */}
                  <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                    {[
                      { label: '1. Request Logged', done: true },
                      { label: '2. Email Outreach', done: outreachSent },
                      { label: '3. Governance Review', done: inReviewOrDone },
                      {
                        label: req.status === 'REJECTED' ? '4. Declined' : '4. Approved & Onboarded',
                        done: req.status === 'APPROVED' || req.status === 'REJECTED',
                        rejected: req.status === 'REJECTED',
                      },
                    ].map((st) => (
                      <div
                        key={st.label}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${
                          st.rejected
                            ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
                            : st.done
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                            : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400'
                        }`}
                      >
                        <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${st.done ? 'opacity-100' : 'opacity-30'}`} />
                        <span className="truncate font-semibold">{st.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Direct Partner School Policy Agreement Modal */}
      {connectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setConnectTarget(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandLogo
                  src={resolveSchoolLogo({ school: connectTarget, schools }).src}
                  alt={connectTarget.name}
                  className="h-12 w-12 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {connectTarget.name} — Organization Policy
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatFrameworkLabel(connectTarget.privacyFramework)} · Policy v
                    {connectTarget.policyVersion || '2026.1'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConnectTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <p className="font-medium text-slate-900 dark:text-white">
                {connectTarget.policyAgreementSummary ||
                  'All members follow institutional data privacy, student safety, and academic integrity policies.'}
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11px]">
                <li>
                  AI Studio: {connectTarget.allowAiStudio !== false ? 'Permitted under campus policy' : 'Restricted by campus admin'}
                </li>
                <li>
                  External Messaging (Gmail/Chat):{' '}
                  {connectTarget.allowExternalMessaging !== false ? 'Allowed for authorized roles' : 'Blocked outside organization'}
                </li>
                <li>
                  Cross-School Data Sharing:{' '}
                  {connectTarget.allowCrossSchoolSharing !== false ? 'Partner network enabled' : 'Isolated inside school portal'}
                </li>
                <li>
                  Guardian Consent:{' '}
                  {connectTarget.guardianConsentRequired ? 'Required for minors under regional rules' : 'Standard institutional consent'}
                </li>
              </ul>
            </div>

            <label className="mt-4 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={connectAgreed}
                onChange={(e) => setConnectAgreed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                I acknowledge and agree to comply with {connectTarget.name}&apos;s organization privacy, AI usage, and
                communication policies.
              </span>
            </label>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConnectTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!connectAgreed || connectingDirect}
                onClick={handleDirectConnect}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover} disabled:opacity-50`}
              >
                {connectingDirect ? 'Connecting...' : 'Accept Policy & Connect'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global School Partnership Request, Policy & Real-Time Email Outreach Modal */}
      {requestModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setRequestModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Partnership Request, Policy Setup &amp; Email Outreach
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Configure the contacted school&apos;s compliance rules and dispatch an invitation directly via Gmail, email draft, or copied proposal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRequestModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitConnectionRequest} className="mt-4 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    School / University Name
                  </label>
                  <input
                    required
                    value={reqSchoolName}
                    onChange={(e) => setReqSchoolName(e.target.value)}
                    placeholder="e.g., Green Hills International School"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Official Domain (SSO Matching)
                  </label>
                  <input
                    value={reqDomain}
                    onChange={(e) => setReqDomain(e.target.value)}
                    placeholder="e.g., school.edu"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">Country</label>
                  <input
                    required
                    value={reqCountry}
                    onChange={(e) => setReqCountry(e.target.value)}
                    placeholder="e.g., Rwanda, United Kingdom, USA"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">City</label>
                  <input
                    value={reqCity}
                    onChange={(e) => setReqCity(e.target.value)}
                    placeholder="e.g., Kigali"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Campus Visibility Setup
                  </label>
                  <select
                    value={reqVisibility}
                    onChange={(e) => setReqVisibility(e.target.value as SchoolVisibilityMode)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PUBLIC_PARTNER">Public Partner Directory</option>
                    <option value="PRIVATE_PORTAL">Private Portal (Members Only)</option>
                    <option value="UNLISTED_INVITE_ONLY">Unlisted Invite-Only Campus</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Verification Method
                  </label>
                  <select
                    value={reqVerification}
                    onChange={(e) => setReqVerification(e.target.value as SchoolVerificationMethod)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="DOMAIN_AND_JOIN_CODE">Domain SSO + Private Join Code</option>
                    <option value="DOMAIN_SSO">Official Domain Google/Microsoft SSO</option>
                    <option value="PRIVATE_JOIN_CODE">Private Admin Join Code Only</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Regional Privacy Framework
                  </label>
                  <select
                    value={reqPrivacy}
                    onChange={(e) => setReqPrivacy(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="GLOBAL_STANDARD">Global Standard</option>
                    <option value="RWANDA_DPL">Rwanda Data Protection Law</option>
                    <option value="FERPA / COPPA">US FERPA / COPPA</option>
                    <option value="GDPR_K">EU / UK GDPR-K</option>
                    <option value="PIPEDA">Canada PIPEDA</option>
                    <option value="AUSTRALIA_APP">Australia APPs</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/60">
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={reqGuardianConsent}
                    onChange={(e) => setReqGuardianConsent(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Require verified guardian consent for minors</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={reqAllowAi}
                    onChange={(e) => setReqAllowAi(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Allow Gemini AI Studio &amp; StudyFlow AI</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={reqAllowExtMsg}
                    onChange={(e) => setReqAllowExtMsg(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Allow external Gmail &amp; Google Chat scopes</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={reqAllowCrossShare}
                    onChange={(e) => setReqAllowCrossShare(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Allow cross-school directory &amp; leaderboard sharing</span>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Default Join Role
                  </label>
                  <select
                    value={reqDefaultRole}
                    onChange={(e) => setReqDefaultRole(e.target.value as 'STUDENT' | 'TEACHER')}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="STUDENT">Student (Least Privilege)</option>
                    <option value="TEACHER">Teacher (Verified Faculty)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Partnership Purpose / Rationale
                  </label>
                  <input
                    required
                    value={reqRationale}
                    onChange={(e) => setReqRationale(e.target.value)}
                    placeholder="e.g., Inter-school STEM partnership with ICT Coordinator approval"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Real-Time Institutional Email Outreach Panel */}
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 dark:border-blue-900/50 dark:bg-blue-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    <Mail className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Institutional Email Outreach</span>
                  </div>
                  {permissions.canConnectWorkspaceTier2 && (
                    <button
                      type="button"
                      disabled={connectingGmail}
                      onClick={handleAuthorizeGmailOutreach}
                      className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-300"
                    >
                      {connectingGmail ? 'Authorizing...' : 'Authorize Gmail Send'}
                    </button>
                  )}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Institution Contact Email
                    </label>
                    <input
                      type="email"
                      value={reqContactEmail}
                      onChange={(e) => setReqContactEmail(e.target.value)}
                      placeholder="partnerships@institution.edu"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Outreach Delivery Mode
                    </label>
                    <select
                      value={reqOutreachMode}
                      onChange={(e) => setReqOutreachMode(e.target.value as PartnershipOutreachMethod)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    >
                      {permissions.canConnectWorkspaceTier2 && (
                        <option value="GMAIL_API">Send Live via Connected Gmail</option>
                      )}
                      <option value="MAILTO_DRAFT">Open Email Draft + Log Request</option>
                      <option value="COPIED_INVITE">Copy Formal Invitation + Log Request</option>
                      <option value="NONE">Internal Governance Queue Only</option>
                    </select>
                  </div>
                </div>

                {reqOutreachMode !== 'NONE' && (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Outreach Subject
                    </label>
                    <input
                      value={reqOutreachSubject}
                      onChange={(e) => setReqOutreachSubject(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Organization Policy Agreement Summary
                </label>
                <textarea
                  rows={2}
                  value={reqPolicyText}
                  onChange={(e) => setReqPolicyText(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={reqPolicyAgreed}
                  onChange={(e) => setReqPolicyAgreed(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  I confirm that the contacted organization&apos;s privacy, AI usage, messaging, and consent rules above are
                  accurate and agreed upon before onboarding.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRequestModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!reqPolicyAgreed || submittingRequest}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg} ${palette.primaryHover} disabled:opacity-50`}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {submittingRequest
                      ? 'Submitting...'
                      : reqOutreachMode === 'GMAIL_API'
                      ? 'Submit & Send Gmail Invite'
                      : 'Submit Partnership Request'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* AI Policy Translator & School Rule Assistant Modal */}
      {policyAiTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyAiTarget(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-violet-600 dark:text-violet-400">
                  <Languages className="h-4 w-4" />
                  <span>AI Policy Translator &amp; School Rule Assistant</span>
                </div>
                <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">
                  {policyAiTarget.schoolName}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Framework: {formatFrameworkLabel(policyAiTarget.privacyFramework)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPolicyAiTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRunPolicyAssist} className="mt-4 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Translate Into
                  </label>
                  <select
                    value={policyAiLang}
                    onChange={(e) => setPolicyAiLang(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="English">English</option>
                    <option value="French">French</option>
                    <option value="Kinyarwanda">Kinyarwanda</option>
                    <option value="Swahili">Swahili</option>
                    <option value="Spanish">Spanish</option>
                    <option value="Arabic">Arabic</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Ask About Rules (Optional)
                  </label>
                  <input
                    value={policyAiQuestion}
                    onChange={(e) => setPolicyAiQuestion(e.target.value)}
                    placeholder="e.g., Can students use AI Tutor? Is guardian consent required?"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={policyAiLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{policyAiLoading ? 'Translating & Analyzing Policy...' : 'Translate & Explain Policy Rules'}</span>
              </button>
            </form>

            {policyAiResult && (
              <div className="mt-4 space-y-3 rounded-xl border border-violet-200 bg-violet-50/50 p-4 text-xs dark:border-violet-900/50 dark:bg-violet-950/20">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">Plain-Language Summary ({policyAiLang})</p>
                  <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-200">
                    {policyAiResult.translatedSummary}
                  </p>
                </div>
                {policyAiResult.keyRules.length > 0 && (
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">Key Campus Guardrails</p>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                      {policyAiResult.keyRules.map((rule, idx) => (
                        <li key={idx}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {policyAiResult.answer && (
                  <div className="border-t border-violet-200 pt-2.5 dark:border-violet-900/50">
                    <p className="font-bold text-slate-900 dark:text-white">Direct Answer</p>
                    <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-200">
                      {policyAiResult.answer}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live School Website / Portal Intelligence Drawer Modal */}
      {crawlTargetSchool && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setCrawlTargetSchool(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  <Globe className="h-4 w-4" />
                  <span>Public School Website &amp; Portal Intelligence</span>
                </div>
                <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">
                  {crawlTargetSchool.name}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {crawlTargetSchool.homepageUrl || crawlTargetSchool.domain}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCrawlTargetSchool(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {crawlingPortal ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                <Sparkles className="mx-auto mb-2 h-6 w-6 animate-pulse text-indigo-500" />
                Inspecting public homepage &amp; admissions portals for {crawlTargetSchool.name}...
              </div>
            ) : crawlError ? (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                <p className="font-semibold">Unable to inspect public website</p>
                <p className="mt-1">{crawlError}</p>
              </div>
            ) : crawlReport ? (
              <div className="mt-4 space-y-4 text-xs">
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {crawlReport.title || crawlTargetSchool.name}
                    </span>
                    <span className="rounded-lg bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200">
                      {crawlReport.institutionCategory}
                    </span>
                  </div>
                  <p className="mt-2 leading-relaxed text-slate-700 dark:text-slate-200">
                    {crawlReport.summary}
                  </p>
                </div>

                {crawlReport.programs.length > 0 && (
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">Academic Programs &amp; Tracks</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {crawlReport.programs.map((prog, idx) => (
                        <span
                          key={idx}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {prog}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <p className="font-bold text-slate-900 dark:text-white">Admissions Overview</p>
                    <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                      {crawlReport.admissionsInfo}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <p className="font-bold text-slate-900 dark:text-white">Privacy &amp; Policy Notes</p>
                    <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                      {crawlReport.policyNotes}
                    </p>
                  </div>
                </div>

                {crawlReport.contactEmails.length > 0 && (
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">Verified Public Emails</p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {crawlReport.contactEmails.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            const target = crawlTargetSchool;
                            setCrawlTargetSchool(null);
                            openRequestFromGlobal({ ...target, suggestedContactEmail: em });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
                        >
                          <Mail className="h-3 w-3" />
                          <span>{em} (Use for Request)</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {crawlReport.portalLinks.length > 0 && (
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">Discovered Campus &amp; Portal Links</p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {crawlReport.portalLinks.map((lnk, idx) => (
                        <a
                          key={idx}
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-blue-600 hover:bg-slate-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800"
                        >
                          <span>{lnk.label}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-100 pt-3 text-[11px] text-slate-400 dark:border-slate-800">
                  Sources inspected: {crawlReport.sourceUrls.join(' · ')}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
