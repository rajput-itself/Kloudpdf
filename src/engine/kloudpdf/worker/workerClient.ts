import type { ExcelConversionMode, KloudPdfExcelOptions, KloudPdfExtractionResult } from '../types';
import { KloudPdfEngineError } from '../core/errors';
import type { WorkerRequestPayload, WorkerResponsePayload } from './kloudPdfWorker';

/**
 * Offloads digital PDF table extraction into an isolated module Web Worker
 * using transferable ArrayBuffers and AbortSignal termination.
 */
export async function extractViaKloudPdfWorker(
  file: File,
  options: KloudPdfExcelOptions
): Promise<KloudPdfExtractionResult> {
  if (typeof Worker === 'undefined') {
    throw new KloudPdfEngineError('WORKER_FAILED', 'Web Workers are unavailable in this runtime.');
  }

  const buffer = await file.arrayBuffer();
  const mode: ExcelConversionMode =
    options.conversionMode ?? (options.enableOcrFallback === false ? 'no-ocr' : 'auto');

  return new Promise<KloudPdfExtractionResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./kloudPdfWorker.ts', import.meta.url), { type: 'module' });
    } catch (err) {
      reject(new KloudPdfEngineError('WORKER_FAILED', 'Unable to spawn KloudPDF Web Worker.', { cause: err }));
      return;
    }

    const jobId = `kp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const cleanup = () => {
      options.signal?.removeEventListener('abort', handleAbort);
      worker.terminate();
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new KloudPdfEngineError('CANCELLED', 'Extraction cancelled by user.'));
    };

    if (options.signal?.aborted) {
      handleAbort();
      return;
    }
    options.signal?.addEventListener('abort', handleAbort);

    worker.onmessage = (ev: MessageEvent<WorkerResponsePayload>) => {
      const msg = ev.data;
      if (!msg || msg.id !== jobId || settled) return;

      if (msg.type === 'progress') {
        options.onProgress?.(msg.current, msg.total, msg.status);
      } else if (msg.type === 'result') {
        settled = true;
        cleanup();
        resolve(msg.result);
      } else if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new KloudPdfEngineError(msg.code ?? 'WORKER_FAILED', msg.message));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new KloudPdfEngineError(
          'WORKER_FAILED',
          err.message || 'KloudPDF Worker encountered an execution error.'
        )
      );
    };

    const req: WorkerRequestPayload = {
      id: jobId,
      buffer,
      conversionMode: mode,
      pageNumbers: options.pageNumbers,
    };

    // Zero-copy transfer of cloned ArrayBuffer to worker thread
    worker.postMessage(req, [buffer]);
  });
}
