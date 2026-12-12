const ENGINE_FLAG_KEY = 'kloudpdf_engine_v3_enabled';
let memoryFlagOverride: boolean | null = null;

/**
 * Controls whether PDF-to-Excel routes through the new KloudPDF Engine (true)
 * or rolls back cleanly to the legacy pdfToExcel.ts v1 engine (false).
 */
export function isKloudPdfEngineEnabled(): boolean {
  if (memoryFlagOverride !== null) return memoryFlagOverride;
  try {
    if (typeof window === 'undefined') return true;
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
