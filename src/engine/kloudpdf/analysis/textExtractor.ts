import { Util, type PageViewport, type PDFPageProxy } from 'pdfjs-dist';
import type { RawTextSpan } from '../types';

export interface TextExtractionOutput {
  spans: RawTextSpan[];
  rotation: number;
  viewport: PageViewport;
  medianFontSize: number;
}

/**
 * Extracts normalized, viewport-aligned text spans with bounding boxes, rotation resolution,
 * bold/italic font metadata, and duplicate faux-bold suppression.
 */
export async function extractTextSpans(
  page: PDFPageProxy,
  forcedRotation?: number
): Promise<TextExtractionOutput> {
  const content = await page.getTextContent();
  const styles = (content.styles ?? {}) as Record<
    string,
    { fontFamily?: string; ascent?: number; descent?: number }
  >;

  // Infer dominant text angle (0, 90, 180, 270) when page rotation is unset or rotated text exists
  let rotation = forcedRotation ?? page.rotate;
  if (forcedRotation === undefined) {
    const angleWeights = [0, 0, 0, 0];
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) {
        const dir = Math.round(Math.atan2(item.transform[1], item.transform[0]) / (Math.PI / 2));
        angleWeights[(dir + 4) % 4]! += item.str.trim().length;
      }
    }
    if (angleWeights.some((w) => w > 0)) {
      rotation = 90 * angleWeights.indexOf(Math.max(...angleWeights));
    }
  }

  const viewport = page.getViewport({ scale: 1, rotation });
  const spans: RawTextSpan[] = [];
  const duplicateIndex = new Map<string, RawTextSpan[]>();

  for (const item of content.items as Array<{
    str?: string;
    transform?: number[];
    width?: number;
    height?: number;
    fontName?: string;
  }>) {
    if (!item || typeof item.str !== 'string') continue;
    const normalizedText = item.str.normalize('NFC').trim();
    if (!normalizedText) continue;

    const tx = item.transform || [1, 0, 0, 11, 0, 0];
    const vpTx = Util.transform(viewport.transform, tx);
    const fontSize = Math.max(
      6,
      Math.round(
        (Math.hypot(vpTx[2] || 0, vpTx[3] || 0) || Math.hypot(vpTx[0] || 11, vpTx[1] || 0)) * 10
      ) / 10
    );

    const x = vpTx[4] ?? 0;
    const y = vpTx[5] ?? 0;
    const width = Math.max(
      3,
      (item.width && item.width > 0 ? item.width * viewport.scale : 0) ||
        normalizedText.length * fontSize * 0.52
    );
    const height = item.height && item.height > 0 ? item.height * viewport.scale : fontSize;

    // Suppress faux-bold double-printed identical glyphs within 1.5pt
    const existing = duplicateIndex.get(normalizedText) ?? [];
    if (existing.some((prev) => Math.abs(prev.x - x) <= 1.5 && Math.abs(prev.y - y) <= 1.5)) {
      continue;
    }

    const fontStyle = item.fontName ? styles[item.fontName] : undefined;
    const fontLabel = `${item.fontName ?? ''} ${fontStyle?.fontFamily ?? ''}`.toLowerCase();
    const bold = /bold|black|heavy|semibold|demi|700|800/.test(fontLabel);
    const italic = /italic|oblique/.test(fontLabel);

    const span: RawTextSpan = {
      str: normalizedText,
      x,
      y,
      width,
      height,
      fontSize,
      bold,
      italic,
    };

    existing.push(span);
    duplicateIndex.set(normalizedText, existing);
    spans.push(span);
  }

  const sortedSizes = spans.map((s) => s.fontSize).sort((a, b) => a - b);
  const medianFontSize = sortedSizes.length > 0 ? sortedSizes[Math.floor(sortedSizes.length / 2)]! : 10;

  return { spans, rotation, viewport, medianFontSize };
}
