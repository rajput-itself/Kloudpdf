/**
 * KloudPDF — Visual PDF Editor Export Engine
 * Applies user edits (text, images, shapes, drawings, highlights, signatures)
 * to original PDF documents using pdf-lib, preserving 100% vector content and quality.
 */

import {
  PDFDocument,
  PDFName,
  PDFArray,
  PDFString,
  rgb,
  degrees,
  StandardFonts,
  PDFFont,
  PDFPage,
} from 'pdf-lib';
import {
  EditorObject,
  TextEditorObject,
  ImageEditorObject,
  ShapeEditorObject,
  DrawingEditorObject,
  HighlightEditorObject,
  WhiteoutEditorObject,
  SymbolEditorObject,
  LinkEditorObject,
  FormFieldEditorObject,
  StampEditorObject,
  NoteEditorObject,
  SignatureEditorObject,
  RedactionEditorObject,
  StandardFontFamily,
  ContentEditState,
} from '../../types/editor';
import { hexToPdfRgb, toPdfLibCoordinates } from './editorCoordinates';
import { applyContentStreamEdits } from './contentEditorEngine';
import { applyPermanentRedaction, RedactionArea } from './redaction';
import { toBlob } from '../../utils/file';

/**
 * Font cache to prevent re-embedding the same standard fonts multiple times per document.
 */
class FontCache {
  private cache = new Map<string, PDFFont>();

  constructor(private pdfDoc: PDFDocument) {}

  async getFont(family: StandardFontFamily, isBold: boolean, isItalic: boolean): Promise<PDFFont> {
    const key = `${family}-${isBold ? 'B' : ''}-${isItalic ? 'I' : ''}`;
    if (this.cache.has(key)) {
      return this.cache.get(key)!;
    }

    let fontRef: StandardFonts;

    if (family === 'TimesRoman') {
      if (isBold && isItalic) fontRef = StandardFonts.TimesRomanBoldItalic;
      else if (isBold) fontRef = StandardFonts.TimesRomanBold;
      else if (isItalic) fontRef = StandardFonts.TimesRomanItalic;
      else fontRef = StandardFonts.TimesRoman;
    } else if (family === 'Courier') {
      if (isBold && isItalic) fontRef = StandardFonts.CourierBoldOblique;
      else if (isBold) fontRef = StandardFonts.CourierBold;
      else if (isItalic) fontRef = StandardFonts.CourierOblique;
      else fontRef = StandardFonts.Courier;
    } else {
      // Default Helvetica
      if (isBold && isItalic) fontRef = StandardFonts.HelveticaBoldOblique;
      else if (isBold) fontRef = StandardFonts.HelveticaBold;
      else if (isItalic) fontRef = StandardFonts.HelveticaOblique;
      else fontRef = StandardFonts.Helvetica;
    }

    const font = await this.pdfDoc.embedFont(fontRef);
    this.cache.set(key, font);
    return font;
  }
}

function canEncodeWinAnsi(text: string, font: PDFFont): boolean {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

function toWinAnsiSafeText(line: string, font: PDFFont): string {
  const normalized = line
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ');
  if (canEncodeWinAnsi(normalized, font)) {
    return normalized;
  }
  let out = '';
  for (const ch of normalized) {
    out += canEncodeWinAnsi(ch, font) ? ch : '?';
  }
  return out;
}

/**
 * Renders Unicode / non-WinAnsi text cleanly to a 3x high-DPI transparent PNG
 * using browser font shaping so scripts like Hindi, CJK, Arabic, and symbols never turn into '?'.
 */
async function drawUnicodeTextAsImage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  obj: TextEditorObject,
  coords: { x: number; y: number; width: number; height: number }
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const scale = 3;
  const wPx = Math.max(40, Math.ceil(coords.width * scale));
  const hPx = Math.max(20, Math.ceil(coords.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  ctx.clearRect(0, 0, wPx, hPx);
  ctx.globalAlpha = obj.opacity ?? 1;
  if (obj.backgroundColor && obj.backgroundColor !== 'transparent') {
    ctx.fillStyle = obj.backgroundColor;
    ctx.fillRect(0, 0, wPx, hPx);
  }
  ctx.fillStyle = obj.color || '#202124';
  const fontStack =
    obj.fontFamily === 'TimesRoman'
      ? '"Times New Roman", Georgia, serif'
      : obj.fontFamily === 'Courier'
      ? '"Courier New", monospace'
      : 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const fontSize = (obj.fontSize || 14) * scale;
  ctx.font = `${obj.isItalic ? 'italic ' : ''}${obj.isBold ? 'bold ' : ''}${fontSize}px ${fontStack}`;
  ctx.textBaseline = 'top';

  const lines = (obj.text || '').split('\n');
  const lineSpacing = fontSize * (obj.lineHeight || 1.25);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line && lines.length > 1) continue;
    let drawX = 0;
    if (obj.textAlign === 'center') {
      const m = ctx.measureText(line);
      drawX = Math.max(0, (wPx - m.width) / 2);
    } else if (obj.textAlign === 'right') {
      const m = ctx.measureText(line);
      drawX = Math.max(0, wPx - m.width);
    }
    ctx.fillText(line, drawX, i * lineSpacing);
    if (obj.isUnderline && line.trim()) {
      const m = ctx.measureText(line);
      ctx.fillRect(drawX, i * lineSpacing + fontSize * 1.05, m.width, Math.max(2, scale * 1.2));
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) return false;

  const pngBytes = new Uint8Array(await blob.arrayBuffer());
  const embedded = await pdfDoc.embedPng(pngBytes);
  page.drawImage(embedded, {
    x: coords.x,
    y: coords.y,
    width: coords.width,
    height: coords.height,
    opacity: obj.opacity ?? 1,
  });
  return true;
}

/**
 * Converts a base64 data URL to a Uint8Array byte buffer.
 */
function dataUrlToBytes(dataUrl: string): Uint8Array {
  const parts = dataUrl.split(',');
  const base64Str = parts.length > 1 ? parts[1]! : parts[0]!;
  const binaryStr = atob(base64Str);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

/**
 * Draws text object on a PDF page with accurate multiline handling and font selection.
 */
async function drawTextOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  obj: TextEditorObject,
  fontCache: FontCache,
  pWidth: number,
  pHeight: number,
  rotation: number
): Promise<void> {
  const font = await fontCache.getFont(obj.fontFamily, obj.isBold, obj.isItalic);
  const { r, g, b } = hexToPdfRgb(obj.color);
  const color = rgb(r, g, b);
  const fontSize = obj.fontSize || 14;
  const lineHeightMultiplier = obj.lineHeight || 1.25;
  const lineSpacing = fontSize * lineHeightMultiplier;

  const lines = (obj.text || '').split('\n');
  const totalTextHeight = lines.length * lineSpacing;

  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width || 100,
    Math.max(totalTextHeight, obj.height || totalTextHeight),
    pWidth,
    pHeight,
    rotation
  );

  // If text contains non-WinAnsi Unicode glyphs (e.g., Hindi, CJK, Arabic, emojis), render with browser Unicode shaping
  const needsUnicode = lines.some((l) => {
    const normalized = l
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '*')
      .replace(/\u00A0/g, ' ');
    return !canEncodeWinAnsi(normalized, font);
  });

  if (needsUnicode && (await drawUnicodeTextAsImage(pdfDoc, page, obj, coords))) {
    return;
  }

  // Standard WinAnsi vector text rendering
  const vectorCoords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width || 100,
    totalTextHeight,
    pWidth,
    pHeight,
    rotation
  );

  if (obj.backgroundColor && obj.backgroundColor !== 'transparent') {
    const bg = hexToPdfRgb(obj.backgroundColor);
    page.drawRectangle({
      x: vectorCoords.x - 2,
      y: vectorCoords.y - 2,
      width: vectorCoords.width + 4,
      height: vectorCoords.height + 4,
      color: rgb(bg.r, bg.g, bg.b),
      opacity: obj.opacity ?? 1,
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    if (!rawLine && lines.length > 1) continue;
    const line = toWinAnsiSafeText(rawLine, font);
    const textWidth = font.widthOfTextAtSize(line, fontSize);

    let lineX = vectorCoords.x;
    if (obj.textAlign === 'center') {
      lineX += Math.max(0, (vectorCoords.width - textWidth) / 2);
    } else if (obj.textAlign === 'right') {
      lineX += Math.max(0, vectorCoords.width - textWidth);
    }

    const lineY =
      vectorCoords.y + (totalTextHeight - (i + 1) * lineSpacing) + (lineSpacing - fontSize);

    page.drawText(line, {
      x: lineX,
      y: lineY,
      size: fontSize,
      font,
      color,
      opacity: obj.opacity ?? 1,
    });

    if (obj.isUnderline && line.trim()) {
      const underlineY = lineY - Math.max(1.5, fontSize * 0.12);
      page.drawLine({
        start: { x: lineX, y: underlineY },
        end: { x: lineX + textWidth, y: underlineY },
        thickness: Math.max(0.8, fontSize * 0.065),
        color,
        opacity: obj.opacity ?? 1,
      });
    }
  }
}

/**
 * Draws image object on a PDF page with format embedding (PNG or JPEG).
 */
async function drawImageOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  obj: ImageEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): Promise<void> {
  const bytes = dataUrlToBytes(obj.dataUrl);
  let embeddedImage;

  try {
    if (obj.mimeType === 'image/png' || obj.dataUrl.startsWith('data:image/png')) {
      embeddedImage = await pdfDoc.embedPng(new Uint8Array(bytes.slice()));
    } else {
      embeddedImage = await pdfDoc.embedJpg(new Uint8Array(bytes.slice()));
    }
  } catch {
    // Graceful fallback: try alternate embed if header differed
    try {
      embeddedImage = await pdfDoc.embedPng(new Uint8Array(bytes.slice()));
    } catch {
      embeddedImage = await pdfDoc.embedJpg(new Uint8Array(bytes.slice()));
    }
  }

  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  const rotDeg = ((obj.rotation || 0) % 360 + 360) % 360;
  if (rotDeg === 0) {
    page.drawImage(embeddedImage, {
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      opacity: obj.opacity ?? 1,
    });
    return;
  }

  // Match CSS transform-origin: center center with clockwise screen rotation
  const cx = coords.x + coords.width / 2;
  const cy = coords.y + coords.height / 2;
  const rad = (-rotDeg * Math.PI) / 180;
  const dx = -coords.width / 2;
  const dy = -coords.height / 2;
  const rotatedX = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
  const rotatedY = cy + dx * Math.sin(rad) + dy * Math.cos(rad);

  page.drawImage(embeddedImage, {
    x: rotatedX,
    y: rotatedY,
    width: coords.width,
    height: coords.height,
    rotate: degrees(-rotDeg),
    opacity: obj.opacity ?? 1,
  });
}

/**
 * Draws shapes (rectangle, circle, line, arrow) on a PDF page.
 */
function drawShapeOnPage(
  page: PDFPage,
  obj: ShapeEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  const { r: sr, g: sg, b: sb } = hexToPdfRgb(obj.strokeColor);
  const strokeColor = rgb(sr, sg, sb);
  const strokeWidth = obj.strokeWidth || 2;
  const opacity = obj.opacity ?? 1;

  const hasFill = obj.fillColor && obj.fillColor !== 'transparent';
  let fillColor = undefined;
  if (hasFill) {
    const { r: fr, g: fg, b: fb } = hexToPdfRgb(obj.fillColor);
    fillColor = rgb(fr, fg, fb);
  }

  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  switch (obj.type) {
    case 'rectangle': {
      page.drawRectangle({
        x: coords.x,
        y: coords.y,
        width: coords.width,
        height: coords.height,
        borderColor: strokeColor,
        borderWidth: strokeWidth,
        color: fillColor,
        opacity,
      });
      break;
    }

    case 'circle': {
      const cx = coords.x + coords.width / 2;
      const cy = coords.y + coords.height / 2;
      page.drawEllipse({
        x: cx,
        y: cy,
        xScale: coords.width / 2,
        yScale: coords.height / 2,
        borderColor: strokeColor,
        borderWidth: strokeWidth,
        color: fillColor,
        opacity,
      });
      break;
    }

    case 'line': {
      const startX = coords.x;
      const startY = coords.y + coords.height;
      const endX = coords.x + coords.width;
      const endY = coords.y;

      page.drawLine({
        start: { x: startX, y: startY },
        end: { x: endX, y: endY },
        thickness: strokeWidth,
        color: strokeColor,
        opacity,
      });
      break;
    }

    case 'arrow': {
      const startX = coords.x;
      const startY = coords.y + coords.height;
      const endX = coords.x + coords.width;
      const endY = coords.y;

      // Shaft
      page.drawLine({
        start: { x: startX, y: startY },
        end: { x: endX, y: endY },
        thickness: strokeWidth,
        color: strokeColor,
        opacity,
      });

      // Arrow head calculations
      const angle = Math.atan2(endY - startY, endX - startX);
      const headLength = Math.max(10, strokeWidth * 4);
      const arrowAngle = Math.PI / 6; // 30 degrees

      const x1 = endX - headLength * Math.cos(angle - arrowAngle);
      const y1 = endY - headLength * Math.sin(angle - arrowAngle);
      const x2 = endX - headLength * Math.cos(angle + arrowAngle);
      const y2 = endY - headLength * Math.sin(angle + arrowAngle);

      page.drawLine({
        start: { x: endX, y: endY },
        end: { x: x1, y: y1 },
        thickness: strokeWidth,
        color: strokeColor,
        opacity,
      });

      page.drawLine({
        start: { x: endX, y: endY },
        end: { x: x2, y: y2 },
        thickness: strokeWidth,
        color: strokeColor,
        opacity,
      });
      break;
    }

    case 'underline': {
      const yPos = coords.y + Math.min(2, coords.height / 4);
      page.drawLine({
        start: { x: coords.x, y: yPos },
        end: { x: coords.x + coords.width, y: yPos },
        thickness: strokeWidth,
        color: strokeColor,
        opacity,
      });
      break;
    }

    case 'strikethrough': {
      const yPos = coords.y + coords.height / 2;
      page.drawLine({
        start: { x: coords.x, y: yPos },
        end: { x: coords.x + coords.width, y: yPos },
        thickness: strokeWidth,
        color: strokeColor,
        opacity,
      });
      break;
    }
  }
}

/**
 * Draws freehand drawings by connecting sequential sample points.
 */
function drawFreehandOnPage(
  page: PDFPage,
  obj: DrawingEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  if (!obj.points || obj.points.length < 2) return;

  const { r, g, b } = hexToPdfRgb(obj.strokeColor);
  const color = rgb(r, g, b);
  const strokeWidth = obj.strokeWidth || 2;
  const opacity = obj.opacity ?? 1;

  for (let i = 0; i < obj.points.length - 1; i++) {
    const pt1 = obj.points[i]!;
    const pt2 = obj.points[i + 1]!;

    const c1 = toPdfLibCoordinates(pt1.x, pt1.y, 1, 1, pWidth, pHeight, rotation);
    const c2 = toPdfLibCoordinates(pt2.x, pt2.y, 1, 1, pWidth, pHeight, rotation);

    page.drawLine({
      start: { x: c1.x, y: c1.y },
      end: { x: c2.x, y: c2.y },
      thickness: strokeWidth,
      color,
      opacity,
    });
  }
}

/**
 * Draws highlight box with semi-translucent color wash.
 */
function drawHighlightOnPage(
  page: PDFPage,
  obj: HighlightEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  const { r, g, b } = hexToPdfRgb(obj.color || '#ffeb3b');
  const color = rgb(r, g, b);
  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  page.drawRectangle({
    x: coords.x,
    y: coords.y,
    width: coords.width,
    height: coords.height,
    color,
    opacity: obj.opacity ?? 0.35,
  });
}

/**
 * Draws styled text note / callout card on the page.
 */
async function drawNoteOnPage(
  page: PDFPage,
  obj: NoteEditorObject,
  fontCache: FontCache,
  pWidth: number,
  pHeight: number,
  rotation: number
): Promise<void> {
  const { r: br, g: bg, b: bb } = hexToPdfRgb(obj.bgColor || '#fef3c7');
  const bgColor = rgb(br, bg, bb);

  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width || 160,
    obj.height || 100,
    pWidth,
    pHeight,
    rotation
  );

  // Background note card
  page.drawRectangle({
    x: coords.x,
    y: coords.y,
    width: coords.width,
    height: coords.height,
    color: bgColor,
    borderColor: rgb(0.85, 0.75, 0.3),
    borderWidth: 1,
    opacity: 0.95,
  });

  // Note header
  const headerHeight = 16;
  page.drawRectangle({
    x: coords.x,
    y: coords.y + coords.height - headerHeight,
    width: coords.width,
    height: headerHeight,
    color: rgb(0.95, 0.85, 0.4),
  });

  // Note text content
  const font = await fontCache.getFont('Helvetica', false, false);
  const lines = (obj.text || 'Note').split('\n').slice(0, 5);
  const fontSize = 10;
  const lineSpacing = 13;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const line = toWinAnsiSafeText(rawLine, font);
    const lineY = coords.y + (coords.height - headerHeight - 12 - i * lineSpacing);
    if (lineY < coords.y + 4) break;

    page.drawText(line, {
      x: coords.x + 8,
      y: lineY,
      size: fontSize,
      font,
      color: rgb(0.15, 0.15, 0.15),
    });
  }
}

/**
 * Draws signature onto PDF page by embedding transparent PNG.
 */
async function drawSignatureOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  obj: SignatureEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): Promise<void> {
  const bytes = dataUrlToBytes(obj.dataUrl);
  let embeddedImage;
  try {
    embeddedImage = await pdfDoc.embedPng(new Uint8Array(bytes.slice()));
  } catch {
    embeddedImage = await pdfDoc.embedJpg(new Uint8Array(bytes.slice()));
  }

  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  const rotDeg = ((obj.rotation || 0) % 360 + 360) % 360;
  if (rotDeg === 0) {
    page.drawImage(embeddedImage, {
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      opacity: obj.opacity ?? 1,
    });
    return;
  }

  // Match CSS transform-origin: center center with clockwise screen rotation
  const cx = coords.x + coords.width / 2;
  const cy = coords.y + coords.height / 2;
  const rad = (-rotDeg * Math.PI) / 180;
  const dx = -coords.width / 2;
  const dy = -coords.height / 2;
  const rotatedX = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
  const rotatedY = cy + dx * Math.sin(rad) + dy * Math.cos(rad);

  page.drawImage(embeddedImage, {
    x: rotatedX,
    y: rotatedY,
    width: coords.width,
    height: coords.height,
    rotate: degrees(-rotDeg),
    opacity: obj.opacity ?? 1,
  });
}

function drawWhiteoutOnPage(
  page: PDFPage,
  obj: WhiteoutEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  const { r, g, b } = hexToPdfRgb(obj.color || '#ffffff');
  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  page.drawRectangle({
    x: coords.x,
    y: coords.y,
    width: coords.width,
    height: coords.height,
    color: rgb(r, g, b),
    opacity: obj.opacity ?? 1,
  });
}

function drawSymbolOnPage(
  page: PDFPage,
  obj: SymbolEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  const { r, g, b } = hexToPdfRgb(obj.color || '#137333');
  const color = rgb(r, g, b);
  const opacity = obj.opacity ?? 1;
  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );
  const strokeWidth = obj.strokeWidth || Math.max(1.8, Math.min(coords.width, coords.height) * 0.14);

  if (obj.symbol === 'check') {
    const p1 = { x: coords.x + coords.width * 0.16, y: coords.y + coords.height * 0.48 };
    const p2 = { x: coords.x + coords.width * 0.4, y: coords.y + coords.height * 0.22 };
    const p3 = { x: coords.x + coords.width * 0.86, y: coords.y + coords.height * 0.8 };
    page.drawLine({ start: p1, end: p2, thickness: strokeWidth, color, opacity });
    page.drawLine({ start: p2, end: p3, thickness: strokeWidth, color, opacity });
  } else if (obj.symbol === 'cross') {
    page.drawLine({
      start: { x: coords.x + coords.width * 0.2, y: coords.y + coords.height * 0.2 },
      end: { x: coords.x + coords.width * 0.8, y: coords.y + coords.height * 0.8 },
      thickness: strokeWidth,
      color,
      opacity,
    });
    page.drawLine({
      start: { x: coords.x + coords.width * 0.2, y: coords.y + coords.height * 0.8 },
      end: { x: coords.x + coords.width * 0.8, y: coords.y + coords.height * 0.2 },
      thickness: strokeWidth,
      color,
      opacity,
    });
  } else {
    page.drawEllipse({
      x: coords.x + coords.width / 2,
      y: coords.y + coords.height / 2,
      xScale: coords.width * 0.34,
      yScale: coords.height * 0.34,
      color,
      opacity,
    });
  }
}

function sanitizeHrefUrl(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function drawLinkOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  obj: LinkEditorObject,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  if (obj.showBorder) {
    const { r, g, b } = hexToPdfRgb(obj.borderColor || '#1a73e8');
    page.drawRectangle({
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      borderColor: rgb(r, g, b),
      borderWidth: 1,
      opacity: 0.7,
    });
  }

  const rect = [coords.x, coords.y, coords.x + coords.width, coords.y + coords.height];
  let safeUrl: string | null = null;
  if (obj.linkType !== 'page') {
    safeUrl = sanitizeHrefUrl(obj.url);
    if (!safeUrl) return;
  }

  const annotDict =
    obj.linkType === 'page'
      ? pdfDoc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: rect,
          Border: [0, 0, 0],
          Dest: [
            pdfDoc.getPage(Math.max(0, Math.min(pdfDoc.getPageCount() - 1, (obj.targetPage || 1) - 1))).ref,
            PDFName.of('Fit'),
          ],
        })
      : pdfDoc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: rect,
          Border: [0, 0, 0],
          A: {
            Type: 'Action',
            S: 'URI',
            URI: PDFString.of(safeUrl!),
          },
        });

  const annotRef = pdfDoc.context.register(annotDict);
  const existingAnnots = page.node.lookup(PDFName.of('Annots'));
  if (existingAnnots instanceof PDFArray) {
    existingAnnots.push(annotRef);
  } else {
    page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([annotRef]));
  }
}

function drawFormFieldOnPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  obj: FormFieldEditorObject,
  usedNames: Set<string>,
  pWidth: number,
  pHeight: number,
  rotation: number
): void {
  const form = pdfDoc.getForm();
  const baseName = (obj.fieldName || `field_${obj.fieldType}`).replace(/[^a-zA-Z0-9_.-]/g, '_');

  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );

  if (obj.fieldType === 'radio') {
    let radioGroup: ReturnType<typeof form.createRadioGroup>;
    try {
      radioGroup = form.getRadioGroup(baseName);
    } catch {
      radioGroup = form.createRadioGroup(baseName);
    }
    const optVal = (obj.radioValue || obj.defaultValue || `opt_${obj.id.slice(-4)}`).trim();
    radioGroup.addOptionToPage(optVal, page, {
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      borderWidth: 1,
      borderColor: rgb(0.25, 0.25, 0.28),
      backgroundColor: rgb(1, 1, 1),
    });
    if (obj.isChecked) {
      try {
        radioGroup.select(optVal);
      } catch {
        // Ignore if option value invalid
      }
    }
    if (obj.isRequired) radioGroup.enableRequired();
    return;
  }

  let uniqueName = baseName;
  let counter = 2;
  while (usedNames.has(uniqueName)) {
    uniqueName = `${baseName}_${counter++}`;
  }
  usedNames.add(uniqueName);

  if (obj.fieldType === 'checkbox') {
    const cb = form.createCheckBox(uniqueName);
    if (obj.isChecked) cb.check();
    if (obj.isRequired) cb.enableRequired();
    cb.addToPage(page, {
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      borderWidth: 1,
      borderColor: rgb(0.25, 0.25, 0.28),
      backgroundColor: rgb(1, 1, 1),
    });
  } else if (obj.fieldType === 'dropdown') {
    const dd = form.createDropdown(uniqueName);
    const opts = obj.options && obj.options.length > 0 ? obj.options : ['Option 1', 'Option 2'];
    dd.addOptions(opts);
    if (obj.defaultValue && opts.includes(obj.defaultValue)) {
      dd.select(obj.defaultValue);
    }
    if (obj.isRequired) dd.enableRequired();
    dd.addToPage(page, {
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      borderWidth: 1,
      borderColor: rgb(0.25, 0.25, 0.28),
      backgroundColor: rgb(1, 1, 1),
    });
  } else {
    const tf = form.createTextField(uniqueName);
    if (obj.defaultValue) tf.setText(obj.defaultValue);
    if (obj.fontSize) tf.setFontSize(obj.fontSize);
    if (obj.isRequired) tf.enableRequired();
    tf.addToPage(page, {
      x: coords.x,
      y: coords.y,
      width: coords.width,
      height: coords.height,
      borderWidth: 1,
      borderColor: rgb(0.25, 0.25, 0.28),
      backgroundColor: rgb(1, 1, 1),
    });
  }
}

async function drawStampOnPage(
  page: PDFPage,
  obj: StampEditorObject,
  fontCache: FontCache,
  pWidth: number,
  pHeight: number,
  rotation: number
): Promise<void> {
  const coords = toPdfLibCoordinates(
    obj.x,
    obj.y,
    obj.width,
    obj.height,
    pWidth,
    pHeight,
    rotation
  );
  const { r, g, b } = hexToPdfRgb(obj.color || '#d93025');
  const stampColor = rgb(r, g, b);
  const opacity = obj.opacity ?? 0.92;
  const boldFont = await fontCache.getFont('Helvetica', true, false);
  const label = toWinAnsiSafeText((obj.label || 'APPROVED').toUpperCase(), boldFont);

  page.drawRectangle({
    x: coords.x,
    y: coords.y,
    width: coords.width,
    height: coords.height,
    borderColor: stampColor,
    borderWidth: Math.max(1.5, Math.min(3, coords.height * 0.08)),
    color: stampColor,
    opacity: opacity * 0.1,
    borderOpacity: opacity,
  });

  const maxTextW = Math.max(20, coords.width - 10);
  let fontSize = Math.max(8, Math.min(20, coords.height * 0.48));
  let tw = boldFont.widthOfTextAtSize(label, fontSize);
  if (tw > maxTextW && tw > 0) {
    fontSize = Math.max(7, fontSize * (maxTextW / tw));
    tw = boldFont.widthOfTextAtSize(label, fontSize);
  }

  page.drawText(label, {
    x: coords.x + Math.max(4, (coords.width - tw) / 2),
    y: coords.y + Math.max(3, (coords.height - fontSize * 0.72) / 2),
    size: fontSize,
    font: boldFont,
    color: stampColor,
    opacity,
  });
}

/**
 * Core Export Engine: Applies all editor objects onto the original PDF document.
 * Returns a downloadable PDF Blob.
 */
export async function exportEditedPdf(
  originalPdfData: ArrayBuffer | Uint8Array,
  objects: EditorObject[],
  onProgress?: (current: number, total: number, message: string) => void,
  contentEdits?: ContentEditState
): Promise<Blob> {
  onProgress?.(1, 10, 'Loading original PDF document...');

  // Ensure originalPdfData is safe and not detached
  let safeBytes: Uint8Array;
  try {
    if (originalPdfData instanceof Uint8Array) {
      safeBytes = new Uint8Array(originalPdfData.slice());
    } else {
      safeBytes = new Uint8Array(originalPdfData.slice(0));
    }
  } catch {
    throw new Error('PDF document buffer is invalid or detached. Please reload your document.');
  }

  // Phase 2: If there are genuine content stream edits (text edits/deletions, image replacements),
  // rewrite content streams and XObjects first, preserving 100% vector document integrity.
  if (
    contentEdits &&
    (Object.keys(contentEdits.modifiedTexts).length > 0 ||
      Object.keys(contentEdits.modifiedImages).length > 0)
  ) {
    onProgress?.(2, 10, 'Rewriting PDF content streams...');
    safeBytes = await applyContentStreamEdits(safeBytes, contentEdits, (msg) =>
      onProgress?.(2, 10, msg)
    );
  }

  const pdfDoc = await PDFDocument.load(safeBytes, { ignoreEncryption: true });
  const fontCache = new FontCache(pdfDoc);
  const usedFormNames = new Set<string>();
  try {
    for (const f of pdfDoc.getForm().getFields()) {
      usedFormNames.add(f.getName());
    }
  } catch {
    // Ignore if document has no existing AcroForm
  }

  const totalPages = pdfDoc.getPageCount();
  const pendingRedactions: RedactionArea[] = [];

  // Group non-redaction objects by 1-based page number; defer redactions to permanent rasterization
  const pageObjectsMap = new Map<number, EditorObject[]>();
  for (const obj of objects) {
    if (obj.type === 'redaction') {
      const rObj = obj as RedactionEditorObject;
      pendingRedactions.push({
        id: rObj.id,
        pageNumber: rObj.pageNumber,
        x: rObj.x,
        y: rObj.y,
        width: rObj.width,
        height: rObj.height,
      });
      continue;
    }
    const list = pageObjectsMap.get(obj.pageNumber) || [];
    list.push(obj);
    pageObjectsMap.set(obj.pageNumber, list);
  }

  onProgress?.(3, 10, 'Applying edits across pages...');

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    const pageItems = pageObjectsMap.get(pageNum);
    if (!pageItems || pageItems.length === 0) continue;

    const page = pdfDoc.getPage(pageNum - 1);
    const { width: pWidth, height: pHeight } = page.getSize();
    const rotation = page.getRotation().angle;

    for (const item of pageItems) {
      switch (item.type) {
        case 'text':
          await drawTextOnPage(pdfDoc, page, item as TextEditorObject, fontCache, pWidth, pHeight, rotation);
          break;
        case 'image':
          await drawImageOnPage(pdfDoc, page, item as ImageEditorObject, pWidth, pHeight, rotation);
          break;
        case 'rectangle':
        case 'circle':
        case 'line':
        case 'arrow':
        case 'underline':
        case 'strikethrough':
          drawShapeOnPage(page, item as ShapeEditorObject, pWidth, pHeight, rotation);
          break;
        case 'drawing':
          drawFreehandOnPage(page, item as DrawingEditorObject, pWidth, pHeight, rotation);
          break;
        case 'highlight':
          drawHighlightOnPage(page, item as HighlightEditorObject, pWidth, pHeight, rotation);
          break;
        case 'whiteout':
          drawWhiteoutOnPage(page, item as WhiteoutEditorObject, pWidth, pHeight, rotation);
          break;
        case 'symbol':
          drawSymbolOnPage(page, item as SymbolEditorObject, pWidth, pHeight, rotation);
          break;
        case 'link':
          drawLinkOnPage(pdfDoc, page, item as LinkEditorObject, pWidth, pHeight, rotation);
          break;
        case 'form-field':
          drawFormFieldOnPage(pdfDoc, page, item as FormFieldEditorObject, usedFormNames, pWidth, pHeight, rotation);
          break;
        case 'stamp':
          await drawStampOnPage(page, item as StampEditorObject, fontCache, pWidth, pHeight, rotation);
          break;
        case 'note':
          await drawNoteOnPage(page, item as NoteEditorObject, fontCache, pWidth, pHeight, rotation);
          break;
        case 'signature':
          await drawSignatureOnPage(pdfDoc, page, item as SignatureEditorObject, pWidth, pHeight, rotation);
          break;
      }
    }
  }

  onProgress?.(8, 10, 'Compiling and optimizing PDF output...');
  const pdfBytes = await pdfDoc.save();

  if (pendingRedactions.length > 0) {
    onProgress?.(9, 10, 'Permanently burning redactions...');
    const redacted = await applyPermanentRedaction(new Uint8Array(pdfBytes), pendingRedactions, {
      mode: 'raster-guaranteed',
    });
    if (!redacted.securityVerified) {
      throw new Error('Redaction verification detected unremoved underlying text.');
    }
    onProgress?.(10, 10, 'Document ready for download.');
    return redacted.blob;
  }

  onProgress?.(10, 10, 'Document ready for download.');
  return toBlob(pdfBytes, 'application/pdf');
}
