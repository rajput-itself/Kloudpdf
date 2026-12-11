import { PDFDocument, PDFImage, StandardFonts, rgb, degrees, PDFFont } from 'pdf-lib';
import { toBlob } from '../../utils/file';
import { loadPdfDocument } from './render';

export interface WatermarkOptions {
  mode?: 'text' | 'image';
  text?: string;
  imageFile?: File;
  imageScale?: number; // Percentage of page width (10 - 85)
  fontSize?: number;
  opacity?: number;
  rotation?: number; // in degrees (PDF counter-clockwise)
  color?: 'gray' | 'red' | 'blue' | 'black';
  position?: 'center' | 'top' | 'bottom';
  onProgress?: (current: number, total: number) => void;
}

const COLOR_MAP = {
  gray: rgb(0.5, 0.5, 0.5),
  red: rgb(0.85, 0.2, 0.2),
  blue: rgb(0.1, 0.45, 0.9),
  black: rgb(0.1, 0.1, 0.1),
};

function sanitizeWinAnsiText(font: PDFFont, rawText: string): string {
  try {
    font.widthOfTextAtSize(rawText, 12);
    return rawText;
  } catch {
    let safe = '';
    for (const ch of rawText) {
      try {
        font.widthOfTextAtSize(ch, 12);
        safe += ch;
      } catch {
        safe += ' ';
      }
    }
    return safe.trim() || 'WATERMARK';
  }
}

function isEncryptedLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('encrypt');
}

async function rebuildDecryptedPdfViaPdfJs(
  arrayBuffer: ArrayBuffer,
  onProgress?: (current: number, total: number) => void
): Promise<PDFDocument> {
  let pdfjsDoc: Awaited<ReturnType<typeof loadPdfDocument>>;
  try {
    pdfjsDoc = await loadPdfDocument(arrayBuffer);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password') || (err as { name?: string })?.name === 'PasswordException') {
      throw new Error(
        'This PDF is password-protected. Please unlock it first using the Unlock PDF tool before adding a watermark.',
        { cause: err }
      );
    }
    throw new Error(`Unable to open encrypted PDF: ${msg}`, { cause: err });
  }

  try {
    if (typeof document === 'undefined') {
      throw new Error(
        'This PDF uses stream encryption that requires browser canvas rendering to watermark safely.'
      );
    }

    const rebuilt = await PDFDocument.create();
    const total = pdfjsDoc.numPages;

    for (let pageNum = 1; pageNum <= total; pageNum++) {
      onProgress?.(pageNum, total);
      const page = await pdfjsDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const renderScale = 2;
      const renderViewport = page.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(renderViewport.width));
      canvas.height = Math.max(1, Math.round(renderViewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        page.cleanup?.();
        throw new Error('Canvas 2D context unavailable while preparing encrypted PDF.');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
      page.cleanup?.();

      const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
      canvas.width = 0;
      canvas.height = 0;

      const base64 = dataUrl.split(',')[1] || '';
      const binary = atob(base64);
      const jpgBytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        jpgBytes[i] = binary.charCodeAt(i);
      }

      const embeddedImg = await rebuilt.embedJpg(jpgBytes);
      const newPage = rebuilt.addPage([baseViewport.width, baseViewport.height]);
      newPage.drawImage(embeddedImg, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });
    }

    return rebuilt;
  } finally {
    await pdfjsDoc?.destroy?.();
  }
}

async function loadWritablePdfForWatermark(
  arrayBuffer: ArrayBuffer,
  onProgress?: (current: number, total: number) => void
): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(arrayBuffer.slice(0));
  } catch (err) {
    if (!isEncryptedLoadError(err)) {
      throw err;
    }
    return rebuildDecryptedPdfViaPdfJs(arrayBuffer, onProgress);
  }
}

function hasPngMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function hasJpegMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

async function convertImageFileToPngBytes(imageFile: File): Promise<Uint8Array> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new Error('Only PNG and JPEG watermark images are supported in this environment.');
  }
  const bitmap = await createImageBitmap(imageFile);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, bitmap.width);
    canvas.height = Math.max(1, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize canvas for watermark image conversion.');
    }
    ctx.drawImage(bitmap, 0, 0);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode watermark image as PNG.'))),
        'image/png'
      );
    });
    canvas.width = 0;
    canvas.height = 0;
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    bitmap.close?.();
  }
}

async function embedWatermarkImage(pdfDoc: PDFDocument, imageFile: File): Promise<PDFImage> {
  const bytes = new Uint8Array(await imageFile.arrayBuffer());
  if (hasPngMagic(bytes) || imageFile.type === 'image/png') {
    return pdfDoc.embedPng(bytes);
  }
  if (hasJpegMagic(bytes) || imageFile.type === 'image/jpeg' || imageFile.type === 'image/jpg') {
    return pdfDoc.embedJpg(bytes);
  }
  const pngBytes = await convertImageFileToPngBytes(imageFile);
  return pdfDoc.embedPng(pngBytes);
}

export async function addWatermarkToPdf(
  file: File,
  options: WatermarkOptions
): Promise<Blob> {
  const mode = options.mode ?? (options.imageFile ? 'image' : 'text');
  const position = options.position ?? 'center';
  const opacity = options.opacity ?? 0.25;

  if (mode === 'text') {
    const rawText = (options.text ?? '').trim();
    if (!rawText) {
      throw new Error('Watermark text cannot be empty.');
    }
  } else if (!options.imageFile) {
    throw new Error('Please select an image file for the watermark.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await loadWritablePdfForWatermark(arrayBuffer, options.onProgress);
  const pages = pdfDoc.getPages();
  const total = pages.length;

  if (mode === 'image' && options.imageFile) {
    const embeddedImage = await embedWatermarkImage(pdfDoc, options.imageFile);
    const imgDims = embeddedImage.size();
    const aspect = Math.max(0.05, imgDims.width / Math.max(1, imgDims.height));
    const scalePct = Math.min(85, Math.max(10, options.imageScale ?? 30));
    const rotationAngle = options.rotation ?? 0;
    const rad = (rotationAngle * Math.PI) / 180;
    const absCos = Math.abs(Math.cos(rad));
    const absSin = Math.abs(Math.sin(rad));

    for (let i = 0; i < total; i++) {
      options.onProgress?.(i + 1, total);
      const page = pages[i]!;
      const { width, height } = page.getSize();

      let drawWidth = width * (scalePct / 100);
      let drawHeight = drawWidth / aspect;

      // Keep tall images safely inside page bounds
      const maxHeight = position === 'center' ? height * 0.78 : height * 0.35;
      if (drawHeight > maxHeight) {
        drawHeight = maxHeight;
        drawWidth = drawHeight * aspect;
      }

      const rotatedHalfHeight = (drawWidth * absSin + drawHeight * absCos) / 2;
      const verticalMargin = Math.max(36, rotatedHalfHeight + 24);

      const cx = width / 2;
      const cy =
        position === 'top'
          ? Math.max(verticalMargin, height - verticalMargin)
          : position === 'bottom'
            ? Math.min(height - verticalMargin, verticalMargin)
            : height / 2;

      const offsetX = -drawWidth / 2;
      const offsetY = -drawHeight / 2;
      const x = cx + offsetX * Math.cos(rad) - offsetY * Math.sin(rad);
      const y = cy + offsetX * Math.sin(rad) + offsetY * Math.cos(rad);

      page.drawImage(embeddedImage, {
        x,
        y,
        width: drawWidth,
        height: drawHeight,
        opacity,
        rotate: degrees(rotationAngle),
      });
    }

    const pdfBytes = await pdfDoc.save();
    return toBlob(pdfBytes, 'application/pdf');
  }

  const rawText = (options.text ?? '').trim();
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const text = sanitizeWinAnsiText(font, rawText);

  const requestedFontSize = Math.min(240, Math.max(8, options.fontSize ?? 48));
  const rotationAngle =
    options.rotation !== undefined ? options.rotation : position === 'center' ? 45 : 0;
  const textColor = COLOR_MAP[options.color ?? 'gray'] || COLOR_MAP.gray;

  for (let i = 0; i < total; i++) {
    options.onProgress?.(i + 1, total);
    const page = pages[i]!;
    const { width, height } = page.getSize();

    const rad = (rotationAngle * Math.PI) / 180;
    const absCos = Math.abs(Math.cos(rad));
    const absSin = Math.abs(Math.sin(rad));

    const rawWidth = Math.max(1, font.widthOfTextAtSize(text, requestedFontSize));
    const maxAllowedSpan =
      position === 'center'
        ? (width * absCos + height * absSin) * 0.82
        : width * 0.88;
    const fitScale = rawWidth > maxAllowedSpan ? maxAllowedSpan / rawWidth : 1;
    const fontSize = Math.max(10, requestedFontSize * fitScale);

    const textWidth = font.widthOfTextAtSize(text, fontSize);
    const textHeight = font.heightAtSize(fontSize);

    const rotatedHalfHeight = (textWidth * absSin + textHeight * absCos) / 2;
    const verticalMargin = Math.max(44, rotatedHalfHeight + 24);

    const cx = width / 2;
    const cy =
      position === 'top'
        ? Math.max(verticalMargin, height - verticalMargin)
        : position === 'bottom'
          ? Math.min(height - verticalMargin, verticalMargin)
          : height / 2;

    const offsetX = -textWidth / 2;
    const offsetY = -textHeight * 0.35;
    const x = cx + offsetX * Math.cos(rad) - offsetY * Math.sin(rad);
    const y = cy + offsetX * Math.sin(rad) + offsetY * Math.cos(rad);

    page.drawText(text, {
      x,
      y,
      size: fontSize,
      font,
      color: textColor,
      opacity,
      rotate: degrees(rotationAngle),
    });
  }

  const pdfBytes = await pdfDoc.save();
  return toBlob(pdfBytes, 'application/pdf');
}
