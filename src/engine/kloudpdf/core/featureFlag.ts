const ENGINE_FLAG_KEY = 'kloudpdf_engine_v3_enabled';
let memoryFlagOverride: boolean | null = null;
let staticConfigSynced = false;

/**
 * Synchronizes the static-host kill switch from /version.json (if present on Hostinger/static CDN)
 * without blocking UI startup or active conversions.
 */
export async function syncStaticEngineRollbackFlag(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return isKloudPdfEngineEnabled();
  }
  try {
    const resp = await fetch('/version.json', { cache: 'no-store' });
    if (resp.ok) {
      const data = (await resp.json()) as { engineV3Enabled?: boolean };
      if (typeof data.engineV3Enabled === 'boolean') {
        memoryFlagOverride = data.engineV3Enabled;
      }
    }
  } catch {
    // Offline or non-static test environment: retain current flag
  }
  return isKloudPdfEngineEnabled();
}

/**
 * Controls whether PDF-to-Excel routes through KloudPDF Engine v3 (true)
 * or rolls back cleanly to legacy pdfToExcel.ts (false).
 * Precedence: in-memory test/static config override -> URL ?kloudpdfEngine=legacy|v3 -> localStorage -> default true.
 */
export function isKloudPdfEngineEnabled(): boolean {
  if (memoryFlagOverride !== null) return memoryFlagOverride;
  try {
    if (typeof window === 'undefined') return true;
    const param = new URLSearchParams(window.location.search).get('kloudpdfEngine');
    if (param === 'legacy' || param === '0' || param === 'false') return false;
    if (param === 'v3' || param === '1' || param === 'true') return true;

    if (!staticConfigSynced) {
      staticConfigSynced = true;
      void syncStaticEngineRollbackFlag();
    }

    const raw = window.localStorage?.getItem(ENGINE_FLAG_KEY);
    if (raw === 'false' || raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setKloudPdfEngineEnabled(enabled: boolean): void {
  memoryFlagOverride = enabled;
  try {
    if (typeof window === 'undefined') return;
    window.localStorage?.setItem(ENGINE_FLAG_KEY, enabled ? 'true' : 'false');
  } catch {
    // Storage unavailable (private mode / sandbox)
  }
}
