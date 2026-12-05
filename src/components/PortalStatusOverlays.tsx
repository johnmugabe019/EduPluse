import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import {
  clearPortalError,
  PortalErrorDescriptor,
  usePortalOverlayState,
} from '../lib/portalActivityBus';
import { UserProfile } from '../types/academic';
import { FlatCampusArtScene } from './MemphisIllustration';

export const EDUPULSE_LOADING_VIDEO_SRC = '/assets/aistudio/Untitled_video__2__627d79b5.mp4';
export const EDUPULSE_NETWORK_ERROR_IMG_SRC = '/assets/aistudio/image_9f23847c.png';

export const EduPulseVideoLoaderOverlay: React.FC<{
  forceVisible?: boolean;
  label?: string;
  subtitle?: string;
}> = ({ forceVisible = false, label, subtitle }) => {
  const overlay = usePortalOverlayState();
  const visible = forceVisible || overlay.showVideoLoader;
  const [videoFailed, setVideoFailed] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!visible) {
      setElapsedSec(0);
      return;
    }
    const baseTime = overlay.loaderStartedAt || Date.now();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - baseTime) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [visible, overlay.loaderStartedAt]);

  if (!visible) return null;

  const activeTitle =
    label ||
    (overlay.authPending
      ? 'Verifying Role & Campus Identity'
      : overlay.activeRequestLabel || 'Processing EduPulse Request');

  const activeSubtitle =
    subtitle ||
    (overlay.authPending
      ? 'Checking your institution domain, active role permissions, and synced workspace profile.'
      : 'Syncing campus records and fast AI services. Please wait a moment...');

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900">
        <div className="relative aspect-video w-full overflow-hidden border-b border-slate-100 bg-[#F5F6F8] dark:border-slate-800">
          {!videoFailed ? (
            <video
              src={EDUPULSE_LOADING_VIDEO_SRC}
              autoPlay
              muted
              loop
              playsInline
              onError={() => setVideoFailed(true)}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#F5F6F8]">
              <div className="relative flex h-16 w-16 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-blue-500/25" />
                <span className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-blue-600 bg-white font-display text-lg font-extrabold text-blue-700">
                  eD
                </span>
              </div>
              <span className="text-[11px] font-semibold text-slate-600">EduPulse Interschool Ecosystem</span>
            </div>
          )}
          <div className="absolute right-3 top-3 rounded-lg border border-slate-200/90 bg-white/90 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-700 shadow-xs backdrop-blur-xs">
            {elapsedSec}s
          </div>
        </div>

        <div className="px-6 pb-6 pt-4 text-center">
          <h3 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            {activeTitle}
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{activeSubtitle}</p>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-blue-600 via-sky-500 to-indigo-600" />
          </div>
        </div>
      </div>
    </div>
  );
};

export const CampusNetworkErrorCard: React.FC<{
  title?: string;
  message: string;
  code?: string;
  source?: string;
  onRetry?: () => void;
  onReload?: () => void;
  onDismiss?: () => void;
  compact?: boolean;
}> = ({
  title = 'Connection or Service Interrupted',
  message,
  code = 'NET_ERR',
  source,
  onRetry,
  onReload,
  onDismiss,
  compact = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyDiagnostic = () => {
    const snippet = `EduPulse Support Diagnostic | Code: ${code}${source ? ` | Module: ${source}` : ''} | Message: ${message} | Time: ${new Date().toISOString()}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(snippet).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }).catch(() => {});
    }
  };

  return (
    <div
      role="alert"
      className={`w-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-700/80 dark:bg-slate-900 ${
        compact ? 'max-w-xl p-5' : 'max-w-2xl p-6 sm:p-8'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
            <WifiOff className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h2>
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              Connect to Wi-Fi or contact Campus IT Support to resolve
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error alert"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70">
        {!imgFailed ? (
          <img
            src={EDUPULSE_NETWORK_ERROR_IMG_SRC}
            alt="EduPulse network or system alert — check Wi-Fi or contact Campus IT Support"
            onError={() => setImgFailed(true)}
            className={`${compact ? 'max-h-48' : 'max-h-60'} w-full object-contain bg-white`}
          />
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center">
            <WifiOff className="h-8 w-8 text-rose-500" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Network or Campus Server Unreachable
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
        <p className="font-medium text-slate-900 dark:text-white">{message}</p>
        <div className="mt-3 grid gap-2 border-t border-slate-200/80 pt-3 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400 sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Verify your campus Wi-Fi or mobile internet is active and connected.</span>
          </div>
          <div className="flex items-start gap-2">
            <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              If Wi-Fi is working, send diagnostic code <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{code}</span> to Campus IT Support.
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Connection</span>
            </button>
          )}
          <button
            type="button"
            onClick={onReload || (() => window.location.reload())}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reload Portal</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyDiagnostic}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied IT Code' : `Copy Code (${code})`}</span>
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              Continue Working
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const GlobalPortalErrorOverlay: React.FC = () => {
  const overlay = usePortalOverlayState();
  const activeError: PortalErrorDescriptor | null = overlay.activeError;

  if (!activeError) return null;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <CampusNetworkErrorCard
        title={activeError.title}
        message={activeError.message}
        code={activeError.code || 'NET_ERR'}
        source={activeError.source}
        onRetry={() => {
          if (activeError.onRetry) {
            activeError.onRetry();
          } else {
            clearPortalError();
          }
        }}
        onDismiss={() => clearPortalError()}
      />
    </div>
  );
};

function getInitials(name: string): string {
  const words = (name || 'EduPulse Member').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0] || 'EP').slice(0, 2).toUpperCase();
}

export const PostSignInWelcomeModal: React.FC<{
  user: UserProfile;
  open: boolean;
  onContinue: () => void;
  classCount?: number;
}> = ({ user, open, onContinue, classCount = 0 }) => {
  const [avatarFailed, setAvatarFailed] = useState(false);

  if (!open) return null;

  const firstName = (user.displayName || user.email.split('@')[0] || 'Member').split(' ')[0];
  const roleLabel =
    user.role === 'ADMINISTRATOR'
      ? 'Administrator'
      : user.role === 'TEACHER'
      ? 'Teacher'
      : 'Student';

  const roleBadgeClasses =
    user.role === 'ADMINISTRATOR'
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
      : user.role === 'TEACHER'
      ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800'
      : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800';

  const orgDomain = user.orgDomain || user.email.split('@')[1] || 'edupulse.edu';
  const authProviderLabel = user.authProvider === 'microsoft.com' ? 'Microsoft 365 SSO' : 'Google Workspace SSO';
  const profileSummary =
    user.role === 'STUDENT'
      ? `${user.gradeLevel || 'Enrolled Learner'} · ${classCount} active class${classCount === 1 ? '' : 'es'}`
      : user.role === 'TEACHER'
      ? `${user.department || 'Academic Faculty'} · ${classCount} managed class${classCount === 1 ? '' : 'es'}`
      : `${user.department || 'Institutional Governance'} · Campus Administrator`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edupulse-welcome-title"
      className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900">
        {/* Compact Corporate Memphis Header Strip */}
        <div className="relative h-28 w-full overflow-hidden border-b border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
          <FlatCampusArtScene
            pose="welcome"
            domainBrand={{
              schoolName: user.schoolName,
              domain: orgDomain,
              code: user.schoolId,
              isCustomDomain: Boolean(user.schoolName && user.schoolName !== 'EduPulse School'),
            }}
            className="h-full w-full rounded-none border-0"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white via-white/10 to-transparent dark:from-slate-900 dark:via-slate-900/10" />
        </div>

        {/* Overlapping Circular User Avatar */}
        <div className="-mt-10 flex flex-col items-center px-7 pb-7 text-center">
          <div className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-white bg-gradient-to-br from-blue-600 to-indigo-700 text-xl font-bold text-white shadow-md dark:border-slate-900">
            {user.photoURL && !avatarFailed ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User profile photo'}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{getInitials(user.displayName || user.email)}</span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${roleBadgeClasses}`}>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Verified {roleLabel}</span>
            </span>
          </div>

          <h2
            id="edupulse-welcome-title"
            className="mt-2.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"
          >
            Welcome, {firstName}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Role authenticated &amp; campus profile loaded
          </p>

          {/* 3 Clean Identity / Role / Profile Info Rows */}
          <div className="mt-5 w-full space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 text-left dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                <UserCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Identity &amp; Domain
                </div>
                <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                  {user.displayName} · <span className="font-mono font-normal">{user.email}</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  @{orgDomain} · {authProviderLabel}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Verified Role &amp; Access
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {roleLabel} ({user.status})
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {user.verificationSource === 'ADMIN_ASSIGNED'
                    ? 'Administrator Provisioned Account'
                    : user.verificationSource === 'DOMAIN_SSO'
                    ? 'Verified Institution Domain'
                    : user.verificationSource === 'PRIVATE_JOIN_CODE'
                    ? 'Campus Join-Code Verified'
                    : 'Signed-In Campus Member'}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
                <Building2 className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Campus Profile
                </div>
                <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                  {user.schoolName || 'EduPulse Inter-School Network'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {profileSummary}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onContinue}
            className="mt-6 w-full rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            Continue to {roleLabel} Portal
          </button>
        </div>
      </div>
    </div>
  );
};
