import { PDFDocument, PageSizes } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import JSZip from 'jszip';
import { loadPdfDocument, renderPageToCanvas } from './render';
import { toBlob } from '../../utils/file';
import type { ProgressCallback } from './advancedSplitAndMix';

/**
 * Arranges 2, 4, 6, or 9 PDF pages per output sheet (N-up imposition).
 */
export async function createNupPdf(
  file: File,
  options: ProgressCallback & {
    pagesPerSheet?: 2 | 4 | 6 | 9;
    paperSize?: 'a4' | 'letter';
    marginPt?: number;
  } = {}
): Promise<Blob> {
  const n = options.pagesPerSheet ?? 4;
  const margin = Math.max(0, options.marginPt ?? 16);
  const paper = options.paperSize === 'letter' ? PageSizes.Letter : PageSizes.A4;

  // Grid dimensions (cols x rows) and sheet orientation
  const gridMap: Record<2 | 4 | 6 | 9, { cols: number; rows: number; landscape: boolean }> = {
    2: { cols: 2, rows: 1, landscape: true },
    4: { cols: 2, rows: 2, landscape: false },
    6: { cols: 3, rows: 2, landscape: true },
    9: { cols: 3, rows: 3, landscape: false },
  };
  const { cols, rows, landscape } = gridMap[n];
  const sheetW = landscape ? paper[1] : paper[0];
  const sheetH = landscape ? paper[0] : paper[1];

  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());

  const cellW = (sheetW - margin * (cols + 1)) / cols;
  const cellH = (sheetH - margin * (rows + 1)) / rows;
  const totalSheets = Math.ceil(embeddedPages.length / n);

  for (let s = 0; s < totalSheets; s++) {
    options.onProgress?.(s + 1, totalSheets, `Building N-up sheet ${s + 1} of ${totalSheets}...`);
    const sheet = outDoc.addPage([sheetW, sheetH]);
    for (let slot = 0; slot < n; slot++) {
      const pageIdx = s * n + slot;
      if (pageIdx >= embeddedPages.length) break;
      const emb = embeddedPages[pageIdx]!;
      const col = slot % cols;
      const row = Math.floor(slot / cols);

      const scale = Math.min(cellW / Math.max(1, emb.width), cellH / Math.max(1, emb.height));
      const drawW = emb.width * scale;
      const drawH = emb.height * scale;

      const cellX = margin + col * (cellW + margin);
      const cellY = sheetH - margin - (row + 1) * cellH - row * margin;

      sheet.drawPage(emb, {
        x: cellX + (cellW - drawW) / 2,
        y: cellY + (cellH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  return toBlob(await outDoc.save(), 'application/pdf');
}

/**
 * Resizes all PDF pages to a target paper size and/or adds uniform padding margins.
 */
export async function resizePdfPages(
  file: File,
  options: ProgressCallback & {
    targetSize?: 'a4' | 'letter' | 'legal' | 'a3';
    marginPt?: number;
  } = {}
): Promise<Blob> {
  const sizeMap: Record<'a4' | 'letter' | 'legal' | 'a3', [number, number]> = {
    a4: PageSizes.A4,
    letter: PageSizes.Letter,
    legal: PageSizes.Legal,
    a3: PageSizes.A3,
  };
  const [targetW, targetH] = sizeMap[options.targetSize ?? 'a4'];
  const margin = Math.max(0, options.marginPt ?? 18);

  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());

  for (let i = 0; i < embeddedPages.length; i++) {
    options.onProgress?.(i + 1, embeddedPages.length, `Resizing page ${i + 1} of ${embeddedPages.length}...`);
    const emb = embeddedPages[i]!;
    const isLandscape = emb.width > emb.height;
    const pageW = isLandscape ? targetH : targetW;
    const pageH = isLandscape ? targetW : targetH;

    const availW = Math.max(20, pageW - margin * 2);
    const availH = Math.max(20, pageH - margin * 2);
    const scale = Math.min(availW / Math.max(1, emb.width), availH / Math.max(1, emb.height));
    const drawW = emb.width * scale;
    const drawH = emb.height * scale;

    const newPage = outDoc.addPage([pageW, pageH]);
    newPage.drawPage(emb, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  return toBlob(await outDoc.save(), 'application/pdf');
}

/**
 * Extracts embedded raster image regions from PDF pages as PNGs inside a ZIP archive.
 */
export async function extractImagesFromPdf(
  file: File,
  options: ProgressCallback = {}
): Promise<{ blob: Blob; imageCount: number }> {
  if (typeof document === 'undefined') {
    throw new Error('Image extraction requires a browser canvas environment.');
  }

  const bytes = await file.arrayBuffer();
  const pdfDoc = await loadPdfDocument(bytes);
  const total = pdfDoc.numPages;
  const zip = new JSZip();
  let imageCount = 0;

  try {
    const OPS = pdfjsLib.OPS;
    for (let pageNum = 1; pageNum <= total; pageNum++) {
      options.onProgress?.(pageNum, total, `Scanning page ${pageNum} of ${total} for images...`);
      const page = await pdfDoc.getPage(pageNum);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const ops = await page.getOperatorList();
        const ctmStack: number[][] = [];
        let ctm: number[] = [1, 0, 0, 1, 0, 0];
        const boxes: Array<{ xMin: number; yMin: number; xMax: number; yMax: number }> = [];

        for (let i = 0; i < ops.fnArray.length; i++) {
          const fn = ops.fnArray[i];
          const args = ops.argsArray[i];
          if (fn === OPS.save) {
            ctmStack.push([...ctm]);
          } else if (fn === OPS.restore) {
            ctm = ctmStack.pop() || [1, 0, 0, 1, 0, 0];
          } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
            ctm = pdfjsLib.Util.transform(ctm, args);
          } else if (
            fn === OPS.paintImageXObject ||
            fn === OPS.paintInlineImageXObject ||
            fn === OPS.paintImageMaskXObject
          ) {
            const full = pdfjsLib.Util.transform(viewport.transform, ctm);
            const pts = [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 1],
            ].map(([cx, cy]) => [
              full[0]! * cx! + full[2]! * cy! + full[4]!,
              full[1]! * cx! + full[3]! * cy! + full[5]!,
            ]);
            const xs = pts.map((p) => p[0]!);
            const ys = pts.map((p) => p[1]!);
            const xMin = Math.max(0, Math.min(...xs));
            const yMin = Math.max(0, Math.min(...ys));
            const xMax = Math.min(viewport.width, Math.max(...xs));
            const yMax = Math.min(viewport.height, Math.max(...ys));
            if (xMax - xMin >= 16 && yMax - yMin >= 16) {
              boxes.push({ xMin, yMin, xMax, yMax });
            }
          }
        }

        if (boxes.length === 0) continue;

        const renderScale = 2;
        const pageCanvas = document.createElement('canvas');
        await renderPageToCanvas(pdfDoc, pageNum, pageCanvas, { scale: renderScale });
        try {
          for (let bIdx = 0; bIdx < boxes.length; bIdx++) {
            const box = boxes[bIdx]!;
            const sx = Math.max(0, Math.floor(box.xMin * renderScale));
            const sy = Math.max(0, Math.floor(box.yMin * renderScale));
            const sw = Math.min(pageCanvas.width - sx, Math.ceil((box.xMax - box.xMin) * renderScale));
            const sh = Math.min(pageCanvas.height - sy, Math.ceil((box.yMax - box.yMin) * renderScale));
            if (sw < 16 || sh < 16) continue;

            const cropCanvas = document.createElement('canvas');
            cropCanvas.width = sw;
            cropCanvas.height = sh;
            const ctx = cropCanvas.getContext('2d');
            if (!ctx) continue;
            ctx.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

            const blob = await new Promise<Blob | null>((resolve) =>
              cropCanvas.toBlob((b) => {
                cropCanvas.width = 0;
                cropCanvas.height = 0;
                resolve(b);
              }, 'image/png')
            );
            if (blob) {
              imageCount++;
              zip.file(
                `page_${String(pageNum).padStart(2, '0')}_image_${String(bIdx + 1).padStart(2, '0')}.png`,
                await blob.arrayBuffer()
              );
            }
          }
        } finally {
          pageCanvas.width = 0;
          pageCanvas.height = 0;
        }
      } finally {
        page.cleanup?.();
      }
    }

    if (imageCount === 0) {
      throw new Error('No extractable raster images were found in this PDF.');
    }

    return {
      blob: await zip.generateAsync({ type: 'blob' }),
      imageCount,
    };
  } finally {
    await pdfDoc.destroy?.();
  }
}

/**
 * Unlocks an encrypted or permission-restricted PDF using an optional user password.
 */
export async function unlockPdfFile(
  file: File,
  options: ProgressCallback & { password?: string } = {}
): Promise<Blob> {
  const bytes = await file.arrayBuffer();

  // Try owner-restriction removal directly with pdf-lib when no user open password is required
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    if (!doc.isEncrypted || !options.password) {
      options.onProgress?.(1, 1, 'Removing restrictions and saving unlocked PDF...');
      return toBlob(await doc.save(), 'application/pdf');
    }
  } catch {
    // Fall through to password-based decryption via PDF.js
  }

  // Password-protected open: decrypt via PDF.js and rebuild clean unlocked PDF
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(bytes.slice(0)),
    password: options.password || '',
    cMapUrl: 'https://unpkg.com/pdfjs-dist@4.10.38/cmaps/',
    cMapPacked: true,
  });

  let pdfJsDoc: any;
  try {
    pdfJsDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password')) {
      throw new Error(
        'Incorrect or missing PDF password. Please enter the valid password to unlock.',
        { cause: err }
      );
    }
    throw err;
  }

  try {
    if (typeof document === 'undefined') {
      throw new Error('Password-based PDF unlocking requires a browser canvas environment.');
    }
    const outDoc = await PDFDocument.create();
    const total = pdfJsDoc.numPages;

    for (let i = 1; i <= total; i++) {
      options.onProgress?.(i, total, `Decrypting page ${i} of ${total}...`);
      const page = await pdfJsDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas');
      await renderPageToCanvas(pdfJsDoc, i, canvas, { scale: 2 });
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => {
          canvas.width = 0;
          canvas.height = 0;
          resolve(b);
        }, 'image/png')
      );
      page.cleanup?.();
      if (!pngBlob) continue;
      const img = await outDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
      const newPage = outDoc.addPage([vp.width, vp.height]);
      newPage.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
    }

    return toBlob(await outDoc.save(), 'application/pdf');
  } finally {
    await pdfJsDoc.destroy?.();
  }
}

/**
 * Repairs a damaged or malformed PDF by rebuilding its structure cleanly.
 */
export async function repairPdfFile(
  file: File,
  options: ProgressCallback = {}
): Promise<Blob> {
  const bytes = await file.arrayBuffer();
  options.onProgress?.(1, 2, 'Inspecting and rebuilding PDF object structure...');

  // Strategy 1: Lenient pdf-lib structural rebuild (preserves vector content)
  try {
    const srcDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
      updateMetadata: false,
    });
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    copied.forEach((p) => outDoc.addPage(p));
    options.onProgress?.(2, 2, 'Saving repaired vector PDF...');
    return toBlob(await outDoc.save({ useObjectStreams: false }), 'application/pdf');
  } catch {
    // Strategy 2: Lenient PDF.js recovery fallback
  }

  if (typeof document === 'undefined') {
    throw new Error('Could not repair severely corrupted PDF without browser canvas recovery.');
  }

  const pdfJsDoc = await loadPdfDocument(bytes);
  try {
    const outDoc = await PDFDocument.create();
    const total = pdfJsDoc.numPages;
    for (let i = 1; i <= total; i++) {
      options.onProgress?.(i, total, `Recovering page ${i} of ${total}...`);
      const page = await pdfJsDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas');
      await renderPageToCanvas(pdfJsDoc, i, canvas, { scale: 2 });
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => {
          canvas.width = 0;
          canvas.height = 0;
          resolve(b);
        }, 'image/png')
      );
      page.cleanup?.();
      if (!pngBlob) continue;
      const img = await outDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
      const newPage = outDoc.addPage([vp.width, vp.height]);
      newPage.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
    }
    return toBlob(await outDoc.save(), 'application/pdf');
  } finally {
    await pdfJsDoc.destroy?.();
  }
}
