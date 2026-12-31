import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import JSZip from 'jszip';
import { loadPdfDocument } from './render';
import { toBlob } from '../../utils/file';
import type { ProgressCallback } from './advancedSplitAndMix';

/**
 * Applies sequential Bates numbering stamps across one or more PDFs.
 */
export async function applyBatesNumbering(
  files: File[],
  options: ProgressCallback & {
    prefix?: string;
    startNumber?: number;
    digits?: number;
    position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
  } = {}
): Promise<{ blob: Blob; isZip: boolean; endNumber: number }> {
  if (files.length === 0) throw new Error('Please upload at least one PDF file.');
  const prefix = options.prefix ?? 'DOC-';
  let counter = Math.max(1, Math.floor(options.startNumber ?? 1));
  const digits = Math.max(2, Math.min(10, Math.floor(options.digits ?? 6)));
  const pos = options.position ?? 'bottom-right';

  const processedOutputs: Array<{ name: string; bytes: Uint8Array }> = [];

  for (let fIdx = 0; fIdx < files.length; fIdx++) {
    const file = files[fIdx]!;
    options.onProgress?.(fIdx + 1, files.length, `Stamping Bates numbers on ${file.name}...`);
    const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.HelveticaBold);

    for (const page of doc.getPages()) {
      const box = page.getCropBox() || page.getMediaBox();
      const label = `${prefix}${String(counter++).padStart(digits, '0')}`;
      const fontSize = 10;
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const margin = 28;

      const x = pos.endsWith('right') ? box.x + box.width - textWidth - margin : box.x + margin;
      const y = pos.startsWith('top') ? box.y + box.height - margin : box.y + margin;

      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.15, 0.18, 0.25),
      });
    }

    processedOutputs.push({
      name: file.name.replace(/\.pdf$/i, '') + '_bates.pdf',
      bytes: await doc.save(),
    });
  }

  if (processedOutputs.length === 1) {
    return {
      blob: toBlob(processedOutputs[0]!.bytes, 'application/pdf'),
      isZip: false,
      endNumber: counter - 1,
    };
  }

  const zip = new JSZip();
  for (const out of processedOutputs) {
    zip.file(out.name, out.bytes);
  }
  return {
    blob: await zip.generateAsync({ type: 'blob' }),
    isZip: true,
    endNumber: counter - 1,
  };
}

export interface BookmarkDefinition {
  pageNumber: number;
  title: string;
}

/**
 * Adds top-level PDF outline bookmarks to a PDF document.
 */
export async function createPdfBookmarks(
  file: File,
  bookmarks: BookmarkDefinition[],
  options: ProgressCallback = {}
): Promise<Blob> {
  const valid = bookmarks.filter((b) => b.pageNumber >= 1 && b.title.trim().length > 0);
  if (valid.length === 0) {
    throw new Error('Please add at least one valid bookmark (e.g. "1: Introduction").');
  }

  options.onProgress?.(1, 2, 'Building PDF bookmark outline tree...');
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const pages = doc.getPages();
  const clamped = valid.map((b) => ({
    title: b.title.trim(),
    pageIdx: Math.min(pages.length - 1, Math.max(0, b.pageNumber - 1)),
  }));

  const context = doc.context;
  const outlineRef = context.nextRef();
  const itemRefs = clamped.map(() => context.nextRef());

  for (let i = 0; i < clamped.length; i++) {
    const bm = clamped[i]!;
    const pageRef = pages[bm.pageIdx]!.ref;
    const destArray = PDFArray.withContext(context);
    destArray.push(pageRef);
    destArray.push(PDFName.of('Fit'));

    const itemDict = PDFDict.withContext(context);
    itemDict.set(PDFName.of('Title'), PDFHexString.fromText(bm.title));
    itemDict.set(PDFName.of('Parent'), outlineRef);
    itemDict.set(PDFName.of('Dest'), destArray);
    if (i > 0) itemDict.set(PDFName.of('Prev'), itemRefs[i - 1]!);
    if (i < clamped.length - 1) itemDict.set(PDFName.of('Next'), itemRefs[i + 1]!);

    context.assign(itemRefs[i]!, itemDict);
  }

  const outlineDict = PDFDict.withContext(context);
  outlineDict.set(PDFName.of('Type'), PDFName.of('Outlines'));
  outlineDict.set(PDFName.of('First'), itemRefs[0]!);
  outlineDict.set(PDFName.of('Last'), itemRefs[itemRefs.length - 1]!);
  outlineDict.set(PDFName.of('Count'), PDFNumber.of(clamped.length));
  context.assign(outlineRef, outlineDict);

  doc.catalog.set(PDFName.of('Outlines'), outlineRef);
  options.onProgress?.(2, 2, 'Saving bookmarked PDF...');
  return toBlob(await doc.save(), 'application/pdf');
}

/**
 * Applies custom header and footer labels across all pages of a PDF.
 */
export async function applyHeaderFooter(
  file: File,
  options: ProgressCallback & {
    headerText?: string;
    footerText?: string;
    align?: 'left' | 'center' | 'right';
    fontSize?: number;
  } = {}
): Promise<Blob> {
  const headerRaw = (options.headerText ?? '').trim();
  const footerRaw = (options.footerText ?? '').trim();
  if (!headerRaw && !footerRaw) {
    throw new Error('Please enter header text, footer text, or both.');
  }

  const align = options.align ?? 'center';
  const fontSize = Math.max(8, Math.min(20, options.fontSize ?? 10));
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;

  for (let i = 0; i < total; i++) {
    options.onProgress?.(i + 1, total, `Stamping page ${i + 1} of ${total}...`);
    const page = pages[i]!;
    const box = page.getCropBox() || page.getMediaBox();
    const margin = 28;

    const resolveTokens = (txt: string) =>
      txt.replace(/\{page\}/gi, String(i + 1)).replace(/\{total\}/gi, String(total));

    const drawLabel = (text: string, y: number) => {
      const w = font.widthOfTextAtSize(text, fontSize);
      let x = box.x + (box.width - w) / 2;
      if (align === 'left') x = box.x + margin;
      else if (align === 'right') x = box.x + box.width - w - margin;
      page.drawText(text, { x, y, size: fontSize, font, color: rgb(0.25, 0.28, 0.35) });
    };

    if (headerRaw) drawLabel(resolveTokens(headerRaw), box.y + box.height - margin);
    if (footerRaw) drawLabel(resolveTokens(footerRaw), box.y + margin);
  }

  return toBlob(await doc.save(), 'application/pdf');
}

/**
 * Suggests a clean filename by reading the first meaningful line or prefix match from page 1.
 */
export async function suggestPdfFilenameFromContent(
  file: File,
  prefixMarker?: string
): Promise<string> {
  const bytes = await file.arrayBuffer();
  const pdfJsDoc = await loadPdfDocument(bytes);
  try {
    const page = await pdfJsDoc.getPage(1);
    const tc = await page.getTextContent();
    const rawLines = (tc.items as Array<{ str?: string; hasEOL?: boolean }>)
      .map((it) => it.str || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    page.cleanup?.();

    let candidate = '';
    if (prefixMarker && prefixMarker.trim()) {
      const idx = rawLines.toLowerCase().indexOf(prefixMarker.trim().toLowerCase());
      if (idx !== -1) {
        candidate = rawLines.slice(idx + prefixMarker.trim().length, idx + prefixMarker.trim().length + 48).trim();
      }
    }
    if (!candidate) {
      candidate = rawLines.slice(0, 48).trim();
    }
    const sanitized = candidate
      .replace(/[^a-zA-Z0-9._ -]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^_+|_+$/g, '');
    return sanitized || file.name.replace(/\.pdf$/i, '');
  } finally {
    await pdfJsDoc.destroy?.();
  }
}

/**
 * Returns the original PDF bytes with the user-chosen filename.
 */
export async function renamePdfFile(
  file: File,
  newFilename: string
): Promise<{ blob: Blob; filename: string }> {
  const clean =
    newFilename
      .trim()
      .replace(/\.pdf$/i, '')
      .replace(/[^a-zA-Z0-9._ -]+/g, '_') || 'renamed_document';
  const bytes = await file.arrayBuffer();
  return {
    blob: toBlob(new Uint8Array(bytes), 'application/pdf'),
    filename: `${clean}.pdf`,
  };
}

/**
 * Batch removes all annotations (highlights, strikeouts, comments, popups, ink) from every page.
 */
export async function removePdfAnnotations(
  file: File,
  options: ProgressCallback = {}
): Promise<{ blob: Blob; removedCount: number }> {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const pages = doc.getPages();
  let removedCount = 0;

  for (let i = 0; i < pages.length; i++) {
    options.onProgress?.(i + 1, pages.length, `Cleaning annotations on page ${i + 1} of ${pages.length}...`);
    const page = pages[i]!;
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (annots) {
      removedCount += annots.size();
      page.node.delete(PDFName.of('Annots'));
    }
  }

  return {
    blob: toBlob(await doc.save(), 'application/pdf'),
    removedCount,
  };
}
