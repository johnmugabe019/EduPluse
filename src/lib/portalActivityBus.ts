import { useEffect, useState } from 'react';

export interface PortalErrorDescriptor {
  id: string;
  title: string;
  message: string;
  code?: string;
  category: 'NETWORK' | 'AI_SERVICE' | 'DATABASE' | 'AUTH' | 'RUNTIME';
  source?: string;
  timestamp: string;
  canRetry?: boolean;
  onRetry?: (() => void) | null;
}

export interface PortalOverlaySnapshot {
  authPending: boolean;
  authLabel: string;
  activeRequestsCount: number;
  activeRequestLabel: string;
  showVideoLoader: boolean;
  loaderStartedAt: number | null;
  isOffline: boolean;
  activeError: PortalErrorDescriptor | null;
}

interface ActiveTaskEntry {
  id: string;
  label: string;
  startedAt: number;
  suppressGlobalVideo: boolean;
}

const LONG_REQUEST_THRESHOLD_MS = 1400;

let authPendingState = false;
let authLabelState = 'Verifying your school role & campus profile...';
const activeTasks = new Map<string, ActiveTaskEntry>();
let thresholdTimer: ReturnType<typeof setTimeout> | null = null;
let showLongRequestVideo = false;
let loaderStartedAt: number | null = null;
let isOfflineState = typeof navigator !== 'undefined' ? !navigator.onLine : false;
let activeErrorState: PortalErrorDescriptor | null = null;

const listeners = new Set<() => void>();

function buildSnapshot(): PortalOverlaySnapshot {
  const activeEntries = Array.from(activeTasks.values());
  const firstVisibleTask = activeEntries.find((t) => !t.suppressGlobalVideo) || activeEntries[0];
  const hasVisibleVideoTask = activeEntries.some((t) => !t.suppressGlobalVideo);
  const showVideoLoader = authPendingState || (showLongRequestVideo && hasVisibleVideoTask);
  return {
    authPending: authPendingState,
    authLabel: authPendingState
      ? authLabelState
      : firstVisibleTask?.label || 'Processing your EduPulse request...',
    activeRequestsCount: activeTasks.size,
    activeRequestLabel: firstVisibleTask?.label || 'Processing your EduPulse request...',
    showVideoLoader,
    loaderStartedAt,
    isOffline: isOfflineState,
    activeError: activeErrorState,
  };
}

let cachedSnapshot: PortalOverlaySnapshot = buildSnapshot();

function emit() {
  cachedSnapshot = buildSnapshot();
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber failure
    }
  });
}

export function subscribePortalOverlay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPortalOverlaySnapshot(): PortalOverlaySnapshot {
  return cachedSnapshot;
}

export function usePortalOverlayState(): PortalOverlaySnapshot {
  const [snap, setSnap] = useState<PortalOverlaySnapshot>(() => getPortalOverlaySnapshot());
  useEffect(() => {
    setSnap(getPortalOverlaySnapshot());
    return subscribePortalOverlay(() => setSnap(getPortalOverlaySnapshot()));
  }, []);
  return snap;
}

export function setAuthVerificationPending(active: boolean, label?: string): void {
  authPendingState = active;
  if (label) {
    authLabelState = label;
  }
  if (active && !loaderStartedAt) {
    loaderStartedAt = Date.now();
  } else if (!active && !showLongRequestVideo) {
    loaderStartedAt = null;
  }
  emit();
}

export function startAsyncActivity(
  label = 'Working on your EduPulse request...',
  options?: { suppressGlobalVideo?: boolean }
): string {
  const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = Date.now();
  const suppressGlobalVideo = Boolean(options?.suppressGlobalVideo);
  activeTasks.set(id, { id, label, startedAt: now, suppressGlobalVideo });

  const hasNonSuppressed = Array.from(activeTasks.values()).some((t) => !t.suppressGlobalVideo);
  if (hasNonSuppressed && !showLongRequestVideo && !thresholdTimer) {
    thresholdTimer = setTimeout(() => {
      thresholdTimer = null;
      const stillHasBlockingTask = Array.from(activeTasks.values()).some((t) => !t.suppressGlobalVideo);
      if (stillHasBlockingTask) {
        showLongRequestVideo = true;
        if (!loaderStartedAt) loaderStartedAt = Date.now();
        emit();
      }
    }, LONG_REQUEST_THRESHOLD_MS);
  }
  emit();
  return id;
}

export function endAsyncActivity(id: string): void {
  activeTasks.delete(id);
  const stillHasBlockingTask = Array.from(activeTasks.values()).some((t) => !t.suppressGlobalVideo);
  if (!stillHasBlockingTask) {
    if (thresholdTimer) {
      clearTimeout(thresholdTimer);
      thresholdTimer = null;
    }
    showLongRequestVideo = false;
    if (!authPendingState) {
      loaderStartedAt = null;
    }
  }
  emit();
}

export async function trackAsyncActivity<T>(
  label: string,
  fn: () => Promise<T>,
  options?: { suppressGlobalVideo?: boolean }
): Promise<T> {
  const id = startAsyncActivity(label, options);
  try {
    return await fn();
  } finally {
    endAsyncActivity(id);
  }
}

export function setBrowserOfflineState(offline: boolean): void {
  isOfflineState = offline;
  if (offline) {
    activeErrorState = {
      id: `err_offline_${Date.now()}`,
      title: 'No Internet / Wi-Fi Connection',
      message:
        'Your device appears to be offline. Please connect to campus Wi-Fi or mobile data and try again. If Wi-Fi is connected and the issue continues, contact Campus IT Support.',
      code: 'NET_OFFLINE',
      category: 'NETWORK',
      source: 'Browser Network Monitor',
      timestamp: new Date().toISOString(),
      canRetry: true,
      onRetry: () => {
        if (typeof window !== 'undefined' && navigator.onLine) {
          clearPortalError();
        }
      },
    };
  } else if (activeErrorState?.code === 'NET_OFFLINE') {
    activeErrorState = null;
  }
  emit();
}

export function isConnectivityOrServerFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /failed to fetch|networkerror|network error|load failed|err_internet_disconnected|timed out|http 5\d\d|service unavailable|bad gateway|client is offline|unavailable|econnrefused|html page instead of json|non-json/i.test(
    msg
  );
}

export function reportPortalError(input: {
  title?: string;
  message: string;
  code?: string;
  category?: PortalErrorDescriptor['category'];
  source?: string;
  onRetry?: (() => void) | null;
}): void {
  const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
  const category = isOfflineNow ? 'NETWORK' : input.category || 'RUNTIME';
  activeErrorState = {
    id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: isOfflineNow
      ? 'Check Your Wi-Fi Connection'
      : input.title || 'EduPulse Service Interrupted',
    message: isOfflineNow
      ? 'We could not reach EduPulse because your Wi-Fi or internet connection is down. Reconnect to Wi-Fi or contact Campus IT Support if the problem persists.'
      : input.message,
    code: isOfflineNow ? 'NET_OFFLINE' : input.code || 'PORTAL_ERR',
    category,
    source: input.source,
    timestamp: new Date().toISOString(),
    canRetry: Boolean(input.onRetry) || isOfflineNow,
    onRetry: input.onRetry ?? null,
  };
  emit();
}

export function clearPortalError(): void {
  activeErrorState = null;
  emit();
}
