import type { PageViewport } from 'pdfjs-dist';
import type { DocumentClassification, PageVectorGeometry, RawTextSpan } from '../types';

export interface PageClassificationResult {
  classification: DocumentClassification;
  scannedRegions: Array<{ left: number; top: number; right: number; bottom: number }>;
  needsOcr: boolean;
}

/**
 * Classifies a page as digital, scanned, or mixed by comparing selectable text spans
 * against embedded raster image coverage.
 */
export function classifyPage(
  spans: RawTextSpan[],
  geometry: PageVectorGeometry,
  viewport: PageViewport,
  mode: 'auto' | 'no-ocr' | 'ocr'
): PageClassificationResult {
  const scannedRegions = geometry.imageBoxes.filter((box) => {
    const w = box.right - box.left;
    const h = box.bottom - box.top;
    if (w <= viewport.width * 0.18 || h <= 36) return false;
    const hasOverlappingText = spans.some(
      (sp) => sp.x >= box.left && sp.x <= box.right && sp.y >= box.top && sp.y <= box.bottom
    );
    return !hasOverlappingText;
  });

  let classification: DocumentClassification;
  if (spans.length === 0) {
    classification = 'scanned';
  } else if (scannedRegions.length > 0) {
    classification = 'mixed';
  } else {
    classification = 'digital';
  }

  const needsOcr =
    mode === 'ocr' ||
    (mode === 'auto' && (spans.length === 0 || scannedRegions.length > 0));

  return { classification, scannedRegions, needsOcr };
}
