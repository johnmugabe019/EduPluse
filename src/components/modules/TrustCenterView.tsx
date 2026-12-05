import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileCheck2,
  GlobeLock,
  KeyRound,
  Languages,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { BrandLogo, resolveSchoolLogo } from '../../lib/branding';
import {
  callServerAI,
  connectWorkspaceScopes,
  db,
  testMicrosoftSignInDiagnostic,
  testServerAIDiagnostics,
} from '../../lib/firebase';
import {
  connectToSchoolWithPolicy,
  logAuditEvent,
  upsertGovernanceSettings,
} from '../../lib/firestoreService';
import { ModuleContextProps } from '../../lib/roleTheme';
import { GOOGLE_ADMIN_APP_ACCESS_URL } from '../../lib/workspace';
import { AIPrivilegeRule, EffectivePermissions, PortalTab, School } from '../../types/academic';
import { MemphisIllustration } from '../MemphisIllustration';

interface TrustCenterViewProps extends ModuleContextProps {
  schools: School[];
  permissions: EffectivePermissions;
  aiPrivilege: AIPrivilegeRule | null;
  onNavigateTab: (tab: PortalTab) => void;
}

interface OAuthVerifyResult {
  ok: boolean;
  auditedAt: string;
  origin: string;
  projectId: string;
  oAuthClientId: string;
  microsoftRedirectUri: string;
  scorePct: number;
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

export const TrustCenterView: React.FC<TrustCenterViewProps> = ({
  user,
  palette,
  notify,
  schools,
  permissions,
  aiPrivilege,
  onNavigateTab,
}) => {
  const [acknowledging, setAcknowledging] = useState(false);
  const isAdmin = user.role === 'ADMINISTRATOR';

  // Cross-Portal AI Policy Translator & School Rule Assistant
  const [policyLang, setPolicyLang] = useState('English');
  const [policyQuestion, setPolicyQuestion] = useState('');
  const [policyAiBusy, setPolicyAiBusy] = useState(false);
  const [policyAiResult, setPolicyAiResult] = useState<{
    translatedSummary: string;
    keyRules: string[];
    answer: string;
  } | null>(null);

  // Live Google OAuth Compliance Verifier
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<OAuthVerifyResult | null>(null);
  const [scopeTestBusy, setScopeTestBusy] = useState<'tier1' | 'tier2' | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Microsoft Entra ID + Firebase Sign-In Wizard
  const [msMultiTenant, setMsMultiTenant] = useState(true);
  const [msTenantId, setMsTenantId] = useState('');
  const [msDomainsInput, setMsDomainsInput] = useState('');
  const [lastOAuthAuditAt, setLastOAuthAuditAt] = useState('');
  const [savingMsConfig, setSavingMsConfig] = useState(false);
  const [msTestBusy, setMsTestBusy] = useState(false);
  const [msDiagnostic, setMsDiagnostic] = useState<{
    ok: boolean;
    code: string;
    message: string;
    email?: string;
  } | null>(null);
  const [aiDiagBusy, setAiDiagBusy] = useState(false);
  const [aiDiagResult, setAiDiagResult] = useState<{
    ok: boolean;
    model?: string;
    latencyMs?: number;
    error?: string;
  } | null>(null);

  const matchedSchool = permissions.matchedSchool;
  const isPolicyAcknowledged =
    Boolean(matchedSchool) &&
    user.policyAcknowledgedSchoolId === matchedSchool?.id &&
    Boolean(user.policyAcknowledgedAt);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, 'systemSettings', 'governance'))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as {
          microsoftMultiTenant?: boolean;
          microsoftTenantId?: string;
          microsoftAllowedDomains?: string[];
          lastOAuthAuditAt?: string;
        };
        setMsMultiTenant(data.microsoftMultiTenant ?? true);
        setMsTenantId(data.microsoftTenantId || '');
        setMsDomainsInput((data.microsoftAllowedDomains || []).join(', '));
        setLastOAuthAuditAt(data.lastOAuthAuditAt || '');
      })
      .catch(() => {});

    fetch('/api/org-policy/verify')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: OAuthVerifyResult | null) => {
        if (!cancelled && data && Array.isArray(data.checks)) {
          setVerifyResult(data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopyText = async (value: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
      notify(`Copied ${label}.`, 'success');
    } catch {
      notify('Clipboard unavailable in this browser.', 'error');
    }
  };

  const handleAcknowledgeActivePolicy = async () => {
    if (!matchedSchool) return;
    setAcknowledging(true);
    try {
      await connectToSchoolWithPolicy(
        user,
        matchedSchool,
        true,
        user.verificationSource === 'PRIVATE_JOIN_CODE' ? 'PRIVATE_JOIN_CODE' : 'DOMAIN_SSO'
      );
      notify(`Policy v${matchedSchool.policyVersion || '2026.1'} acknowledged for ${matchedSchool.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to record policy acknowledgement.', 'error');
    } finally {
      setAcknowledging(false);
    }
  };

  const handleRunPolicyAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissions.canUseAiStudio) {
      notify('AI Policy Assistant is disabled by your school policy.', 'error');
      return;
    }
    setPolicyAiBusy(true);
    try {
      const res = await callServerAI<{
        assistance: { translatedSummary: string; keyRules: string[]; answer: string };
      }>('/api/ai/policy-assist', {
        schoolName: matchedSchool?.name || user.schoolName || 'EduPulse Inter-School Network',
        privacyFramework: matchedSchool?.privacyFramework || 'GLOBAL_STANDARD',
        policySummary:
          matchedSchool?.policyAgreementSummary ||
          'Zero-trust verified SSO access, owner-only private PII & wellbeing isolation, incremental Workspace consent, and academic integrity AI usage.',
        allowAiStudio: permissions.canUseAiStudio,
        allowExternalMessaging: permissions.allowExternalMessaging,
        allowCrossSchoolSharing: permissions.allowCrossSchoolSharing,
        guardianConsentRequired: matchedSchool?.guardianConsentRequired ?? false,
        targetLanguage: policyLang,
        question:
          policyQuestion.trim() ||
          'Explain what students, teachers, and admins can and cannot do under this school policy.',
      });
      setPolicyAiResult(res.assistance);
      notify(`Translated and explained campus policy in ${policyLang}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Policy Assistant failed.', 'error');
    } finally {
      setPolicyAiBusy(false);
    }
  };

  const handleRunOAuthVerifier = async () => {
    setVerifyBusy(true);
    try {
      const res = await fetch('/api/org-policy/verify');
      if (!res.ok) throw new Error(`Verifier returned HTTP ${res.status}`);
      const data = (await res.json()) as OAuthVerifyResult;
      setVerifyResult(data);
      if (isAdmin && data.auditedAt) {
        await upsertGovernanceSettings(user, { lastOAuthAuditAt: data.auditedAt }).catch(() => {});
        setLastOAuthAuditAt(data.auditedAt);
      }
      notify(`Live OAuth Verification Audit: ${data.scorePct}% ready.`, data.ok ? 'success' : 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Live OAuth verification failed.', 'error');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleTestScopePopup = async (tier: 'tier1' | 'tier2') => {
    setScopeTestBusy(tier);
    try {
      await connectWorkspaceScopes(tier === 'tier1' ? 'tier1' : 'calendar_gmail');
      notify(
        tier === 'tier1'
          ? 'Tier 1 Core Workspace OAuth consent succeeded!'
          : 'Tier 2 Restricted Gmail/Calendar OAuth consent succeeded!',
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Workspace OAuth popup cancelled or blocked.', 'error');
    } finally {
      setScopeTestBusy(null);
    }
  };

  const handleSaveMicrosoftConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!msMultiTenant && !msTenantId.trim()) {
      notify('Enter an Azure Entra Directory (Tenant) ID when Single-Tenant mode is selected.', 'error');
      return;
    }
    setSavingMsConfig(true);
    try {
      const domains = msDomainsInput
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      await upsertGovernanceSettings(user, {
        microsoftMultiTenant: msMultiTenant,
        microsoftTenantId: msMultiTenant ? '' : msTenantId.trim(),
        microsoftAllowedDomains: domains,
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'UPDATE_MICROSOFT_ENTRA_CONFIG',
        targetCollection: 'systemSettings',
        targetId: 'governance',
        details: `Microsoft Entra mode: ${msMultiTenant ? 'Multi-tenant' : `Single-tenant (${msTenantId.trim()})`} · Domains: ${domains.join(', ') || 'All verified'}`,
      });
      notify('Microsoft Entra ID configuration saved to campus governance.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save Microsoft Entra config.', 'error');
    } finally {
      setSavingMsConfig(false);
    }
  };

  const handleTestMicrosoftSignIn = async () => {
    setMsTestBusy(true);
    try {
      const result = await testMicrosoftSignInDiagnostic({
        multiTenant: msMultiTenant,
        tenantId: msMultiTenant ? undefined : msTenantId.trim() || undefined,
      });
      setMsDiagnostic(result);
      notify(result.message, result.ok ? 'success' : 'error');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Microsoft Entra diagnostic failed.';
      setMsDiagnostic({ ok: false, code: 'error', message: msg });
      notify(msg, 'error');
    } finally {
      setMsTestBusy(false);
    }
  };

  const handleRunAiDiagnostics = async () => {
    setAiDiagBusy(true);
    try {
      const res = await testServerAIDiagnostics();
      setAiDiagResult({ ok: true, model: res.model, latencyMs: res.latencyMs });
      notify(`Live Gemini AI (${res.model}) responded in ${res.latencyMs}ms.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Live AI diagnostics failed.';
      setAiDiagResult({ ok: false, error: msg });
      notify(msg, 'error');
    } finally {
      setAiDiagBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Trust Center Hero */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-5 p-6">
        <div className="flex items-center gap-4">
          <MemphisIllustration
            scene="trust"
            className="hidden h-24 w-32 shrink-0 md:block"
            imgClassName="h-full w-full object-contain bg-white p-1"
          />
          <div>
            <div className={`text-xs font-semibold uppercase tracking-wider ${palette.primaryText}`}>
              Zero-Trust Academic Security &amp; Identity Verification
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              EduPulse Trust Center, OAuth Verifier &amp; Entra Wizard
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Inspect campus policy posture, translate school rules with AI, verify live Google OAuth compliance routes,
              and configure Microsoft Entra ID SSO for Firebase Authentication.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigateTab('legal')}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <FileCheck2 className="h-4 w-4" />
          <span>Privacy, Terms &amp; AUP</span>
        </button>
      </div>

      {/* Verification & Active Organization Policy Posture */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="glass-card p-5">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
            <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Your Identity &amp; Campus Verification Posture</span>
          </h3>
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Verified Sign-In Provider</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {permissions.authProvider === 'microsoft.com' ? 'Microsoft Entra ID' : 'Google Account'} ·{' '}
                {permissions.isManagedOrg ? 'Campus Account' : 'Personal Account'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Verification Status</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {user.schoolAccountVerified || permissions.isManagedOrg ? 'Campus Verified' : 'Identity Verified'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Workspace Connections</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {permissions.canConnectWorkspaceTier2
                  ? 'Full Academic & Comms Enabled'
                  : 'Standard Classroom Tools'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">AI Studio Access</span>
              <span className="font-semibold text-blue-700 dark:text-blue-400">
                {permissions.canUseAiStudio
                  ? aiPrivilege?.priorityTier === 'EXECUTIVE'
                    ? 'Executive Access'
                    : 'Active & Ready'
                  : 'Disabled by Campus'}
              </span>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={aiDiagBusy}
              onClick={() => void handleRunAiDiagnostics()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>{aiDiagBusy ? 'Testing Gemini AI...' : 'Test Live AI Engine'}</span>
            </button>
            {aiDiagResult && (
              <span
                className={`text-[11px] font-mono font-semibold ${
                  aiDiagResult.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {aiDiagResult.ok
                  ? `${aiDiagResult.model} · ${aiDiagResult.latencyMs}ms OK`
                  : aiDiagResult.error}
              </span>
            )}
          </div>
        </div>

        {/* Contacted School Policy & Acknowledgement Card */}
        <div className="glass-card p-5">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
            <GlobeLock className={`h-4 w-4 ${palette.primaryText}`} />
            <span>Active Organization Policy &amp; Compliance</span>
          </h3>
          {matchedSchool ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <BrandLogo
                  src={resolveSchoolLogo({ school: matchedSchool, schools }).src}
                  alt={matchedSchool.name}
                  schoolName={matchedSchool.name}
                  schoolCode={matchedSchool.code}
                  className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {matchedSchool.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {matchedSchool.domain}
                    {matchedSchool.city ? ` · ${matchedSchool.city}` : ''}
                    {matchedSchool.country ? `, ${matchedSchool.country}` : ''}
                  </div>
                </div>
                {isPolicyAcknowledged ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Signed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Pending</span>
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {matchedSchool.policyAgreementSummary ||
                  'Institutional privacy rules, Socratic AI guardrails, and verified classroom data access apply.'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {user.role !== 'STUDENT' ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('global_schools')}
                    className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Change or Connect Another Global School
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <Lock className="h-3 w-3" />
                    <span>Locked to your assigned school domain</span>
                  </span>
                )}
                {!isPolicyAcknowledged && (
                  <button
                    type="button"
                    disabled={acknowledging}
                    onClick={handleAcknowledgeActivePolicy}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
                  >
                    {acknowledging ? 'Recording...' : 'Acknowledge School Policy'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              {user.role === 'STUDENT'
                ? 'Your campus domain and privacy framework appear here once verified by your school.'
                : 'No partner campus matched yet. Visit Global Schools to search worldwide schools or enter a private join code.'}
            </p>
          )}
        </div>
      </div>

      {/* AI Policy Translator & School Rule Assistant */}
      <div className="glass-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
                <Languages className={`h-4 w-4 ${palette.primaryText}`} />
                <span>AI Policy Translator &amp; School Rule Assistant</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Translate {matchedSchool?.name || 'EduPulse'} privacy frameworks and ask questions about AI usage, messaging, or guardian rules in your preferred language.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleRunPolicyAssistant} className="mt-4 grid gap-3 text-xs sm:grid-cols-12">
          <select
            value={policyLang}
            onChange={(e) => setPolicyLang(e.target.value)}
            aria-label="Target language for policy translation"
            className="sm:col-span-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="English">English</option>
            <option value="French">French (Français)</option>
            <option value="Kinyarwanda">Kinyarwanda</option>
            <option value="Swahili">Swahili (Kiswahili)</option>
            <option value="Spanish">Spanish (Español)</option>
            <option value="Arabic">Arabic (العربية)</option>
          </select>
          <input
            value={policyQuestion}
            onChange={(e) => setPolicyQuestion(e.target.value)}
            placeholder="Ask a rule question (e.g. Can students message external schools or use AI Studio?)"
            className="sm:col-span-7 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={policyAiBusy || !permissions.canUseAiStudio}
            className={`sm:col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{policyAiBusy ? 'Translating...' : 'Ask Policy AI'}</span>
          </button>
        </form>

        {policyAiResult && (
          <div className="mt-4 space-y-3 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4 text-xs dark:border-blue-900/50 dark:bg-blue-950/20">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">
                Policy Summary ({policyLang})
              </div>
              <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                {policyAiResult.translatedSummary}
              </p>
            </div>
            {policyAiResult.answer && (
              <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="font-bold text-slate-900 dark:text-white">Rule Guidance Answer</div>
                <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">{policyAiResult.answer}</p>
              </div>
            )}
            {policyAiResult.keyRules.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {policyAiResult.keyRules.map((rule, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span className="text-slate-700 dark:text-slate-300">{rule}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Google OAuth Compliance Verifier + Microsoft Entra ID Wizard */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Live Google OAuth Compliance Verifier */}
        <div className="glass-card space-y-4 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span>Live Google OAuth Compliance Verifier</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Probes live verification URLs, Client ID parity, incremental scopes &amp; API readiness.
                {lastOAuthAuditAt ? ` Last admin audit: ${lastOAuthAuditAt.slice(0, 16).replace('T', ' ')}` : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={handleRunOAuthVerifier}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
              <span>{verifyBusy ? 'Auditing...' : 'Run Live Audit'}</span>
            </button>
          </div>

          {verifyResult && (
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                <span className="font-semibold text-slate-900 dark:text-white">
                  OAuth Verification Readiness Score
                </span>
                <span
                  className={`font-mono font-bold ${
                    verifyResult.scorePct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
                  }`}
                >
                  {verifyResult.scorePct}% ({verifyResult.checks.filter((c) => c.passed).length}/{verifyResult.checks.length})
                </span>
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {verifyResult.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-white/80 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white">{chk.label}</div>
                      <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">{chk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={scopeTestBusy !== null}
              onClick={() => handleTestScopePopup('tier1')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {scopeTestBusy === 'tier1' ? 'Testing Tier 1...' : 'Test Tier 1 Workspace Consent'}
            </button>
            <button
              type="button"
              disabled={scopeTestBusy !== null || !permissions.canConnectWorkspaceTier2}
              onClick={() => handleTestScopePopup('tier2')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {scopeTestBusy === 'tier2'
                ? 'Testing Tier 2...'
                : permissions.canConnectWorkspaceTier2
                ? 'Test Tier 2 Restricted Consent'
                : 'Tier 2 Locked by School Policy'}
            </button>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-semibold">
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
          )}
        </div>

        {/* Microsoft Entra ID Tenant Policy */}
        <div className="glass-card space-y-4 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Microsoft Entra ID Campus Tenant Policy</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Manage school Microsoft 365 / Entra ID tenant allowlists and institutional sign-in policy.
              </p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Institutional SSO Verification Standard
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Users sign in with least-privilege identity scopes (<span className="font-mono">openid</span>,{' '}
              <span className="font-mono">profile</span>, <span className="font-mono">email</span>,{' '}
              <span className="font-mono">User.Read</span>) and are matched to school policies automatically.
            </div>
          </div>

          <form onSubmit={handleSaveMicrosoftConfig} className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="ms_tenant_mode"
                  checked={msMultiTenant}
                  disabled={!isAdmin}
                  onChange={() => setMsMultiTenant(true)}
                />
                <span>Multi-Tenant (All School M365 Tenants)</span>
              </label>
              <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="ms_tenant_mode"
                  checked={!msMultiTenant}
                  disabled={!isAdmin}
                  onChange={() => setMsMultiTenant(false)}
                />
                <span>Single-Tenant Directory ID</span>
              </label>
            </div>

            {!msMultiTenant && (
              <input
                value={msTenantId}
                disabled={!isAdmin}
                onChange={(e) => setMsTenantId(e.target.value)}
                placeholder="Azure Entra Directory (Tenant) ID e.g. 72f988bf-..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            )}

            <input
              value={msDomainsInput}
              disabled={!isAdmin}
              onChange={(e) => setMsDomainsInput(e.target.value)}
              placeholder="Optional allowed Microsoft school domains (comma-separated, e.g. ksa.edu, school.org)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />

            <div className="flex flex-wrap gap-2">
              {isAdmin && (
                <button
                  type="submit"
                  disabled={savingMsConfig}
                  className={`rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {savingMsConfig ? 'Saving...' : 'Save Entra Policy'}
                </button>
              )}
              <button
                type="button"
                disabled={msTestBusy}
                onClick={handleTestMicrosoftSignIn}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                <span>{msTestBusy ? 'Testing Entra Popup...' : 'Test Microsoft Entra Sign-In'}</span>
              </button>
            </div>
          </form>

          {msDiagnostic && (
            <div
              className={`rounded-xl border p-3 text-[11px] ${
                msDiagnostic.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {msDiagnostic.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                )}
                <div>
                  <div className="font-bold">
                    {msDiagnostic.ok ? 'Microsoft Entra Ready' : `Action Required (${msDiagnostic.code})`}
                  </div>
                  <p className="mt-0.5 leading-relaxed">{msDiagnostic.message}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Zero-Trust Architecture Guarantees */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            icon: Database,
            title: 'PII Split Isolation',
            body: 'Phone numbers, addresses, and guardian contacts reside in /userPrivate/{uid} and are inaccessible to peers or ordinary faculty.',
          },
          {
            icon: Lock,
            title: 'StudentWell Confidentiality',
            body: 'Personal mood reflections in /wellbeingEntries are strictly owner-only. Counselor tickets isolate to verified counselors and administrators.',
          },
          {
            icon: KeyRound,
            title: 'Zero-Enumeration Join Codes',
            body: 'Private campus codes are hashed via SHA-256 into /schoolJoinCodes/{hash}; non-admins cannot list or enumerate campus invite codes.',
          },
          {
            icon: Sparkles,
            title: 'Server-Verified AI Governance',
            body: 'Every Gemini API request verifies Firebase ID tokens, email_verified status, school AI toggles, and per-email Admin privilege limits server-side.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="glass-card p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400">
                <Icon className="h-5 w-5" />
              </div>
              <h4 className="mt-3 font-display text-sm font-bold text-slate-900 dark:text-white">{card.title}</h4>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{card.body}</p>
            </div>
          );
        })}
      </div>

      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>
            Google Workspace API data is strictly used for classroom &amp; study workflows in compliance with Google API
            Services User Data Policy (Limited Use). Campus Leaderboard stores display names &amp; scores only—zero email addresses.
          </span>
        </div>
      </div>
    </div>
  );
};
