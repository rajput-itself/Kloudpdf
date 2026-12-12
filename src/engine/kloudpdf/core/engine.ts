import { loadPdfDocument } from '../../../services/pdf/render';
import { classifyPage } from '../analysis/classifier';
import { extractTextSpans } from '../analysis/textExtractor';
import { extractVectorGeometry } from '../analysis/vectorExtractor';
import { detectTablesOnPage } from '../layout/tableDetector';
import { mergeMultiPageTables, reconstructTable } from '../layout/tableReconstructor';
import { extractOcrSpansForPage } from '../ocr/ocrTableAdapter';
import type {
  CanonicalTable,
  DocumentClassification,
  EngineMetrics,
  ExcelConversionMode,
  KloudPdfExcelOptions,
  KloudPdfExtractionResult,
} from '../types';
import { isAbortError, KloudPdfEngineError } from './errors';
import { sampleHeapMemoryMb } from './performanceMonitor';

/**
 * Core extraction pipeline running identically on main thread or inside Web Worker
 * (OCR execution runs only when mode permits and DOM/File context is supplied).
 */
export async function runCoreExtractionPipeline(
  buffer: ArrayBuffer,
  options: KloudPdfExcelOptions & { sourceFile?: File; executedInWorker?: boolean } = {}
): Promise<KloudPdfExtractionResult> {
  const startedAt = performance.now();
  if (options.signal?.aborted) {
    throw new KloudPdfEngineError('CANCELLED', 'Extraction cancelled by user.');
  }

  const mode: ExcelConversionMode =
    options.conversionMode ?? (options.enableOcrFallback === false ? 'no-ocr' : 'auto');

  let pdfDoc: Awaited<ReturnType<typeof loadPdfDocument>>;
  try {
    pdfDoc = await loadPdfDocument(buffer);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password')) {
      throw new KloudPdfEngineError(
        'PASSWORD_PROTECTED',
        'This PDF is password-protected. Unlock it first before converting to Excel.',
        { cause: err }
      );
    }
    throw new KloudPdfEngineError('INVALID_INPUT', `Unable to parse PDF: ${msg}`, { cause: err });
  }

  const totalPages = pdfDoc.numPages;
  const targetPages =
    options.pageNumbers && options.pageNumbers.length > 0
      ? options.pageNumbers.filter((p) => p >= 1 && p <= totalPages)
      : Array.from({ length: totalPages }, (_, idx) => idx + 1);

  const pageTables: CanonicalTable[] = [];
  const warnings: string[] = [];
  let digitalPages = 0;
  let scannedPages = 0;
  let mixedPages = 0;

  try {
    for (let i = 0; i < targetPages.length; i++) {
      if (options.signal?.aborted) {
        throw new KloudPdfEngineError('CANCELLED', 'Extraction cancelled by user.');
      }

      const pageNum = targetPages[i]!;
      options.onProgress?.(i + 1, targetPages.length, `Analyzing page ${pageNum} of ${totalPages}...`);

      const page = await pdfDoc.getPage(pageNum);
      try {
        const textOut = await extractTextSpans(page, mode === 'ocr' ? page.rotate : undefined);
        const vectorGeo = await extractVectorGeometry(page, textOut.viewport);
        const pageClass = classifyPage(textOut.spans, vectorGeo, textOut.viewport, mode);

        if (pageClass.classification === 'digital') digitalPages++;
        else if (pageClass.classification === 'scanned') scannedPages++;
        else mixedPages++;

        let workingSpans = mode === 'ocr' ? [] : [...textOut.spans];
        let medianFont = textOut.medianFontSize;

        if (pageClass.needsOcr) {
          if (!options.sourceFile) {
            warnings.push(`Page ${pageNum}: OCR required for scanned content.`);
          } else {
            options.onProgress?.(i + 1, targetPages.length, `Reading scanned text on page ${pageNum}...`);
            const ocrOut = await extractOcrSpansForPage({
              file: options.sourceFile,
              pageNumber: pageNum,
              page,
              viewport: textOut.viewport,
              language: options.ocrLanguage,
              scannedRegions: pageClass.scannedRegions,
              hasNativeText: workingSpans.length > 0,
              signal: options.signal,
            });
            if (ocrOut.error) warnings.push(ocrOut.error);
            if (ocrOut.spans.length > 0) {
              workingSpans = [...workingSpans, ...ocrOut.spans];
              const sizes = workingSpans.map((s) => s.fontSize).sort((a, b) => a - b);
              medianFont = sizes[Math.floor(sizes.length / 2)] ?? medianFont;
            }
          }
        }

        if (workingSpans.length === 0) {
          warnings.push(
            mode === 'no-ocr'
              ? `Page ${pageNum}: no selectable text. Try Auto or OCR mode for scanned pages.`
              : `Page ${pageNum}: no readable table detected.`
          );
          continue;
        }

        const detected = detectTablesOnPage(
          workingSpans,
          vectorGeo,
          textOut.viewport.width,
          medianFont
        );

        if (detected.length === 0) {
          warnings.push(`Page ${pageNum}: no structured table detected.`);
          continue;
        }

        for (let tIdx = 0; tIdx < detected.length; tIdx++) {
          const table = reconstructTable(
            detected[tIdx]!,
            pageNum,
            tIdx + 1,
            textOut.viewport.width,
            textOut.rotation,
            vectorGeo.filledRects
          );
          pageTables.push(table);
        }
      } finally {
        page.cleanup();
      }
    }
  } catch (err) {
    if (isAbortError(err)) {
      throw new KloudPdfEngineError('CANCELLED', 'Extraction cancelled by user.', { cause: err });
    }
    throw err;
  } finally {
    await pdfDoc.destroy();
  }

  const tables = mergeMultiPageTables(pageTables);
  const avgConfidence =
    tables.length > 0
      ? Number((tables.reduce((acc, t) => acc + t.confidence, 0) / tables.length).toFixed(3))
      : 0;

  let docClass: DocumentClassification = 'digital';
  if (scannedPages > 0 && digitalPages === 0 && mixedPages === 0) {
    docClass = 'scanned';
  } else if (scannedPages > 0 || mixedPages > 0) {
    docClass = 'mixed';
  }

  const metrics: EngineMetrics = {
    engineVersion: 'kloudpdf-v3',
    executedInWorker: Boolean(options.executedInWorker),
    classification: docClass,
    totalPages: targetPages.length,
    digitalPages,
    scannedPages,
    mixedPages,
    tablesDetected: tables.length,
    averageConfidence: avgConfidence,
    elapsedMs: Math.round(performance.now() - startedAt),
    usedFallback: false,
    peakHeapMb: sampleHeapMemoryMb(),
  };

  return {
    tables,
    warnings,
    totalPagesScanned: targetPages.length,
    metrics,
  };
}
