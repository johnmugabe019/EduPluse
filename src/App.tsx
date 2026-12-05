/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useEffect, useState } from 'react';
import { ShieldAlert, LogOut, ArrowLeft, AlertTriangle, ExternalLink, X } from 'lucide-react';
import {
  logoutSchoolSession,
  subscribeSchoolAuth,
  testFirestoreConnection,
} from './lib/firebase';
import { ensureSchoolUserProfile } from './lib/firestoreService';
import { detectAccountIdentity } from './lib/policyEngine';
import {
  isConnectivityOrServerFailure,
  reportPortalError,
  setAuthVerificationPending,
  setBrowserOfflineState,
} from './lib/portalActivityBus';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PortalShell } from './components/PortalShell';
import {
  EduPulseVideoLoaderOverlay,
  GlobalPortalErrorOverlay,
} from './components/PortalStatusOverlays';
import { LegalDocumentContent, PublicPages, PublicPageView } from './components/PublicPages';
import { UserProfile } from './types/academic';

const PUBLIC_PATHS: Record<PublicPageView, string> = {
  landing: '/',
  login: '/login',
  privacy: '/privacy',
  terms: '/terms',
  aup: '/aup',
  help: '/help',
};

function pathToPublicView(pathname: string): PublicPageView {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (clean === '/privacy') return 'privacy';
  if (clean === '/terms') return 'terms';
  if (clean === '/aup') return 'aup';
  if (clean === '/help') return 'help';
  if (clean === '/login') return 'login';
  return 'landing';
}

function isDirectLegalPath(view: PublicPageView): view is 'privacy' | 'terms' | 'aup' {
  return view === 'privacy' || view === 'terms' || view === 'aup';
}

function AppRoot() {
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem('edupulse_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return false;
  });
  const [publicView, setPublicView] = useState<PublicPageView>(() =>
    typeof window !== 'undefined' ? pathToPublicView(window.location.pathname) : 'landing'
  );
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [domainError, setDomainError] = useState<string | null>(null);

  const navigatePublic = (view: PublicPageView) => {
    setPublicView(view);
    if (typeof window !== 'undefined') {
      const target = PUBLIC_PATHS[view] || '/';
      if (window.location.pathname !== target) {
        window.history.pushState({}, '', target);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('edupulse_theme', dark ? 'dark' : 'light');
    }
  }, [dark]);

  useEffect(() => {
    const onPopState = () => {
      setPublicView(pathToPublicView(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let disposed = false;
    let authRunSeq = 0;

    const initialConnectionReady = testFirestoreConnection().catch(() => ({ ok: false }));
    setAuthVerificationPending(true, 'Verifying your partner school session & role...');

    const unsub = subscribeSchoolAuth(
      async (authUser) => {
        const runId = ++authRunSeq;
        if (!authUser) {
          if (!disposed) {
            setUserProfile(null);
            setAuthReady(true);
            setAuthVerificationPending(false);
          }
          return;
        }
        try {
          if (!disposed) {
            setAuthVerificationPending(true, 'Authenticating your EduPulse role & campus profile...');
          }
          await initialConnectionReady;
          if (disposed || authRunSeq !== runId) return;
          const profile = await ensureSchoolUserProfile(authUser);
          if (disposed || authRunSeq !== runId) return;
          setUserProfile(profile);
          setDomainError(null);
          if (typeof window !== 'undefined' && window.location.pathname === '/login') {
            window.history.replaceState({}, '', '/');
          }
        } catch (err: unknown) {
          if (disposed || authRunSeq !== runId) return;
          const errMessage =
            err instanceof Error
              ? err.message
              : 'Unable to load your EduPulse school profile. Please try again.';
          setDomainError(errMessage);
          if (isConnectivityOrServerFailure(err)) {
            reportPortalError({
              title: 'Sign-In Verification Interrupted',
              message: errMessage,
              code: 'AUTH_VERIFY_ERR',
              category: 'NETWORK',
              source: 'Role Authenticator',
              onRetry: () => window.location.reload(),
            });
          }
          await logoutSchoolSession();
          if (!disposed && authRunSeq === runId) {
            setUserProfile(null);
          }
        } finally {
          if (!disposed && authRunSeq === runId) {
            setAuthReady(true);
            setAuthVerificationPending(false);
          }
        }
      },
      (reason) => {
        ++authRunSeq;
        if (!disposed) {
          setDomainError(reason);
          navigatePublic('login');
          setUserProfile(null);
          setAuthReady(true);
          setAuthVerificationPending(false);
        }
      }
    );

    return () => {
      disposed = true;
      setAuthVerificationPending(false);
      unsub();
    };
  }, []);

  // Always serve direct crawler-accessible legal pages (/privacy, /terms, /aup) cleanly
  if (isDirectLegalPath(publicView) && userProfile) {
    return (
      <div className="glass-canvas hero-grid-bg min-h-screen px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-3xl glass-card p-7 sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {publicView === 'privacy'
                ? 'Privacy & Data Protection Policy'
                : publicView === 'terms'
                ? 'Terms of Service'
                : 'Acceptable Use Policy'}
            </h1>
            <button
              type="button"
              onClick={() => navigatePublic('landing')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return to EduPulse Portal</span>
            </button>
          </div>
          <div className="mt-6">
            <LegalDocumentContent section={publicView} />
          </div>
        </div>
      </div>
    );
  }

  if (!authReady && !isDirectLegalPath(publicView) && publicView !== 'help') {
    return (
      <div className="glass-canvas hero-grid-bg min-h-screen">
        <EduPulseVideoLoaderOverlay
          forceVisible
          label="Verifying EduPulse Session & Role"
          subtitle="Collecting your verified identity, campus domain, and active role permissions..."
        />
      </div>
    );
  }

  if (!userProfile) {
    return (
      <PublicPages
        view={publicView}
        onNavigate={navigatePublic}
        domainError={domainError}
        onClearError={() => setDomainError(null)}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
      />
    );
  }

  if (userProfile.status !== 'ACTIVE') {
    const identity = detectAccountIdentity({
      email: userProfile.email,
      fallbackProvider: userProfile.authProvider,
      fallbackAccountKind: userProfile.accountKind,
      fallbackOrgDomain: userProfile.orgDomain,
    });
    return (
      <div className="glass-canvas hero-grid-bg flex min-h-screen items-center justify-center p-6">
        <div className="glass-card w-full max-w-lg p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Account Status: {userProfile.status}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Your EduPulse account (<span className="font-mono">{userProfile.email}</span>) is currently marked{' '}
            <strong>{userProfile.status}</strong> by an administrator. Interactive modules, Gemini AI Studio, and
            Workspace sync are paused until your status returns to <strong>ACTIVE</strong>.
          </p>
          <div className="mt-5 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50/70 text-left text-xs text-slate-700 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Account Type</span>
              <span className="font-semibold text-slate-900 dark:text-white">{identity.accountKind}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Organization Domain</span>
              <span className="font-mono font-medium text-slate-900 dark:text-white">{identity.orgDomain}</span>
            </div>
            {userProfile.policyStatusReason && (
              <div className="px-4 py-2.5">
                <span className="text-slate-500 dark:text-slate-400">Policy Note:</span>{' '}
                <span>{userProfile.policyStatusReason}</span>
              </div>
            )}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigatePublic('privacy')}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => logoutSchoolSession()}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <PortalShell
      user={userProfile}
      dark={dark}
      onToggleDark={() => setDark((d) => !d)}
    />
  );
}

export default function App() {
  const [quotaBannerVisible, setQuotaBannerVisible] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaBannerVisible(true);
    const onOffline = () => setBrowserOfflineState(true);
    const onOnline = () => setBrowserOfflineState(false);
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg = reason instanceof Error ? reason.message : String(reason || '');
      if (/ResizeObserver|WebSocket|vite|hmr/i.test(msg)) return;
      if (isConnectivityOrServerFailure(reason)) {
        reportPortalError({
          title: 'Network or Campus Service Error',
          message:
            msg ||
            'A connection interruption occurred while reaching EduPulse services. Check Wi-Fi or contact Campus IT Support.',
          code: 'NET_REJECT',
          category: 'NETWORK',
          source: 'Portal Network Monitor',
        });
      }
    };
    window.addEventListener('gmp-quota-exceeded', onQuota);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuota);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  return (
    <ErrorBoundary>
      <EduPulseVideoLoaderOverlay />
      <GlobalPortalErrorOverlay />
      {quotaBannerVisible && (
        <div
          role="alert"
          className="sticky top-0 z-50 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950 shadow-sm dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-100"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Google Maps demo quota exceeded</strong> — switch to your own Google Cloud project in AI Studio to keep live global map tiles and Places queries running.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100"
              >
                <span>Quota Resolution Guide</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => setQuotaBannerVisible(false)}
                className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/70 dark:text-amber-300 dark:hover:bg-amber-900"
                aria-label="Dismiss Google Maps quota notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
      <AppRoot />
    </ErrorBoundary>
  );
}
