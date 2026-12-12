import type { PageViewport, PDFPageProxy } from 'pdfjs-dist';
import type { RawTextSpan } from '../types';

export interface OcrAdapterOptions {
  file: File;
  pageNumber: number;
  page: PDFPageProxy;
  viewport: PageViewport;
  language?: 'eng' | 'hin' | 'spa' | 'fra' | 'deu';
  scannedRegions: Array<{ left: number; top: number; right: number; bottom: number }>;
  hasNativeText: boolean;
  signal?: AbortSignal;
}

/**
 * Lazy-loads local Tesseract.js OCR only for scanned pages or non-text image regions,
 * maps OCR word bounding boxes back into viewport space, and preserves word confidences.
 */
export async function extractOcrSpansForPage(
  opts: OcrAdapterOptions
): Promise<{ spans: RawTextSpan[]; error?: string }> {
  try {
    const { runOcrOnPdf } = await import('../../../services/pdf/ocr');
    const result = await runOcrOnPdf(opts.file, {
      language: opts.language ?? 'eng',
      pageNumbers: [opts.pageNumber],
      generateSearchablePdf: false,
      tableLayout: true,
      signal: opts.signal,
    });

    const spans: RawTextSpan[] = [];
    const ocrViewport = opts.page.getViewport({ scale: 1 });
    const words = result.pages[0]?.words ?? [];

    for (const word of words) {
      const text = word.text.normalize('NFC').trim();
      if (!text) continue;

      const b = word.bbox;
      const pts = [
        [b.x0, b.y0],
        [b.x1, b.y0],
        [b.x0, b.y1],
        [b.x1, b.y1],
      ].map(([x, y]) => {
        const pdfPt = ocrViewport.convertToPdfPoint(x!, y!);
        return opts.viewport.convertToViewportPoint(pdfPt[0]!, pdfPt[1]!);
      });

      const xs = pts.map((p) => p[0]!);
      const ys = pts.map((p) => p[1]!);
      const left = Math.min(...xs);
      const right = Math.max(...xs);
      const top = Math.min(...ys);
      const bottom = Math.max(...ys);
      const midX = (left + right) / 2;
      const midY = (top + bottom) / 2;

      if (
        opts.hasNativeText &&
        !opts.scannedRegions.some(
          (r) => midX >= r.left && midX <= r.right && midY >= r.top && midY <= r.bottom
        )
      ) {
        continue;
      }

      spans.push({
        str: text,
        x: left,
        y: bottom,
        width: Math.max(4, right - left),
        height: Math.max(8, bottom - top),
        fontSize: Math.max(8, bottom - top),
        confidence: word.confidence,
      });
    }

    return { spans };
  } catch (err: unknown) {
    if (opts.signal?.aborted) {
      throw err;
    }
    return {
      spans: [],
      error: `Page ${opts.pageNumber}: OCR could not read the scanned content.`,
    };
  }
}
