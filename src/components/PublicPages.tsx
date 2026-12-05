import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  GraduationCap,
  HardDrive,
  HeartHandshake,
  HelpCircle,
  Lightbulb,
  Lock,
  Moon,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from 'lucide-react';
import { DetectedDomainInstitution } from '../types/academic';
import { BrandLogo, EDUPULSE_LOGO_SRC } from '../lib/branding';
import {
  logoutSchoolSession,
  OAUTH_VERIFICATION_FLAG,
  ORG_ADMIN_POLICY_FLAG,
  PROVIDER_SETUP_FLAG,
  SCHOOL_DOMAIN,
  signInWithSchoolGoogle,
  signInWithSchoolMicrosoft,
} from '../lib/firebase';
import { isConfidentialOptionalEmail, isPersonalDomain } from '../lib/policyEngine';
import { GOOGLE_ADMIN_APP_ACCESS_URL } from '../lib/workspace';
import { PWAInstallButton } from './PWAComponents';
import {
  CampusEditorialArtwork,
  DomainCharacterBrand,
  MemphisIllustration,
  MemphisScene,
} from './MemphisIllustration';

export type PublicPageView = 'landing' | 'login' | 'privacy' | 'terms' | 'aup' | 'help';

const VERIFICATION_JUSTIFICATION_TEXT = `EduPulse — Inter-School Digital Ecosystem (${SCHOOL_DOMAIN})

Least-Privilege Scope Summary for Institutional Workspace Administrators:
Tier 1 (Core Academic & Classroom):
1. Google Drive (drive.file, drive.metadata.readonly): Attach user-picked study materials via Google Picker and save AI Studio lesson guides / CSV reports.
2. Google Calendar (calendar.events): View upcoming school terms/events and export confirmed assignment deadlines or campus schedules.
3. Google Docs & Forms (documents, forms.body, forms.responses.readonly): Read attached syllabus docs, export study guides, and build/grade Classroom quizzes.
4. Google Tasks (tasks): Sync student StudyFlow revision tasks.
5. Google Classroom (courses.readonly, coursework.students, announcements, rosters.readonly, student-submissions.students.readonly): Sync classes/rosters, publish announcements, and review submissions.

Tier 2 (Optional Staff Communications — Admin Policy Opt-In):
6. Gmail & Chat (gmail.readonly, gmail.send, chat.spaces.readonly, chat.messages.readonly, chat.messages.create): Optional staff comms inside SchoolConnect / Notice Bot with explicit confirmation modals.

User Data Policy: EduPulse keeps OAuth tokens strictly in browser memory during the active session, performs zero background scraping, and complies fully with Limited Use requirements.`;

const WORKSPACE_ROLES: Array<{
  id: 'student' | 'teacher' | 'admin';
  label: string;
  title: string;
  scene: MemphisScene;
  desc: string;
}> = [
  {
    id: 'student',
    label: 'Student',
    title: 'Student Academic Workspace',
    scene: 'study',
    desc: 'My Learning, StudyFlow + Google Tasks, SmartAttend QR check-in, StudentWell private journal, Digital Library, and Socratic AI Tutor.',
  },
  {
    id: 'teacher',
    label: 'Teacher',
    title: 'Faculty Academic Studio',
    scene: 'teaching',
    desc: 'Multi-pane teaching console for Google Classroom sync, Forms quiz grading, live attendance rosters, AI Teaching Assistant, and Notice Bot.',
  },
  {
    id: 'admin',
    label: 'Admin',
    title: 'Executive Governance Console',
    scene: 'campus',
    desc: 'Inter-school governance for domain policies, user roles, academic terms, counselor triage, CSV/PDF analytics, and immutable audit logs.',
  },
];

export const GoogleSignInButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}> = ({ onClick, disabled = false, label = 'Sign in with Google' }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="glass-card flex w-full items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-blue-300 hover:bg-slate-50 active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50 dark:text-white dark:hover:border-blue-700 dark:hover:bg-slate-800/80"
  >
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
    <span className="whitespace-nowrap">{label}</span>
  </button>
);

export const MicrosoftSignInButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}> = ({ onClick, disabled = false, label = 'Sign in with Microsoft' }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="glass-card flex w-full items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-blue-300 hover:bg-slate-50 active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50 dark:text-white dark:hover:border-blue-700 dark:hover:bg-slate-800/80"
  >
    <svg className="h-4.5 w-4.5 shrink-0" viewBox="0 0 23 23" aria-hidden="true">
      <path fill="#f25022" d="M1 1h10v10H1z" />
      <path fill="#7fba00" d="M12 1h10v10H12z" />
      <path fill="#00a4ef" d="M1 12h10v10H1z" />
      <path fill="#ffb900" d="M12 12h10v10H12z" />
    </svg>
    <span className="whitespace-nowrap">{label}</span>
  </button>
);

export const LegalDocumentContent: React.FC<{ section: 'privacy' | 'terms' | 'aup' | 'help' }> = ({
  section,
}) => {
  if (section === 'privacy') {
    return (
      <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Inter-School Identity &amp; Account Verification:</strong> EduPulse authenticates email-verified
          school and educator accounts across participating partner schools through Google OAuth and Microsoft Entra ID
          OAuth. Unverified accounts are rejected automatically.
        </p>
        <p>
          <strong>Google API Services User Data Policy (Limited Use Disclosure):</strong> EduPulse&apos;s use and
          transfer to any other app of information received from Google APIs will adhere to the{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. OAuth access tokens for Classroom, Forms, Drive Picker, Docs,
          Calendar, Tasks, Chat, and Gmail remain strictly in browser memory during your session and are cleared upon
          sign-out. We never sell student or staff data or use Google Workspace content to train public models.
        </p>
        <p>
          <strong>PII Isolation &amp; StudentWell Confidentiality:</strong> Personal phone numbers and guardian contacts
          are isolated in protected records accessible only to the account owner and authorized school administrators.
          Private StudentWell journals are scoped solely to the student author—ordinary teachers and peers cannot access
          them. Confidential counselor requests are accessible solely to the student, verified school counselors, and
          administrators.
        </p>
        <p>
          <strong>AI Studio Data Handling:</strong> Only user-supplied prompts or selected study context are sent to
          Gemini AI through authenticated server endpoints. Student numbers, private wellbeing journals, and PII are never
          transmitted to AI models.
        </p>
      </div>
    );
  }
  if (section === 'terms') {
    return (
      <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Authorized Use:</strong> EduPulse is provided for participating partner school students, teachers,
          counselors, and administrators for inter-school learning, assessment, instruction, innovation portfolios, and
          campus communication.
        </p>
        <p>
          <strong>Role Integrity:</strong> Account roles (Student, Teacher, Administrator) are assigned and governed by
          school administration. Users may never attempt to modify permissions or access dashboards outside their role.
        </p>
        <p>
          <strong>Academic Honesty:</strong> The AI Tutor and AI Studio are designed to support understanding, revision,
          and creative scientific visualization—not to submit unreviewed AI outputs as original graded assessments.
        </p>
      </div>
    );
  }
  if (section === 'aup') {
    return (
      <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Acceptable Use Policy (AUP):</strong> All users must keep school credentials private, avoid sharing
          attendance QR tokens outside active classroom sessions, and treat Innovation Hub and SchoolConnect spaces with
          respect.
        </p>
        <p>
          <strong>Auditability:</strong> Administrative actions, role assignments, and attendance corrections are recorded
          in immutable audit logs to uphold transparency and student safeguarding.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
      <p>
        <strong>Supported Sign-In Methods:</strong> Sign in with your verified Google school or educator account
        or Microsoft Entra ID account across any participating EduPulse partner school. Consumer accounts require linking
        a verified school account or entering an administrator join code to access school workspaces.
      </p>
      <p>
        <strong>Automatic School Domain Detection:</strong> Entering or signing in with a <span className="font-mono">.edu</span>,{' '}
        <span className="font-mono">.org</span>, or recognized school domain automatically assigns your verified campus
        logo, location, and institutional privacy policies.
      </p>
      <p>
        <strong>Campus IT Support:</strong> If your school domain enforces Google Workspace App Access Control or
        Microsoft Entra tenant restrictions, ask your campus IT administrator to trust EduPulse inside your organization
        admin console.
      </p>
    </div>
  );
};

export const PublicPages: React.FC<{
  view: PublicPageView;
  onNavigate: (view: PublicPageView) => void;
  domainError: string | null;
  onClearError: () => void;
  dark: boolean;
  onToggleDark: () => void;
}> = ({
  view,
  onNavigate,
  domainError,
  onClearError,
  dark,
  onToggleDark,
}) => {
  const [acceptedPolicy, setAcceptedPolicy] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showVerificationHelp, setShowVerificationHelp] = useState(false);
  const [showProviderSetup, setShowProviderSetup] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [activeRolePreview, setActiveRolePreview] = useState<'student' | 'teacher' | 'admin'>('student');
  const [detectInput, setDetectInput] = useState('');
  const [detectingSchool, setDetectingSchool] = useState(false);
  const [detectedOrg, setDetectedOrg] = useState<DetectedDomainInstitution | null>(null);
  const [detectOrgError, setDetectOrgError] = useState<string | null>(null);
  const [directoryCampuses, setDirectoryCampuses] = useState<
    Array<{
      id: string;
      name: string;
      code: string;
      domain: string;
      verifiedDomains: string[];
      microsoftEnabled: boolean;
      microsoftTenantId?: string;
      microsoftMultiTenant?: boolean;
      microsoftAllowedDomains: string[];
    }>
  >([]);
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [personalGateTriggered, setPersonalGateTriggered] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem('edupulse_personal_login_attempt') === '1';
  });

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/schools/public-directory')
      .then((res) => (res.ok ? res.json() : { schools: [] }))
      .then((data: { schools?: typeof directoryCampuses }) => {
        if (!cancelled && Array.isArray(data.schools)) {
          setDirectoryCampuses(data.schools);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    const errLower = (domainError || '').toLowerCase();
    if (
      errLower.includes('personal') ||
      errLower.includes('consumer') ||
      errLower.includes('school email') ||
      errLower.includes('does not belong')
    ) {
      setPersonalGateTriggered(true);
    }
  }, [domainError]);

  const selectedCampus = directoryCampuses.find((c) => c.id === selectedCampusId) || null;

  const loginDomainBrand: DomainCharacterBrand | undefined = React.useMemo(() => {
    if (detectedOrg) {
      return {
        schoolName: detectedOrg.schoolName,
        domain: detectedOrg.domain,
        code: detectedOrg.code,
        isCustomDomain: !detectedOrg.isPersonalDomain,
      };
    }
    if (selectedCampus) {
      return {
        schoolName: selectedCampus.name,
        domain: selectedCampus.domain || selectedCampus.verifiedDomains?.[0],
        code: selectedCampus.code,
        isCustomDomain: true,
      };
    }
    return undefined;
  }, [detectedOrg, selectedCampus]);

  const selectedWorkspace =
    WORKSPACE_ROLES.find((r) => r.id === activeRolePreview) || WORKSPACE_ROLES[0];

  const handleDetectOrgAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = detectInput.trim();
    if (!raw || (!raw.includes('.') && !raw.includes('@'))) {
      setDetectOrgError('Enter a school email or domain such as teacher@hopehavenschool.org or student@mit.edu.');
      return;
    }
    setDetectingSchool(true);
    setDetectOrgError(null);
    try {
      const res = await fetch('/api/schools/detect-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(raw.includes('@') ? { email: raw } : { domain: raw }),
      });
      const json = (await res.json()) as { detected?: DetectedDomainInstitution; error?: string };
      if (!res.ok || !json.detected) {
        throw new Error(json.error || 'Could not detect institutional metadata for that domain.');
      }
      setDetectedOrg(json.detected);
      try {
        window.sessionStorage.setItem('edupulse_pending_org_hint', JSON.stringify(json.detected));
      } catch {
        // Non-blocking hint
      }
    } catch (err: unknown) {
      setDetectOrgError(err instanceof Error ? err.message : 'Unable to detect school details.');
    } finally {
      setDetectingSchool(false);
    }
  };

  const handleErrorState = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    if (msg.startsWith(ORG_ADMIN_POLICY_FLAG)) {
      setShowVerificationHelp(true);
      setLocalError(msg.replace(ORG_ADMIN_POLICY_FLAG, '').trim());
    } else if (msg.startsWith(OAUTH_VERIFICATION_FLAG)) {
      setShowVerificationHelp(true);
      setLocalError(msg.replace(OAUTH_VERIFICATION_FLAG, '').trim());
    } else if (msg.startsWith(PROVIDER_SETUP_FLAG)) {
      setShowProviderSetup(true);
      setLocalError(msg.replace(PROVIDER_SETUP_FLAG, '').trim());
    } else {
      setLocalError(msg);
    }
  };

  const handleGoogleLogin = async () => {
    if (!acceptedPolicy) {
      setLocalError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
    setLocalError(null);
    onClearError();
    setSigningIn(true);
    try {
      const res = await signInWithSchoolGoogle();
      const email = (res.user.email || '').trim().toLowerCase();
      const emailDomain = email.includes('@') ? email.split('@')[1] : '';
      if (isPersonalDomain(emailDomain)) {
        const isOptionalExempt = await isConfidentialOptionalEmail(email);
        if (isOptionalExempt) {
          try {
            window.sessionStorage.removeItem('edupulse_personal_login_attempt');
          } catch {
            // Non-blocking storage cleanup
          }
          setPersonalGateTriggered(false);
          return;
        }
        try {
          window.sessionStorage.setItem('edupulse_personal_login_attempt', '1');
        } catch {
          // Ignore storage limitations
        }
        setPersonalGateTriggered(true);
        if (selectedCampus && !detectedOrg) {
          await logoutSchoolSession();
          setLocalError(
            `You tried signing in with a personal account (${email}) instead of ${selectedCampus.name} (${selectedCampus.domain}). Auto-Detect Your School below or use your school Google account.`
          );
          return;
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.toLowerCase().includes('personal') ||
        msg.toLowerCase().includes('consumer') ||
        msg.toLowerCase().includes('does not belong')
      ) {
        setPersonalGateTriggered(true);
      }
      handleErrorState(err, 'Unable to complete Google sign-in.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleMicrosoftLogin = async () => {
    if (!acceptedPolicy) {
      setLocalError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
    if (selectedCampus && selectedCampus.microsoftEnabled === false) {
      setLocalError(`Microsoft Entra sign-in is currently disabled for ${selectedCampus.name}.`);
      return;
    }
    setLocalError(null);
    onClearError();
    setSigningIn(true);
    try {
      const res = await signInWithSchoolMicrosoft(
        selectedCampus
          ? {
              schoolId: selectedCampus.id,
              schoolName: selectedCampus.name,
              tenantId: selectedCampus.microsoftTenantId,
              multiTenant: selectedCampus.microsoftMultiTenant ?? true,
              allowedDomains:
                selectedCampus.microsoftAllowedDomains.length > 0
                  ? selectedCampus.microsoftAllowedDomains
                  : selectedCampus.verifiedDomains,
            }
          : undefined
      );
      const email = (res.user.email || '').trim().toLowerCase();
      const emailDomain = email.includes('@') ? email.split('@')[1] : '';
      if (isPersonalDomain(emailDomain)) {
        const isOptionalExempt = await isConfidentialOptionalEmail(email);
        if (!isOptionalExempt) {
          try {
            window.sessionStorage.setItem('edupulse_personal_login_attempt', '1');
          } catch {
            // Ignore storage limitations
          }
          setPersonalGateTriggered(true);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.toLowerCase().includes('personal') ||
        msg.toLowerCase().includes('consumer') ||
        msg.toLowerCase().includes('does not belong')
      ) {
        setPersonalGateTriggered(true);
      }
      handleErrorState(err, 'Unable to complete Microsoft sign-in.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleCopyJustification = async () => {
    try {
      await navigator.clipboard.writeText(VERIFICATION_JUSTIFICATION_TEXT);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const jumpToModules = () => {
    if (view !== 'landing') {
      onNavigate('landing');
      window.setTimeout(() => {
        document.getElementById('modules')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById('modules')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const activeError = localError || domainError;

  return (
    <div className="glass-canvas flex min-h-screen flex-col">
      {/* Clean 3-Zone Top Bar (Single-line Wordmark — Nav Links — Primary CTA) */}
      <header className="glass-panel sticky top-0 z-30 border-x-0 border-t-0">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
          >
            <BrandLogo
              src={EDUPULSE_LOGO_SRC}
              alt="EduPulse"
              className="h-9 w-16 rounded-lg border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
            />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
              EduPulse
            </span>
          </button>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex dark:text-slate-300">
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className={`whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400 ${
                view === 'landing' ? 'font-semibold text-slate-950 dark:text-white' : ''
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={jumpToModules}
              className="whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400"
            >
              Modules
            </button>
            <button
              type="button"
              onClick={() => onNavigate('privacy')}
              className={`whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400 ${
                view === 'privacy' ? 'font-semibold text-slate-950 dark:text-white' : ''
              }`}
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onNavigate('help')}
              className={`whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400 ${
                view === 'help' ? 'font-semibold text-slate-950 dark:text-white' : ''
              }`}
            >
              Setup Help
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={dark ? 'Light Mode' : 'Dark Mode'}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <span>School Sign In</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {view === 'landing' && (
        <main className="flex-1">
          {/* Architectural Hero Section */}
          <section className="hero-grid-bg border-b border-slate-200/80 dark:border-slate-800/80">
            <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
              <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
                <div className="space-y-6 lg:col-span-6">
                  <div className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-400">
                    Inter-School Academic Network · Verified Google &amp; Microsoft OAuth
                  </div>
                  <h1 className="font-display text-[clamp(2.25rem,3.8vw,3.4rem)] font-bold leading-[1.08] tracking-tight text-slate-950 dark:text-white">
                    One unified workspace for inter-school learning, teaching, and governance.
                  </h1>
                  <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
                    EduPulse connects verified public and private campuses worldwide—uniting live global school
                    search, institutional compliance policies, Google Classroom sync, Assessment Studio, EduPulse Drive
                    LCMS, SmartAttend QR, StudyFlow STEM Arcade, and Gemini AI Studio behind zero-trust sign-in.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                    >
                      <span>Sign in to EduPulse</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('help')}
                      className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <HelpCircle className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                      <span>Auth &amp; Setup Guide</span>
                    </button>
                    <PWAInstallButton />
                  </div>

                  {/* Unboxed Tabular Proof Strip */}
                  <div className="grid grid-cols-2 gap-6 border-t border-slate-200 pt-6 sm:grid-cols-4 dark:border-slate-800">
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        08
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Campus Modules
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        03
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Role Portals
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        2-Way
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Workspace Sync
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        PWA
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Offline Ready
                      </div>
                    </div>
                  </div>
                </div>

                {/* Single-Elevation Interactive Workspace Preview Frame */}
                <div className="lg:col-span-6">
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#111B2E]">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <BrandLogo
                          src={EDUPULSE_LOGO_SRC}
                          alt="EduPulse"
                          className="h-8 w-14 shrink-0 rounded-lg border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                        />
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Role-Separated Workspaces
                        </div>
                      </div>
                      <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
                        {WORKSPACE_ROLES.map((role) => (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => setActiveRolePreview(role.id)}
                            className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                              activeRolePreview === role.id
                                ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                            }`}
                          >
                            {role.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-5 pb-4">
                      <MemphisIllustration
                        scene={selectedWorkspace.scene}
                        className="aspect-[16/9] w-full"
                        imgClassName="h-full w-full object-cover"
                      />
                    </div>

                    <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {WORKSPACE_ROLES.map((item) => {
                        const selected = item.id === activeRolePreview;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveRolePreview(item.id)}
                            className={`block w-full px-5 py-3.5 text-left transition ${
                              selected
                                ? 'bg-blue-50/60 dark:bg-blue-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span
                                className={`font-display text-sm font-bold ${
                                  selected
                                    ? 'text-blue-800 dark:text-blue-300'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {item.title}
                              </span>
                              <span
                                className={`font-mono text-[11px] font-semibold ${
                                  selected
                                    ? 'text-blue-700 dark:text-blue-400'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {selected ? 'Previewing' : 'Select'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                              {item.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Asymmetric Bento Grid: Eight Integrated Campus Modules */}
          <section id="modules" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-widest text-blue-700 dark:text-blue-400">
                  Core Platform Capabilities
                </div>
                <h2 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Eight Integrated Campus Modules
                </h2>
                <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                  Synchronized in real time across web, mobile PWA, Firebase Firestore, Gemini AI, and Google Workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                <span>Open Portal Sign-In</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-8 grid gap-5 lg:grid-cols-12">
              {/* Marquee Card 01 */}
              <div className="glass-card flex flex-col justify-between gap-5 p-6 transition hover:-translate-y-0.5 hover:border-blue-300 sm:flex-row sm:items-center lg:col-span-6 dark:hover:border-blue-700">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                    <Sparkles className="h-4 w-4" />
                    <span>01 · AI STUDIO &amp; SOCRATIC TUTOR</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Curriculum-aware tutoring &amp; lesson drafting
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Step-by-step Socratic tutoring for students, automated quiz and lesson plan drafting for faculty, and
                    educational SVG diagram generation synced straight to Google Docs and EduPulse Drive.
                  </p>
                </div>
                <MemphisIllustration
                  scene="teaching"
                  className="h-32 w-full shrink-0 sm:w-48"
                  imgClassName="h-full w-full object-cover"
                />
              </div>

              {/* Marquee Card 02 */}
              <div className="glass-card flex flex-col justify-between gap-5 p-6 transition hover:-translate-y-0.5 hover:border-blue-300 sm:flex-row sm:items-center lg:col-span-6 dark:hover:border-blue-700">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <HardDrive className="h-4 w-4" />
                    <span>02 · EDUPULSE DRIVE &amp; CLASSROOM SYNC</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Dual device + Google Drive resource library
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Structured course folders, instant uploads from your local device or Google Drive Picker, live
                    Classroom coursework import, and real-time Class Chat discussion channels.
                  </p>
                </div>
                <MemphisIllustration
                  scene="makers"
                  className="h-32 w-full shrink-0 sm:w-44"
                  imgClassName="h-full w-full object-contain bg-white p-1.5"
                />
              </div>

              {/* Supporting Modules 03–08 */}
              {(
                [
                  {
                    num: '03',
                    icon: CalendarDays,
                    scene: 'calendar',
                    title: 'Multi-Layer Calendar',
                    desc: 'School events, assignment deadlines, national holidays, private study notes, and Google Calendar sync.',
                  },
                  {
                    num: '04',
                    icon: QrCode,
                    scene: 'campus',
                    title: 'SmartAttend QR',
                    desc: 'Timed classroom QR check-ins with duplicate protection and auditable staff roster overrides.',
                  },
                  {
                    num: '05',
                    icon: GraduationCap,
                    scene: 'arcade',
                    title: 'StudyFlow & STEM Arcade',
                    desc: 'Revision planner, Pomodoro timer, Google Tasks sync, and 4 interactive STEM mastery games with Campus Leaderboard.',
                  },
                  {
                    num: '06',
                    icon: BookOpen,
                    scene: 'library',
                    title: 'Library & Lab Kits',
                    desc: 'Digital textbooks, borrowing requests, reading progress, and lab equipment conflict checking.',
                  },
                  {
                    num: '07',
                    icon: HeartHandshake,
                    scene: 'wellbeing',
                    title: 'StudentWell & Trust Center',
                    desc: 'Private mood journal, confidential counselor care, zero-trust isolation, and organization compliance governance.',
                  },
                  {
                    num: '08',
                    icon: Users,
                    scene: 'global_schools',
                    title: 'Global Schools & Private Portals',
                    desc: 'Worldwide institution discovery, contacted org policies, domain SSO, and Admin-issued private join codes.',
                  },
                ] as Array<{
                  num: string;
                  icon: React.FC<{ className?: string }>;
                  scene: MemphisScene;
                  title: string;
                  desc: string;
                }>
              ).map((m) => (
                <div
                  key={m.title}
                  className="glass-card flex flex-col justify-between p-5 transition hover:-translate-y-0.5 hover:border-blue-300 lg:col-span-4 dark:hover:border-blue-700"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
                        <m.icon className="h-4.5 w-4.5" />
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500">
                        {m.num}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-base font-bold text-slate-900 dark:text-white">
                      {m.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{m.desc}</p>
                  </div>
                  <MemphisIllustration
                    scene={m.scene}
                    className="mt-3 h-28 w-full"
                    imgClassName="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Institutional Readiness & Conversion Band */}
          <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
            <div className="glass-card flex flex-col justify-between gap-6 p-7 sm:flex-row sm:items-center sm:p-9">
              <div className="flex items-center gap-5">
                <MemphisIllustration
                  scene="trust"
                  className="hidden h-28 w-40 shrink-0 md:block"
                  imgClassName="h-full w-full object-cover"
                />
                <div className="max-w-2xl space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Zero-Trust School Security &amp; Workspace Compliance</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                    Built for multi-school identity, role separation, and printable governance.
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    All sign-ins verify email ownership through Google OAuth or Microsoft Entra ID. Private wellbeing
                    journals stay strictly isolated, OAuth tokens remain in browser memory, and every administrative change
                    writes to an immutable audit log.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Read Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <span>Sign in with School Account</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>
        </main>
      )}

      {view === 'login' && (
        <main className="hero-grid-bg flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div className="glass-panel grid w-full max-w-5xl overflow-hidden rounded-3xl md:grid-cols-12">
            <div className="flex flex-col justify-between bg-white p-7 sm:p-9 md:col-span-7 dark:bg-[#111B2E]">
              <div>
                <div className="flex items-center gap-3">
                  <BrandLogo
                    src={EDUPULSE_LOGO_SRC}
                    alt="EduPulse Inter-School Logo"
                    className="h-12 w-20 rounded-xl border border-slate-200 bg-white p-1 object-contain shadow-xs dark:border-slate-700"
                  />
                  <div>
                    <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      EduPulse Sign In
                    </h1>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Inter-School Ecosystem · Verified Google &amp; Microsoft OAuth
                    </div>
                  </div>
                </div>

                <div className="mt-6 space-y-4">
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Sign in using your verified partner school Google Workspace or Microsoft Entra ID account.
                    Gemini AI tools and school classrooms unlock automatically based on your account status, partner
                    school, and assigned role.
                  </p>

                  {directoryCampuses.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Select Campus (for domain-verified Google or Microsoft sign-in)
                      </label>
                      <select
                        value={selectedCampusId}
                        onChange={(e) => setSelectedCampusId(e.target.value)}
                        aria-label="Select campus for verified sign-in"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      >
                        <option value="">All Partner Campuses &amp; Personal Accounts</option>
                        {directoryCampuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.domain})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <GoogleSignInButton
                      disabled={signingIn}
                      onClick={handleGoogleLogin}
                      label={signingIn ? 'Connecting...' : 'Sign in with Google'}
                    />
                    <MicrosoftSignInButton
                      disabled={signingIn || Boolean(selectedCampus && !selectedCampus.microsoftEnabled)}
                      onClick={handleMicrosoftLogin}
                      label={signingIn ? 'Connecting...' : 'Sign in with Microsoft'}
                    />
                  </div>

                  {/* Personal-Account Auto-Detect Card: hidden until a non-exempt personal account attempt occurs */}
                  {personalGateTriggered && (
                    <div className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-3.5 dark:border-amber-800/70 dark:bg-amber-950/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                          <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                          <span>Auto-Detect Your School</span>
                        </div>
                        <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          Personal email detected · Link a school domain to continue
                        </span>
                      </div>
                      <form onSubmit={handleDetectOrgAccount} className="mt-2.5 flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={detectInput}
                          onChange={(e) => setDetectInput(e.target.value)}
                          placeholder="e.g., name@hopehavenschool.org or mit.edu"
                          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={detectingSchool}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span>{detectingSchool ? 'Finding...' : 'Find School'}</span>
                        </button>
                      </form>
                      {detectOrgError && (
                        <p className="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          {detectOrgError}
                        </p>
                      )}
                      {detectedOrg && (
                        <div className="mt-3 rounded-xl border border-blue-200 bg-white p-3 text-xs dark:border-blue-900/60 dark:bg-slate-950">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Building2 className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                              <div>
                                <div className="font-bold text-slate-900 dark:text-white">
                                  {detectedOrg.schoolName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {[detectedOrg.city, detectedOrg.country].filter(Boolean).join(', ')}
                                  {detectedOrg.domain ? ` · ${detectedOrg.domain}` : ''}
                                </div>
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Verified Campus</span>
                            </span>
                          </div>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                            {detectedOrg.policySummary}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <label className="mt-5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={acceptedPolicy}
                    onChange={(e) => setAcceptedPolicy(e.target.checked)}
                    className="mt-0.5 rounded border-slate-400 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('terms')}
                      className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Terms of Service
                    </button>
                    ,{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('privacy')}
                      className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Privacy Policy
                    </button>
                    , and{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('aup')}
                      className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Acceptable Use Policy
                    </button>
                    .
                  </span>
                </label>

                {activeError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-2xl border border-rose-300 bg-rose-50/90 p-3.5 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
                  >
                    {activeError}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowProviderSetup((s) => !s)}
                    className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {showProviderSetup ? 'Hide Microsoft Help' : 'Microsoft School Sign-In Help'}
                  </button>
                  <span className="text-slate-400">·</span>
                  <button
                    type="button"
                    onClick={() => setShowVerificationHelp((s) => !s)}
                    className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {showVerificationHelp ? 'Hide Workspace Policy Help' : 'School Workspace Trust Help'}
                  </button>
                </div>

                {showProviderSetup && (
                  <div className="glass-input mt-3 space-y-2 rounded-2xl p-4 text-xs text-slate-700 dark:text-slate-300">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Microsoft Entra ID School Sign-In
                    </div>
                    <p className="leading-relaxed">
                      Sign in with your school&apos;s Microsoft 365 / Entra ID email address. If your tenant requires admin
                      consent, share your campus domain with your school administrator so they can approve institutional
                      sign-in inside Trust Center.
                    </p>
                  </div>
                )}

                {showVerificationHelp && (
                  <div className="glass-input mt-3 space-y-2.5 rounded-2xl p-4 text-xs text-slate-700 dark:text-slate-300">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Institutional Google Workspace Trust &amp; Compliance
                    </div>
                    <p className="leading-relaxed">
                      Verified Google and Microsoft school accounts join their campus workspace automatically. If your school
                      IT team restricts external Workspace apps, your administrator can allowlist EduPulse in Google Workspace
                      Admin Console.
                    </p>
                    <div className="flex flex-wrap gap-3 pt-1 font-semibold">
                      <a
                        href={GOOGLE_ADMIN_APP_ACCESS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Workspace Admin App Control</span>
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyJustification}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-900 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      {copiedSummary ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedSummary ? 'Copied Scope Summary' : 'Copy Scope Compliance Summary for IT Admin'}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  <span>Protected by Firebase Authentication &amp; Zero-Trust Role Verification</span>
                </div>
              </div>
            </div>

            <div className="hidden flex-col justify-between border-l border-slate-200 bg-slate-50/80 p-9 md:col-span-5 md:flex dark:border-slate-800 dark:bg-slate-950/60">
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <BrandLogo
                    src={EDUPULSE_LOGO_SRC}
                    alt="EduPulse Inter-School Logo"
                    className="h-12 w-20 rounded-xl border border-slate-200 bg-white p-1.5 object-contain dark:border-slate-700"
                  />
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                      <ShieldCheck className="h-4 w-4" />
                      <span>Inter-School OAuth</span>
                    </div>
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      EduPulse Network
                    </div>
                  </div>
                </div>
                <h2 className="font-display text-2xl font-bold leading-snug text-slate-900 dark:text-white">
                  Sign in with your verified Google or Microsoft school account.
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Connect Classroom, Forms, Drive Picker, Tasks, Chat, Calendar, Docs &amp; Gmail on demand once inside
                  your portal.
                </p>
                <CampusEditorialArtwork
                  variant="signin"
                  domainBrand={loginDomainBrand}
                  className="h-44 w-full"
                />
              </div>
              <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
                {[
                  'Students unlock My Learning, StudyFlow, SmartAttend QR & AI Tutor',
                  'Teachers & Administrators access live assessment, roster & governance tools',
                  'Gemini AI adapts strictly to your active status, role & partner school policy',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </main>
      )}

      {(view === 'privacy' || view === 'terms' || view === 'aup' || view === 'help') && (
        <main className="hero-grid-bg flex-1 px-4 py-12 sm:px-6">
          <div className="mx-auto max-w-3xl glass-card p-7 sm:p-9">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <FileText className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {view === 'privacy'
                    ? 'Privacy & Data Protection Policy'
                    : view === 'terms'
                    ? 'Terms of Service'
                    : view === 'aup'
                    ? 'Acceptable Use Policy'
                    : 'Auth Providers, Verification & Support'}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                Go to Sign In
              </button>
            </div>
            <div className="mt-6">
              <LegalDocumentContent section={view} />
            </div>

            {view === 'help' && (
              <div className="glass-input mt-6 space-y-3 rounded-2xl p-5 text-xs text-slate-700 dark:text-slate-300">
                <div className="font-bold text-slate-900 dark:text-white">
                  School IT Admin &amp; Workspace Compliance Resources
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="font-semibold text-slate-900 dark:text-white">School Domain Support</div>
                    <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      Supports <span className="font-mono">.edu</span>, <span className="font-mono">.org</span>, and custom school Google Workspace / Microsoft 365 domains.
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="font-semibold text-slate-900 dark:text-white">Direct Legal Routes</div>
                    <div className="mt-1 truncate font-mono text-[11px]">
                      {baseOrigin}/privacy · {baseOrigin}/terms
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 font-semibold">
                  <a
                    href={GOOGLE_ADMIN_APP_ACCESS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Workspace Admin Trust Console</span>
                  </a>
                </div>
                <button
                  type="button"
                  onClick={handleCopyJustification}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedSummary ? 'Scope Summary Copied' : 'Copy Institutional Scope Compliance Summary'}</span>
                </button>
              </div>
            )}
          </div>
        </main>
      )}

      <footer className="border-t border-slate-200 bg-white py-6 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0B1220] dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="font-display font-bold text-slate-900 dark:text-white">EduPulse</span>
            <span>·</span>
            <span>Inter-School Digital Ecosystem</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => onNavigate('privacy')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('terms')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Terms of Service
            </button>
            <button type="button" onClick={() => onNavigate('aup')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Acceptable Use
            </button>
            <button type="button" onClick={() => onNavigate('help')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Auth &amp; Setup Help
            </button>
            <PWAInstallButton compact />
          </div>
        </div>
      </footer>
    </div>
  );
};
