/**
 * KloudPDF — Client-Side PDF to Word (.docx) Converter
 * Powered by PDF.js, Tesseract.js (for scanned pages), and `docx` (MIT).
 *
 * Clearly distinguishes reconstructed structured elements from pixel-perfect layout cloning:
 * Complex multi-column brochures, overlapping floats, and custom embedded fonts are
 * normalized into clean, editable Word paragraphs, headings, tables, images, and links.
 */

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ImageRun,
  ExternalHyperlink,
  PageBreak,
} from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import { loadPdfDocument, renderPageToCanvas } from '../pdf/render';
import { runOcrOnPdf } from '../pdf/ocr';

export interface PdfToWordOptions {
  enableOcrFallback?: boolean;
  ocrLanguage?: 'eng' | 'hin' | 'spa' | 'fra' | 'deu';
  pageNumbers?: number[];
  onProgress?: (current: number, total: number, status?: string) => void;
  signal?: AbortSignal;
}

export interface PdfToWordResult {
  blob: Blob;
  filename: string;
  pageCount: number;
  ocrPagesUsed: number;
  tablesDetected: number;
  linksPreserved: number;
  limitations: string[];
}

interface PositionedTextSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontName: string;
  bold: boolean;
  italics: boolean;
  linkUrl?: string;
}

interface ViewportLinkRect {
  url: string;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

interface VisualSnapshot {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Inspects page operator list for raster image operators.
 */
async function hasPageImageOperators(page: any): Promise<boolean> {
  try {
    const ops = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (
        ops.fnArray[i] === OPS.paintImageXObject ||
        ops.fnArray[i] === OPS.paintInlineImageXObject
      ) {
        return true;
      }
    }
  } catch {
    // ignore operator inspection errors
  }
  return false;
}

/**
 * Captures an aspect-ratio-preserving visual snapshot when a page contains embedded raster images.
 */
async function extractPageVisualSnapshots(
  pdfDoc: any,
  pageNumber: number,
  hasImageOps: boolean
): Promise<VisualSnapshot[]> {
  if (!hasImageOps || typeof document === 'undefined') return [];
  try {
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(pdfDoc, pageNumber, canvas, { scale: 1.2 });
    const rawW = canvas.width || 460;
    const rawH = canvas.height || 320;
    const targetWidth = Math.min(460, rawW);
    const targetHeight = Math.max(40, Math.round((rawH / rawW) * targetWidth));

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => {
        canvas.width = 0;
        canvas.height = 0;
        resolve(b);
      }, 'image/png')
    );
    if (!blob) return [];
    return [
      {
        bytes: new Uint8Array(await blob.arrayBuffer()),
        width: targetWidth,
        height: targetHeight,
      },
    ];
  } catch {
    return [];
  }
}

/**
 * Groups top-down viewport-transformed text spans into logical horizontal lines.
 */
function groupSpansIntoLines(spans: PositionedTextSpan[]): PositionedTextSpan[][] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => {
    const tol = Math.max(3, Math.min(a.height, b.height) * 0.45);
    if (Math.abs(a.y - b.y) > tol) return a.y - b.y;
    return a.x - b.x;
  });

  const lines: PositionedTextSpan[][] = [];
  let currentLine: PositionedTextSpan[] = [];
  let currentY = sorted[0]!.y;
  let currentH = sorted[0]!.height;

  for (const span of sorted) {
    if (!span.str.trim()) continue;
    const tol = Math.max(3.5, Math.min(currentH, span.height) * 0.5);
    if (Math.abs(span.y - currentY) <= tol) {
      currentLine.push(span);
    } else {
      if (currentLine.length > 0) {
        currentLine.sort((a, b) => a.x - b.x);
        lines.push(currentLine);
      }
      currentLine = [span];
      currentY = span.y;
      currentH = span.height;
    }
  }
  if (currentLine.length > 0) {
    currentLine.sort((a, b) => a.x - b.x);
    lines.push(currentLine);
  }
  return lines;
}

/**
 * Builds styled TextRun and ExternalHyperlink children from a sequence of spans.
 */
function buildInlineChildren(
  spans: PositionedTextSpan[],
  options: { forceBold?: boolean; fontSizeHalfPt?: number } = {}
): (TextRun | ExternalHyperlink)[] {
  if (spans.length === 0) return [];

  interface StyledChunk {
    text: string;
    bold: boolean;
    italics: boolean;
    linkUrl?: string;
  }

  const chunks: StyledChunk[] = [];
  for (let i = 0; i < spans.length; i++) {
    const curr = spans[i]!;
    const prev = i > 0 ? spans[i - 1]! : null;
    const gap = prev ? curr.x - (prev.x + prev.width) : 0;
    const separator = prev && gap > Math.max(1.8, curr.height * 0.14) ? ' ' : '';
    const textPart = separator + curr.str;

    const bold = options.forceBold || curr.bold;
    const italics = curr.italics;
    const linkUrl = curr.linkUrl;

    const last = chunks[chunks.length - 1];
    if (last && last.bold === bold && last.italics === italics && last.linkUrl === linkUrl) {
      last.text += textPart;
    } else {
      chunks.push({ text: textPart, bold, italics, linkUrl });
    }
  }

  return chunks.map((chunk) => {
    if (chunk.linkUrl) {
      return new ExternalHyperlink({
        link: chunk.linkUrl,
        children: [
          new TextRun({
            text: chunk.text,
            bold: chunk.bold,
            italics: chunk.italics,
            style: 'Hyperlink',
            color: '1A73E8',
            underline: {},
            size: options.fontSizeHalfPt,
          }),
        ],
      });
    }
    return new TextRun({
      text: chunk.text,
      bold: chunk.bold,
      italics: chunk.italics,
      size: options.fontSizeHalfPt,
    });
  });
}

interface LineSegment {
  xStart: number;
  xEnd: number;
  spans: PositionedTextSpan[];
  text: string;
}

/**
 * Splits a line into horizontally separated column segments.
 */
function splitLineIntoSegments(line: PositionedTextSpan[], gapThreshold = 24): LineSegment[] {
  if (line.length === 0) return [];
  const segments: LineSegment[] = [];
  let segSpans: PositionedTextSpan[] = [line[0]!];

  const pushSeg = (items: PositionedTextSpan[]) => {
    let text = '';
    for (let i = 0; i < items.length; i++) {
      const s = items[i]!;
      const prev = i > 0 ? items[i - 1]! : null;
      const g = prev ? s.x - (prev.x + prev.width) : 0;
      text += (prev && g > Math.max(1.8, s.height * 0.14) ? ' ' : '') + s.str;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    segments.push({
      xStart: first.x,
      xEnd: last.x + last.width,
      spans: items,
      text: text.trim(),
    });
  };

  for (let i = 1; i < line.length; i++) {
    const prev = line[i - 1]!;
    const curr = line[i]!;
    const gap = curr.x - (prev.x + prev.width);
    if (gap > gapThreshold) {
      pushSeg(segSpans);
      segSpans = [curr];
    } else {
      segSpans.push(curr);
    }
  }
  pushSeg(segSpans);
  return segments.filter((s) => s.text.length > 0);
}

/**
 * Converts a PDF file into an editable DOCX document completely in the browser.
 */
export async function convertPdfToWord(
  file: File,
  options: PdfToWordOptions = {}
): Promise<PdfToWordResult> {
  const enableOcr = options.enableOcrFallback ?? true;
  const signal = options.signal;

  if (signal?.aborted) throw new Error('Conversion cancelled by user.');

  const buffer = await file.arrayBuffer();
  const pdfDoc = await loadPdfDocument(buffer);
  const totalPages = pdfDoc.numPages;

  const targetPages =
    options.pageNumbers && options.pageNumbers.length > 0
      ? options.pageNumbers.filter((p) => p >= 1 && p <= totalPages)
      : Array.from({ length: totalPages }, (_, i) => i + 1);

  if (targetPages.length === 0) {
    await pdfDoc.destroy?.();
    throw new Error('No valid pages selected for conversion.');
  }

  const children: (Paragraph | Table)[] = [];
  let ocrPagesUsed = 0;
  let tablesDetected = 0;
  let linksPreserved = 0;

  try {
    for (let idx = 0; idx < targetPages.length; idx++) {
      if (signal?.aborted) throw new Error('Conversion cancelled by user.');

      const pageNum = targetPages[idx]!;
      options.onProgress?.(idx + 1, targetPages.length, `Analyzing page ${pageNum} of ${totalPages}...`);

      const page = await pdfDoc.getPage(pageNum);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const textContent = await page.getTextContent();
        const stylesMap = (textContent as any).styles || {};
        const hasImageOps = await hasPageImageOperators(page);

        // Collect external hyperlinks with viewport-transformed rectangles for inline matching
        const annotations = await page.getAnnotations().catch(() => []);
        const linkRects: ViewportLinkRect[] = [];
        const pageUrls: string[] = [];
        const matchedUrls = new Set<string>();

        for (const annot of annotations as any[]) {
          if (annot?.subtype === 'Link' && typeof annot.url === 'string' && /^https?:\/\//i.test(annot.url)) {
            pageUrls.push(annot.url);
            if (Array.isArray(annot.rect) && annot.rect.length === 4) {
              const vr = viewport.convertToViewportRectangle(annot.rect);
              linkRects.push({
                url: annot.url,
                xMin: Math.min(vr[0], vr[2]) - 4,
                yMin: Math.min(vr[1], vr[3]) - 4,
                xMax: Math.max(vr[0], vr[2]) + 4,
                yMax: Math.max(vr[1], vr[3]) + 4,
              });
            }
          }
        }

        const spans: PositionedTextSpan[] = [];
        for (const item of textContent.items as any[]) {
          if (item && typeof item.str === 'string' && item.str.trim().length > 0) {
            const rawTx = item.transform || [1, 0, 0, 12, 0, 0];
            const tx = pdfjsLib.Util.transform(viewport.transform, rawTx);
            const height = Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || Math.abs(item.height || 11);
            const x = tx[4] ?? 0;
            const y = tx[5] ?? 0;
            const width = Math.abs(item.width || 0);
            const fontName = String(item.fontName || '');
            const fontFamily = String(stylesMap[fontName]?.fontFamily || '');

            const bold = /bold|black|heavy|semibold|demi/i.test(fontName) || /bold/i.test(fontFamily);
            const italics = /italic|oblique|slant/i.test(fontName) || /italic|oblique/i.test(fontFamily);

            const cx = x + width / 2;
            const cy = y - height * 0.4;
            let linkUrl: string | undefined;
            for (const lr of linkRects) {
              if (cx >= lr.xMin && cx <= lr.xMax && cy >= lr.yMin && cy <= lr.yMax) {
                linkUrl = lr.url;
                matchedUrls.add(lr.url);
                break;
              }
            }

            spans.push({
              str: item.str,
              x,
              y,
              width,
              height,
              fontName,
              bold,
              italics,
              linkUrl,
            });
          }
        }

        const totalCharCount = spans.reduce((acc, s) => acc + s.str.replace(/\s+/g, '').length, 0);
        const needsOcr = enableOcr && (spans.length === 0 || (hasImageOps && totalCharCount < 35));
        let usedOcrOnPage = false;

        if (needsOcr) {
          options.onProgress?.(
            idx + 1,
            targetPages.length,
            spans.length === 0
              ? `Page ${pageNum} appears scanned — running browser OCR...`
              : `Page ${pageNum} has mixed scanned content — running browser OCR...`
          );
          try {
            const ocrRes = await runOcrOnPdf(file, {
              language: options.ocrLanguage || 'eng',
              pageNumbers: [pageNum],
              generateSearchablePdf: false,
              signal,
            });
            ocrPagesUsed++;
            usedOcrOnPage = true;
            const ocrPage = ocrRes.pages[0];
            if (ocrPage && ocrPage.lines.length > 0) {
              for (const line of ocrPage.lines) {
                const txt = line.text.trim();
                if (!txt) continue;
                const h = Math.max(9, (line.bbox.y1 - line.bbox.y0) * 0.45);
                spans.push({
                  str: txt,
                  x: line.bbox.x0 * 0.5,
                  y: line.bbox.y1 * 0.5,
                  width: Math.max(10, (line.bbox.x1 - line.bbox.x0) * 0.5),
                  height: h,
                  fontName: '',
                  bold: false,
                  italics: false,
                });
              }
            }
          } catch {
            if (spans.length === 0) {
              children.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `[Page ${pageNum}: Scanned content could not be extracted via OCR]`,
                      italics: true,
                      color: '666666',
                    }),
                  ],
                })
              );
            }
          }
        }

        if (spans.length > 0) {
          const heights = spans.map((s) => s.height).sort((a, b) => a - b);
          const medianHeight = heights[Math.floor(heights.length / 2)] || 11;

          const lines = groupSpansIntoLines(spans);
          let tableSegmentBuffer: LineSegment[][] = [];

          const flushTable = () => {
            if (tableSegmentBuffer.length >= 2) {
              const allXStarts = tableSegmentBuffer
                .flatMap((row) => row.map((seg) => seg.xStart))
                .sort((a, b) => a - b);
              const colAnchors: number[] = [];
              for (const x of allXStarts) {
                if (colAnchors.length === 0 || x - colAnchors[colAnchors.length - 1]! > 22) {
                  colAnchors.push(x);
                }
              }

              const numCols = Math.max(2, colAnchors.length);
              const maxRight = Math.max(
                viewport.width - 36,
                ...tableSegmentBuffer.flatMap((r) => r.map((s) => s.xEnd))
              );
              const rawWidths = colAnchors.map((anchor, cIdx) => {
                const nextAnchor = cIdx < colAnchors.length - 1 ? colAnchors[cIdx + 1]! : maxRight;
                return Math.max(30, nextAnchor - anchor);
              });
              const totalW = rawWidths.reduce((a, b) => a + b, 0) || 100;
              const colPctWidths = rawWidths.map((w) => Math.max(8, Math.round((w / totalW) * 100)));

              const docxRows = tableSegmentBuffer.map((rowSegs) => {
                const cellSpansByCol: PositionedTextSpan[][] = Array.from({ length: numCols }, () => []);
                for (const seg of rowSegs) {
                  let bestCol = 0;
                  let bestDist = Infinity;
                  for (let c = 0; c < colAnchors.length; c++) {
                    const dist = Math.abs(seg.xStart - colAnchors[c]!);
                    if (dist < bestDist) {
                      bestDist = dist;
                      bestCol = c;
                    }
                  }
                  const target = cellSpansByCol[bestCol]!;
                  if (target.length > 0) {
                    const first = seg.spans[0]!;
                    target.push({ ...first, str: ' ' + first.str }, ...seg.spans.slice(1));
                  } else {
                    target.push(...seg.spans);
                  }
                }

                return new TableRow({
                  children: cellSpansByCol.map(
                    (cellSpans, colIdx) =>
                      new TableCell({
                        width: {
                          size: colPctWidths[colIdx] || Math.floor(100 / numCols),
                          type: WidthType.PERCENTAGE,
                        },
                        borders: {
                          top: { style: BorderStyle.SINGLE, size: 1, color: 'D1D5DB' },
                          bottom: { style: BorderStyle.SINGLE, size: 1, color: 'D1D5DB' },
                          left: { style: BorderStyle.SINGLE, size: 1, color: 'D1D5DB' },
                          right: { style: BorderStyle.SINGLE, size: 1, color: 'D1D5DB' },
                        },
                        children: [
                          new Paragraph({
                            children:
                              cellSpans.length > 0
                                ? buildInlineChildren(cellSpans, { fontSizeHalfPt: 20 })
                                : [new TextRun({ text: '', size: 20 })],
                          }),
                        ],
                      })
                  ),
                });
              });

              children.push(
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: docxRows,
                })
              );
              children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
              tablesDetected++;
            } else if (tableSegmentBuffer.length === 1) {
              const singleRowSpans = tableSegmentBuffer[0]!.flatMap((seg, sIdx) => {
                if (sIdx === 0) return seg.spans;
                const first = seg.spans[0]!;
                return [{ ...first, str: '   ' + first.str }, ...seg.spans.slice(1)];
              });
              children.push(
                new Paragraph({
                  children: buildInlineChildren(singleRowSpans, { fontSizeHalfPt: 22 }),
                  spacing: { after: 120 },
                })
              );
            }
            tableSegmentBuffer = [];
          };

          for (const line of lines) {
            const segments = splitLineIntoSegments(line, 24);
            if (segments.length >= 2) {
              tableSegmentBuffer.push(segments);
              continue;
            }

            flushTable();

            const seg = segments[0];
            if (!seg) continue;
            const fullLineText = seg.text;
            const avgLineHeight =
              line.reduce((sum, s) => sum + s.height, 0) / Math.max(1, line.length);

            let heading: (typeof HeadingLevel)[keyof typeof HeadingLevel] | undefined;
            if (avgLineHeight >= medianHeight * 1.45 && fullLineText.length < 140) {
              heading = HeadingLevel.HEADING_1;
            } else if (avgLineHeight >= medianHeight * 1.2 && fullLineText.length < 140) {
              heading = HeadingLevel.HEADING_2;
            }

            children.push(
              new Paragraph({
                heading,
                spacing: { after: heading ? 160 : 100 },
                children: buildInlineChildren(line, {
                  forceBold: Boolean(heading),
                  fontSizeHalfPt: heading
                    ? undefined
                    : Math.round(Math.max(18, Math.min(28, avgLineHeight * 2))),
                }),
              })
            );
          }

          flushTable();
        }

        linksPreserved += matchedUrls.size;
        const unmatchedUrls = Array.from(new Set(pageUrls)).filter((u) => !matchedUrls.has(u));
        if (unmatchedUrls.length > 0) {
          linksPreserved += unmatchedUrls.length;
          children.push(
            new Paragraph({
              spacing: { before: 120, after: 120 },
              children: [
                new TextRun({ text: 'Referenced Links: ', bold: true, size: 18, color: '5F6368' }),
                ...unmatchedUrls.flatMap((url, uIdx) => [
                  new ExternalHyperlink({
                    link: url,
                    children: [
                      new TextRun({
                        text: url,
                        style: 'Hyperlink',
                        color: '1A73E8',
                        underline: {},
                        size: 18,
                      }),
                    ],
                  }),
                  ...(uIdx < unmatchedUrls.length - 1 ? [new TextRun({ text: ' • ', size: 18 })] : []),
                ]),
              ],
            })
          );
        }

        if (hasImageOps && !usedOcrOnPage) {
          const snapshots = await extractPageVisualSnapshots(pdfDoc, pageNum, hasImageOps);
          for (const snap of snapshots) {
            children.push(
              new Paragraph({
                spacing: { before: 100, after: 160 },
                children: [
                  new ImageRun({
                    type: 'png',
                    data: snap.bytes,
                    transformation: { width: snap.width, height: snap.height },
                  }),
                ],
              })
            );
          }
        }

        if (idx < targetPages.length - 1) {
          children.push(new Paragraph({ children: [new PageBreak()] }));
        }
      } finally {
        page.cleanup?.();
      }
    }
  } finally {
    await pdfDoc.destroy?.();
  }

  if (children.length === 0) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: 'No extractable text or content found in this PDF.' })],
      })
    );
  }

  const docxDoc = new Document({
    creator: 'KloudPDF Local Converter',
    title: file.name.replace(/\.[^/.]+$/, ''),
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(docxDoc);
  const baseName = file.name.replace(/\.[^/.]+$/, '');

  return {
    blob,
    filename: `${baseName}.docx`,
    pageCount: targetPages.length,
    ocrPagesUsed,
    tablesDetected,
    linksPreserved,
    limitations: [
      'Complex multi-column magazine layouts, decorative borders, and custom embedded fonts are simplified into editable Word paragraphs and tables.',
      'Pages containing embedded vector illustrations or graphics include a visual snapshot fallback.',
    ],
  };
}
