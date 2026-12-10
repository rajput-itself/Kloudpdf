/**
 * @module updateCoordinator
 * @description Centralized silent application update & multi-tab safety coordinator.
 * Never interrupts active PDF workspaces, unsaved edits, OCR, conversions, or downloads.
 */

import type { AppVersionInfo } from '../../vite-env';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const MIN_CHECK_THROTTLE_MS = 15_000;
const RELOAD_GUARD_KEY = 'kloudpdf_reloaded_build_id';
const CHANNEL_NAME = 'kloudpdf-update-sync';

const DEFAULT_VERSION_INFO: AppVersionInfo = {
  version: '1.0.0',
  commitSha: 'dev',
  buildId: 'dev-local',
  buildTimestamp: '',
};

export function getCurrentBuildInfo(): AppVersionInfo {
  try {
    if (typeof __APP_VERSION_INFO__ !== 'undefined' && __APP_VERSION_INFO__?.buildId) {
      return __APP_VERSION_INFO__;
    }
  } catch {
    // Fallback for test environments where Vite define is not injected
  }
  return DEFAULT_VERSION_INFO;
}

const activeBlockers = new Set<string>();
const tabId = `tab_${Math.random().toString(36).slice(2, 10)}`;

let initialized = false;
let lastCheckAt = 0;
let inFlightCheck: Promise<void> | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let pendingBuildId: string | null = null;
let hasReloadScheduled = false;
let channel: BroadcastChannel | null = null;
const busyPeers = new Set<string>();

export function isSafeToUpdate(): boolean {
  return activeBlockers.size === 0 && busyPeers.size === 0;
}

export function setWorkspaceBusy(blockerId: string, busy: boolean): void {
  if (busy) {
    activeBlockers.add(blockerId);
    try {
      channel?.postMessage({ type: 'TAB_BUSY', tabId, busy: true });
    } catch {
      // Ignore BroadcastChannel errors
    }
  } else {
    activeBlockers.delete(blockerId);
    try {
      channel?.postMessage({ type: 'TAB_BUSY', tabId, busy: activeBlockers.size > 0 });
    } catch {
      // Ignore BroadcastChannel errors
    }
    if (activeBlockers.size === 0) {
      void tryApplyPendingUpdate();
    }
  }
}

function alreadyReloadedFor(buildId: string): boolean {
  try {
    return window.sessionStorage.getItem(RELOAD_GUARD_KEY) === buildId;
  } catch {
    return false;
  }
}

function markReloadedFor(buildId: string): void {
  try {
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, buildId);
  } catch {
    // Ignore storage errors
  }
}

function performSafeReload(targetBuildId: string): void {
  if (hasReloadScheduled) return;
  if (!isSafeToUpdate()) return;
  if (alreadyReloadedFor(targetBuildId)) return;

  hasReloadScheduled = true;
  markReloadedFor(targetBuildId);
  window.location.reload();
}

async function queryPeerTabsBusy(): Promise<boolean> {
  if (!channel) return busyPeers.size > 0;
  return new Promise<boolean>((resolve) => {
    try {
      channel?.postMessage({ type: 'PING_BUSY', tabId });
    } catch {
      resolve(busyPeers.size > 0);
      return;
    }
    window.setTimeout(() => {
      resolve(busyPeers.size > 0);
    }, 180);
  });
}

export async function tryApplyPendingUpdate(): Promise<void> {
  if (!isSafeToUpdate()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const waitingWorker = swRegistration?.waiting;
  const installingWorker = swRegistration?.installing;
  const targetBuildId = pendingBuildId;

  // Wait for an in-flight Service Worker installation to complete cleanly first
  if (installingWorker && !waitingWorker) return;
  if (!waitingWorker && !targetBuildId) return;

  const peerBusy = await queryPeerTabsBusy();
  if (peerBusy || !isSafeToUpdate()) return;

  const effectiveBuildId = targetBuildId || `sw-${Date.now()}`;
  if (alreadyReloadedFor(effectiveBuildId)) return;

  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    // controllerchange listener will call performSafeReload
    return;
  }

  if (targetBuildId && targetBuildId !== getCurrentBuildInfo().buildId) {
    performSafeReload(targetBuildId);
  }
}

function watchInstallingWorker(reg: ServiceWorkerRegistration): void {
  const attach = (worker: ServiceWorker | null) => {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        if (!pendingBuildId) {
          pendingBuildId = `sw-installed-${getCurrentBuildInfo().buildId}`;
        }
        void tryApplyPendingUpdate();
      }
    });
  };

  if (reg.waiting && navigator.serviceWorker.controller) {
    if (!pendingBuildId) {
      pendingBuildId = `sw-waiting-${getCurrentBuildInfo().buildId}`;
    }
    void tryApplyPendingUpdate();
  }
  if (reg.installing) {
    attach(reg.installing);
  }
  reg.addEventListener('updatefound', () => {
    attach(reg.installing);
  });
}

export async function checkForUpdates(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!import.meta.env?.PROD) return;

  const now = Date.now();
  if (!force && now - lastCheckAt < MIN_CHECK_THROTTLE_MS) return;
  if (inFlightCheck) return inFlightCheck;

  lastCheckAt = now;
  inFlightCheck = (async () => {
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;

      const remote = (await res.json()) as Partial<AppVersionInfo>;
      const current = getCurrentBuildInfo();
      if (!remote.buildId || remote.buildId === current.buildId) return;

      pendingBuildId = remote.buildId;

      if (swRegistration) {
        try {
          await swRegistration.update();
        } catch {
          // Ignore SW update network error
        }
      }

      if (isSafeToUpdate()) {
        await tryApplyPendingUpdate();
      }
    } catch {
      // Offline or failed check: silently keep current working version
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function notifySafeNavigation(): void {
  if (isSafeToUpdate()) {
    if (pendingBuildId) {
      void tryApplyPendingUpdate();
    } else {
      void checkForUpdates(false);
    }
  }
}

export function initUpdateCoordinator(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent) => {
        const msg = event.data;
        if (!msg || msg.tabId === tabId) return;

        if (msg.type === 'PING_BUSY') {
          if (activeBlockers.size > 0) {
            channel?.postMessage({ type: 'TAB_BUSY', tabId, busy: true });
          }
        } else if (msg.type === 'TAB_BUSY') {
          if (msg.busy) {
            busyPeers.add(msg.tabId);
          } else {
            busyPeers.delete(msg.tabId);
            if (isSafeToUpdate() && (pendingBuildId || swRegistration?.waiting)) {
              void tryApplyPendingUpdate();
            }
          }
        }
      };
    } catch {
      channel = null;
    }
  }

  window.addEventListener('pagehide', () => {
    try {
      channel?.postMessage({ type: 'TAB_BUSY', tabId, busy: false });
    } catch {
      // Ignore cleanup failures
    }
  });

  if (!import.meta.env?.PROD) return;

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Never reload on initial first-visit Service Worker claim
      if (!hadController) return;
      if (refreshing) return;
      if (!isSafeToUpdate()) return;
      refreshing = true;
      performSafeReload(pendingBuildId || `sw-ctrl-${Date.now()}`);
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          swRegistration = reg;
          watchInstallingWorker(reg);
          void checkForUpdates(true);
        })
        .catch(() => {
          void checkForUpdates(true);
        });
    });
  } else {
    window.addEventListener('load', () => {
      void checkForUpdates(true);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForUpdates(false);
    }
  });

  window.addEventListener('online', () => {
    void checkForUpdates(true);
  });

  window.setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine !== false) {
      void checkForUpdates(false);
    }
  }, CHECK_INTERVAL_MS);
}
