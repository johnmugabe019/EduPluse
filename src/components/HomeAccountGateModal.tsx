import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  LogOut,
  MailCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLogo, getSchoolLogoUrl } from '../lib/branding';
import { verifyAndLinkHomeToSchoolAccount } from '../lib/firestoreService';
import { isConfidentialOptionalEmail, isPersonalDomain } from '../lib/policyEngine';
import { ToastKind } from '../lib/roleTheme';
import { DetectedDomainInstitution, UserProfile } from '../types/academic';
import { CorporateMemphisCharacterScene } from './MemphisIllustration';

export const HomeAccountGateModal: React.FC<{
  user: UserProfile;
  isPreview?: boolean;
  onClosePreview?: () => void;
  onSkipOptional?: () => void;
  onVerified: (result: { schoolId: string; schoolName: string; linkedSchoolEmail?: string }) => void;
  onSignOut: () => void;
  notify: (message: string, kind?: ToastKind) => void;
}> = ({ user, isPreview = false, onClosePreview, onSkipOptional, onVerified, onSignOut, notify }) => {
  const [schoolEmail, setSchoolEmail] = useState(user.linkedSchoolEmail || '');
  const [joinCode, setJoinCode] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [detectedOrg, setDetectedOrg] = useState<DetectedDomainInstitution | null>(null);
  const [agreePolicy, setAgreePolicy] = useState(false);
  const [mode, setMode] = useState<'EMAIL' | 'JOIN_CODE'>('EMAIL');
  const [allowOptionalSkip, setAllowOptionalSkip] = useState(false);

  useEffect(() => {
    let cancelled = false;
    isConfidentialOptionalEmail(user.email)
      .then((ok) => {
        if (!cancelled) setAllowOptionalSkip(ok);
      })
      .catch(() => {
        if (!cancelled) setAllowOptionalSkip(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.email]);

  const handleDetectSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = schoolEmail.trim().toLowerCase();
    if (!clean.includes('@')) {
      notify('Enter your full school email (e.g., student@school.edu or @school.org).', 'error');
      return;
    }
    const domain = clean.split('@')[1] || '';
    if (isPersonalDomain(domain)) {
      notify('Enter an institutional (.edu, .org, or school) account—not a personal email.', 'error');
      return;
    }

    setDetecting(true);
    try {
      const res = await fetch('/api/schools/detect-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean, domain }),
      });
      const data = (await res.json()) as { detected?: DetectedDomainInstitution; error?: string };
      if (!res.ok || !data.detected) {
        throw new Error(data.error || 'Could not look up that school domain.');
      }
      setDetectedOrg(data.detected);
      notify(`Detected ${data.detected.schoolName} (${data.detected.domain}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to detect school domain.', 'error');
    } finally {
      setDetecting(false);
    }
  };

  const handleCompleteVerification = async () => {
    if (!agreePolicy) {
      notify('Review and check the school policy agreement first.', 'error');
      return;
    }
    if (isPreview) {
      notify('Preview mode only: home gate check succeeded.', 'info');
      onClosePreview?.();
      return;
    }
    setSubmitting(true);
    try {
      const result = await verifyAndLinkHomeToSchoolAccount(user, {
        linkedEmail: mode === 'EMAIL' ? schoolEmail : schoolEmail || undefined,
        detectedOrg: detectedOrg || undefined,
        joinCode: mode === 'JOIN_CODE' ? joinCode : undefined,
        agreePolicy,
      });
      onVerified(result);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Verification failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const logoPreviewSrc = detectedOrg
    ? detectedOrg.logoUrl || getSchoolLogoUrl(detectedOrg.domain, detectedOrg.schoolName, detectedOrg.code)
    : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Link Your School Account"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 px-4 py-10 text-slate-900 backdrop-blur-xs dark:text-slate-100"
    >
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Auto-Detect &amp; Link Your School
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Signed in with your personal email ({user.email}) · Connect your school to unlock campus workspaces
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isPreview && onClosePreview && (
              <button
                type="button"
                onClick={onClosePreview}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close Preview</span>
              </button>
            )}
            {!isPreview && (
              <button
                type="button"
                onClick={() => {
                  if (!allowOptionalSkip && typeof window !== 'undefined') {
                    try {
                      window.sessionStorage.setItem('edupulse_personal_login_attempt', '1');
                    } catch {
                      // Ignore storage restriction
                    }
                  }
                  onSignOut();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>

        <CorporateMemphisCharacterScene
          pose={detectedOrg ? 'campus_gate' : 'login'}
          domainBrand={
            detectedOrg
              ? {
                  schoolName: detectedOrg.schoolName,
                  domain: detectedOrg.domain,
                  code: detectedOrg.code,
                  isCustomDomain: !detectedOrg.isPersonalDomain,
                }
              : undefined
          }
          className="mt-4 h-36 w-full"
        />

        {/* Mode Selector */}
        <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setMode('EMAIL')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'EMAIL'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <MailCheck className="h-3.5 w-3.5" />
            <span>Auto-Detect School Email</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('JOIN_CODE')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'JOIN_CODE'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Use Private Join Code</span>
          </button>
        </div>

        {mode === 'EMAIL' ? (
          <div className="mt-6 space-y-5">
            <form onSubmit={handleDetectSchool} className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                School Email Address (.edu, .org, or campus domain)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  value={schoolEmail}
                  onChange={(e) => {
                    setSchoolEmail(e.target.value);
                    setDetectedOrg(null);
                  }}
                  placeholder="name@school.edu or name@hopehavenschool.org"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={detecting || !schoolEmail.trim()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-emerald-700 dark:hover:bg-emerald-600"
                >
                  <Building2 className="h-3.5 w-3.5" />
                  <span>{detecting ? 'Detecting...' : 'Detect School'}</span>
                </button>
              </div>
            </form>

            {detectedOrg && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="flex items-center gap-3">
                  {logoPreviewSrc && (
                    <BrandLogo
                      src={logoPreviewSrc}
                      alt={detectedOrg.schoolName}
                      schoolName={detectedOrg.schoolName}
                      schoolCode={detectedOrg.code}
                      className="h-12 w-12 rounded-xl border border-slate-200 bg-white p-1 object-contain"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                      <span>{detectedOrg.schoolName}</span>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      {detectedOrg.domain}
                      {detectedOrg.city ? ` · ${detectedOrg.city}` : ''}
                      {detectedOrg.country ? `, ${detectedOrg.country}` : ''}
                    </div>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {detectedOrg.policySummary}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Admin Private Join Code
            </label>
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g., KSA-492B-81XQ"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Your school administrator provides this private code to verify personal home access.
            </p>
          </div>
        )}

        <label className="mt-6 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
          <input
            type="checkbox"
            checked={agreePolicy}
            onChange={(e) => setAgreePolicy(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
          />
          <span>
            I confirm this home account belongs to an authorized member of the linked campus and I agree to follow school data-protection, academic honesty, and Socratic AI guidelines.
          </span>
        </label>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          {allowOptionalSkip && onSkipOptional && !isPreview && (
            <button
              type="button"
              onClick={onSkipOptional}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Continue Without Linking
            </button>
          )}
          <button
            type="button"
            disabled={
              submitting ||
              !agreePolicy ||
              (mode === 'EMAIL' && !detectedOrg) ||
              (mode === 'JOIN_CODE' && joinCode.trim().length < 6)
            }
            onClick={handleCompleteVerification}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>
              {submitting
                ? 'Linking Campus...'
                : isPreview
                ? 'Test Unlock Home Hub'
                : 'Verify & Unlock Home Hub'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
