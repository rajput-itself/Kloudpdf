/**
 * KloudPDF Client-Side Session Persistence
 * Stores navigation scroll, tool options, and local workspace files in sessionStorage + IndexedDB
 * so reloading mid-page resumes cleanly without any external network calls.
 */

const PREFIX = 'kloudpdf_sess_';
const DB_NAME = 'kloudpdf_session_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace_files';
const MAX_PERSIST_BYTES = 80 * 1024 * 1024; // 80 MB cap to respect browser storage limits

export function saveSessionState<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function loadSessionState<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.sessionStorage.getItem(`${PREFIX}${key}`);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function clearSessionState(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${PREFIX}${key}`);
  } catch {
    // Ignore storage restrictions
  }
}

export function saveRouteScroll(routeKey: string, y: number): void {
  saveSessionState(`scroll:${routeKey || 'home'}`, Math.max(0, Math.round(y)));
}

export function loadRouteScroll(routeKey: string): number {
  const val = loadSessionState<number>(`scroll:${routeKey || 'home'}`, 0);
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

/**
 * Restores window.scrollY reliably even while lazy-loaded React Suspense workspaces hydrate.
 */
export function restoreWindowScroll(targetY: number): () => void {
  if (typeof window === 'undefined' || targetY <= 0) return () => {};

  let cancelled = false;
  let attempts = 0;

  const tryScroll = () => {
    if (cancelled) return;
    window.scrollTo({ top: targetY, behavior: 'auto' });
    attempts++;
    const reached = Math.abs(window.scrollY - targetY) <= 4;
    if (!reached && attempts < 24) {
      rafId = window.requestAnimationFrame(() => {
        timeoutId = window.setTimeout(tryScroll, 45);
      });
    }
  };

  let rafId = window.requestAnimationFrame(tryScroll);
  let timeoutId: number | undefined;

  const cancelOnUserScroll = () => {
    cancelled = true;
  };
  window.addEventListener('wheel', cancelOnUserScroll, { passive: true, once: true });
  window.addEventListener('touchstart', cancelOnUserScroll, { passive: true, once: true });

  return () => {
    cancelled = true;
    window.cancelAnimationFrame(rafId);
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    window.removeEventListener('wheel', cancelOnUserScroll);
    window.removeEventListener('touchstart', cancelOnUserScroll);
  };
}

interface StoredFileRecord {
  name: string;
  type: string;
  lastModified: number;
  bytes: ArrayBuffer;
}

function openFilesDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveWorkspaceFiles(workspaceKey: string, files: File[]): Promise<void> {
  if (files.length === 0) {
    await clearWorkspaceFiles(workspaceKey);
    return;
  }
  clearSessionState(`ws_cleared_${workspaceKey}`);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (totalBytes > MAX_PERSIST_BYTES) return;

  const db = await openFilesDb();
  if (!db) return;

  try {
    const records: StoredFileRecord[] = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        type: f.type,
        lastModified: f.lastModified,
        bytes: await f.arrayBuffer(),
      }))
    );

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(records, workspaceKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB quota/serialization failures
  } finally {
    db.close();
  }
}

export async function loadWorkspaceFiles(workspaceKey: string): Promise<File[]> {
  if (loadSessionState<boolean>(`ws_cleared_${workspaceKey}`, false)) {
    void clearWorkspaceFiles(workspaceKey);
    return [];
  }

  const db = await openFilesDb();
  if (!db) return [];

  try {
    const records = await new Promise<StoredFileRecord[] | undefined>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(workspaceKey);
      req.onsuccess = () => resolve(req.result as StoredFileRecord[] | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (!Array.isArray(records) || records.length === 0) return [];
    return records.map(
      (r) => new File([r.bytes], r.name, { type: r.type, lastModified: r.lastModified })
    );
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function clearWorkspaceFiles(workspaceKey: string): Promise<void> {
  saveSessionState(`ws_cleared_${workspaceKey}`, true);
  const db = await openFilesDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(workspaceKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB cleanup failures
  } finally {
    db.close();
  }
}
