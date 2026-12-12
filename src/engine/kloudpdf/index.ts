/**
 * KloudPDF Engine — Public TypeScript Entrypoint
 * Routes through modular KloudPDF Engine v3 (with Web Worker support) and preserves
 * controlled fallback to legacy pdfToExcel.ts.
 */

import { runCoreExtractionPipeline } from './core/engine';
import { isAbortError, KloudPdfEngineError } from './core/errors';
import { isKloudPdfEngineEnabled, setKloudPdfEngineEnabled } from './core/featureFlag';
import { exportCanonicalWorkbook } from './export/xlsxExporter';
import type {
  CanonicalTable,
  ExcelWorksheetLayout,
  KloudPdfExcelOptions,
  KloudPdfExtractionResult,
} from './types';
import { extractViaKloudPdfWorker } from './worker/workerClient';

export * from './types';
export { isKloudPdfEngineEnabled, setKloudPdfEngineEnabled };
export { exportCanonicalWorkbook };

function legacyToCanonical(
  legacy: Awaited<ReturnType<typeof import('../../services/conversion/pdfToExcel').extractTablesFromPdf>>,
  elapsedMs: number,
  reason: string
): KloudPdfExtractionResult {
  const tables: CanonicalTable[] = legacy.tables.map((t) => ({
    id: t.id,
    pageNumber: t.pageNumber,
    title: t.title,
    bbox: { x: 0, y: 0, width: t.geometry?.pageWidth ?? 595, height: 842 },
    rowCount: t.rows.length,
    colCount: t.rows[0]?.length ?? 0,
    headerRowCount: 1,
    columnBoundaries: t.geometry?.boundaries ?? [],
    rows: t.rows,
    cells: [],
    merges: [],
    lowConfidenceRows: t.lowConfidenceRows,
    confidence: t.lowConfidenceRows.length > 0 ? 0.72 : 0.9,
    strategy: t.source === 'ocr' ? 'ocr-table' : 'borderless-projection',
    source: t.source,
    geometry: t.geometry ?? { lines: [], boundaries: [], pageWidth: 595, rotation: 0 },
  }));

  return {
    tables,
    warnings: legacy.warnings,
    totalPagesScanned: legacy.totalPagesScanned,
    metrics: {
      engineVersion: 'kloudpdf-v3',
      executedInWorker: false,
      classification: tables.some((t) => t.source === 'ocr') ? 'scanned' : 'digital',
      totalPages: legacy.totalPagesScanned,
      digitalPages: tables.some((t) => t.source === 'ocr') ? 0 : legacy.totalPagesScanned,
      scannedPages: tables.some((t) => t.source === 'ocr') ? legacy.totalPagesScanned : 0,
      mixedPages: 0,
      tablesDetected: tables.length,
      averageConfidence: 0.88,
      elapsedMs,
      usedFallback: true,
      fallbackReason: reason,
    },
  };
}

/**
 * Extracts structured tables using KloudPDF Engine v3 (Web Worker for digital mode,
 * main thread for OCR/mixed documents, automatic safe fallback to legacy engine if disabled or faulted).
 */
export async function extractTablesWithKloudPdfEngine(
  file: File,
  options: KloudPdfExcelOptions = {}
): Promise<KloudPdfExtractionResult> {
  const start = performance.now();
  if (!isKloudPdfEngineEnabled()) {
    const { extractTablesFromPdf } = await import('../../services/conversion/pdfToExcel');
    const legacy = await extractTablesFromPdf(file, options);
    return legacyToCanonical(legacy, Math.round(performance.now() - start), 'feature-flag-disabled');
  }

  try {
    const wantsWorker = options.useWorker !== false && typeof Worker !== 'undefined';
    const mode = options.conversionMode ?? (options.enableOcrFallback === false ? 'no-ocr' : 'auto');

    let result: KloudPdfExtractionResult;
    if (wantsWorker && mode === 'no-ocr') {
      result = await extractViaKloudPdfWorker(file, options);
    } else if (wantsWorker && mode === 'auto') {
      // Run fast worker pass first; if worker detects scanned/mixed pages needing OCR, upgrade seamlessly with OCR on main thread
      const workerResult = await extractViaKloudPdfWorker(file, options);
      if (workerResult.metrics.scannedPages > 0 || workerResult.metrics.mixedPages > 0) {
        const buf = await file.arrayBuffer();
        result = await runCoreExtractionPipeline(buf, {
          ...options,
          sourceFile: file,
          executedInWorker: false,
        });
      } else {
        result = workerResult;
      }
    } else {
      const buf = await file.arrayBuffer();
      result = await runCoreExtractionPipeline(buf, {
        ...options,
        sourceFile: file,
        executedInWorker: false,
      });
    }

    // Controlled fallback if v3 detected 0 tables on a non-aborted digital page where legacy might extract
    if (result.tables.length === 0 && mode !== 'ocr') {
      const { extractTablesFromPdf } = await import('../../services/conversion/pdfToExcel');
      const legacy = await extractTablesFromPdf(file, options);
      if (legacy.tables.length > 0) {
        return legacyToCanonical(legacy, Math.round(performance.now() - start), 'v3-empty-fallback');
      }
    }

    return result;
  } catch (err) {
    if (
      isAbortError(err) ||
      (err instanceof KloudPdfEngineError &&
        (err.code === 'PASSWORD_PROTECTED' || err.code === 'INVALID_INPUT'))
    ) {
      throw err;
    }
    const { extractTablesFromPdf } = await import('../../services/conversion/pdfToExcel');
    const legacy = await extractTablesFromPdf(file, options);
    const reason = err instanceof Error ? err.message : 'v3-exception';
    return legacyToCanonical(legacy, Math.round(performance.now() - start), reason);
  }
}

export async function exportSpreadsheetWithKloudPdfEngine(
  tables: CanonicalTable[],
  format: 'xlsx' | 'csv',
  baseFilename: string,
  layout: ExcelWorksheetLayout = 'multiple-sheets'
): Promise<{ blob: Blob; filename: string }> {
  return exportCanonicalWorkbook(tables, format, baseFilename, layout);
}
