import { KloudPdfEngineError, type KloudPdfErrorCode } from '../core/errors';
import { runCoreExtractionPipeline } from '../core/engine';
import type { ExcelConversionMode, KloudPdfExtractionResult } from '../types';

export interface WorkerRequestPayload {
  id: string;
  buffer: ArrayBuffer;
  conversionMode: ExcelConversionMode;
  pageNumbers?: number[];
}

export type WorkerResponsePayload =
  | { type: 'progress'; id: string; current: number; total: number; status?: string }
  | { type: 'result'; id: string; result: KloudPdfExtractionResult }
  | { type: 'error'; id: string; message: string; code?: KloudPdfErrorCode };

self.onmessage = async (event: MessageEvent<WorkerRequestPayload>) => {
  const { id, buffer, conversionMode, pageNumbers } = event.data;
  try {
    const result = await runCoreExtractionPipeline(buffer, {
      conversionMode,
      pageNumbers,
      executedInWorker: true,
      onProgress: (current, total, status) => {
        self.postMessage({ type: 'progress', id, current, total, status } satisfies WorkerResponsePayload);
      },
    });
    self.postMessage({ type: 'result', id, result } satisfies WorkerResponsePayload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code = err instanceof KloudPdfEngineError ? err.code : undefined;
    self.postMessage({ type: 'error', id, message, code } satisfies WorkerResponsePayload);
  }
};
