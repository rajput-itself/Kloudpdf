export type KloudPdfErrorCode =
  | 'INVALID_INPUT'
  | 'PASSWORD_PROTECTED'
  | 'CANCELLED'
  | 'OCR_FAILED'
  | 'WORKER_FAILED'
  | 'MEMORY_LIMIT'
  | 'EXPORT_FAILED'
  | 'NO_TABLES';

export class KloudPdfEngineError extends Error {
  readonly code: KloudPdfErrorCode;

  constructor(code: KloudPdfErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'KloudPdfEngineError';
    this.code = code;
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof KloudPdfEngineError && err.code === 'CANCELLED') return true;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('cancelled') || msg.toLowerCase().includes('aborted');
}
