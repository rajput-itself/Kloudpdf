/**
 * KloudPDF — Client-Side IndexedDB Session Persistence
 * Preserves open document files and active editor state across browser page reloads
 * while keeping all data 100% local on the user's device.
 */

import { ContentEditState, EditorObject } from '../types/editor';

const DB_NAME = 'kloudpdf_session_v1';
const STORE_NAME = 'workspace_sessions';
const MAX_SESSION_BYTES = 75 * 1024 * 1024; // 75 MB cap per tool session

export interface StoredFileEntry {
  name: string;
  type: string;
  lastModified: number;
  bytes: ArrayBuffer;
}

export interface StoredEditorState {
  objects: EditorObject[];
  contentEdits: ContentEditState;
  currentPage?: number;
  zoom?: number;
}

interface ToolSessionDbRecord {
  toolId: string;
  files: StoredFileEntry[];
  editorState?: StoredEditorState;
  updatedAt: number;
}

export interface LoadedToolSession {
  files: File[];
  rawPrimaryBytes?: Uint8Array;
  editorState?: StoredEditorState;
  updatedAt: number;
}

function openSessionDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'toolId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveToolSession(
  toolId: string,
  files: File[],
  options?: {
    rawPrimaryBytes?: Uint8Array | null;
    editorState?: StoredEditorState;
  }
): Promise<void> {
  if (!toolId || files.length === 0) return;

  const entries: StoredFileEntry[] = [];
  let totalBytes = 0;

  for (let i = 0; i < files.length; i++) {
    const f = files[i]!;
    let buf: ArrayBuffer;
    try {
      if (i === 0 && options?.rawPrimaryBytes && options.rawPrimaryBytes.byteLength > 0) {
        buf = options.rawPrimaryBytes.slice().buffer;
      } else {
        buf = await f.arrayBuffer();
      }
    } catch {
      return;
    }

    totalBytes += buf.byteLength;
    if (totalBytes > MAX_SESSION_BYTES) {
      return; // Skip persisting oversized sessions without interrupting user work
    }

    entries.push({
      name: f.name,
      type: f.type || 'application/pdf',
      lastModified: f.lastModified || Date.now(),
      bytes: buf,
    });
  }

  const db = await openSessionDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: ToolSessionDbRecord = {
        toolId,
        files: entries,
        editorState: options?.editorState,
        updatedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadToolSession(toolId: string): Promise<LoadedToolSession | null> {
  if (!toolId) return null;
  const db = await openSessionDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(toolId);
      req.onsuccess = () => {
        db.close();
        const rec = req.result as ToolSessionDbRecord | undefined;
        if (!rec || !Array.isArray(rec.files) || rec.files.length === 0) {
          resolve(null);
          return;
        }
        const restoredFiles = rec.files.map(
          (entry) =>
            new File([entry.bytes], entry.name, {
              type: entry.type || 'application/pdf',
              lastModified: entry.lastModified,
            })
        );
        const primaryBytes = rec.files[0]?.bytes ? new Uint8Array(rec.files[0].bytes.slice(0)) : undefined;
        resolve({
          files: restoredFiles,
          rawPrimaryBytes: primaryBytes,
          editorState: rec.editorState,
          updatedAt: rec.updatedAt,
        });
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearToolSession(toolId: string): Promise<void> {
  if (!toolId) return;
  const db = await openSessionDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(toolId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
