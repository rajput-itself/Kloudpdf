import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import { loadPdfDocument } from './render';
import { toBlob } from '../../utils/file';

export interface ProgressCallback {
  onProgress?: (current: number, total: number, status?: string) => void;
}

/**
 * Interleaves pages from 2 or more PDFs alternatingly (Doc1 p1, Doc2 p1, Doc1 p2, ...).
 */
export async function alternateAndMixPdfs(
  files: File[],
  options: ProgressCallback & { reverseSecond?: boolean } = {}
): Promise<Blob> {
  if (files.length < 2) {
    throw new Error('Please upload at least 2 PDF files to alternate and mix.');
  }

  const loadedDocs: PDFDocument[] = [];
  for (let i = 0; i < files.length; i++) {
    options.onProgress?.(i + 1, files.length, `Loading ${files[i]!.name}...`);
    const bytes = await files[i]!.arrayBuffer();
    loadedDocs.push(await PDFDocument.load(bytes, { ignoreEncryption: true }));
  }

  const outDoc = await PDFDocument.create();
  const pageQueues = loadedDocs.map((doc, idx) => {
    const indices = doc.getPageIndices();
    if (options.reverseSecond && idx % 2 === 1) {
      return [...indices].reverse();
    }
    return indices;
  });

  const maxPages = Math.max(...pageQueues.map((q) => q.length));
  for (let p = 0; p < maxPages; p++) {
    options.onProgress?.(p + 1, maxPages, `Interleaving round ${p + 1} of ${maxPages}...`);
    for (let d = 0; d < loadedDocs.length; d++) {
      const pageIdx = pageQueues[d]![p];
      if (pageIdx !== undefined) {
        const [copied] = await outDoc.copyPages(loadedDocs[d]!, [pageIdx]);
        outDoc.addPage(copied);
      }
    }
  }

  const outBytes = await outDoc.save();
  return toBlob(outBytes, 'application/pdf');
}

/**
 * Splits a PDF into chapter PDFs based on top-level PDF outline bookmarks.
 */
export async function splitPdfByBookmarks(
  file: File,
  options: ProgressCallback = {}
): Promise<{ blob: Blob; chapterCount: number }> {
  const bytes = await file.arrayBuffer();
  const pdfJsDoc = await loadPdfDocument(bytes);
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();

  try {
    const outline = await pdfJsDoc.getOutline();
    if (!outline || outline.length === 0) {
      throw new Error('This PDF does not contain any bookmarks/table of contents.');
    }

    const markers: Array<{ title: string; startPage: number }> = [];
    for (const item of outline) {
      let pageIndex = -1;
      try {
        if (typeof item.dest === 'string') {
          const dest = await pdfJsDoc.getDestination(item.dest);
          if (Array.isArray(dest) && dest[0]) {
            pageIndex = await pdfJsDoc.getPageIndex(dest[0]);
          }
        } else if (Array.isArray(item.dest) && item.dest[0]) {
          pageIndex = await pdfJsDoc.getPageIndex(item.dest[0]);
        }
      } catch {
        pageIndex = -1;
      }

      if (pageIndex >= 0 && pageIndex < totalPages) {
        markers.push({
          title: (item.title || `Chapter_${markers.length + 1}`).trim(),
          startPage: pageIndex,
        });
      }
    }

    if (markers.length === 0) {
      throw new Error('Could not resolve page destinations from the PDF bookmarks.');
    }

    markers.sort((a, b) => a.startPage - b.startPage);
    // Deduplicate identical start pages
    const uniqueMarkers: typeof markers = [];
    for (const m of markers) {
      if (
        uniqueMarkers.length === 0 ||
        uniqueMarkers[uniqueMarkers.length - 1]!.startPage !== m.startPage
      ) {
        uniqueMarkers.push(m);
      }
    }

    const zip = new JSZip();
    for (let i = 0; i < uniqueMarkers.length; i++) {
      const current = uniqueMarkers[i]!;
      const nextStart =
        i + 1 < uniqueMarkers.length ? uniqueMarkers[i + 1]!.startPage : totalPages;
      const pageIndices: number[] = [];
      for (let p = current.startPage; p < nextStart; p++) {
        pageIndices.push(p);
      }
      if (pageIndices.length === 0) continue;

      options.onProgress?.(i + 1, uniqueMarkers.length, `Extracting "${current.title}"...`);
      const partDoc = await PDFDocument.create();
      const copied = await partDoc.copyPages(srcDoc, pageIndices);
      copied.forEach((p) => partDoc.addPage(p));
      const safeTitle =
        current.title.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) ||
        `chapter_${i + 1}`;
      zip.file(`${String(i + 1).padStart(2, '0')}_${safeTitle}.pdf`, await partDoc.save());
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    return { blob: zipBlob, chapterCount: uniqueMarkers.length };
  } finally {
    await pdfJsDoc.destroy?.();
  }
}

/**
 * Splits each page in half (left/right vertical split or top/bottom horizontal split).
 */
export async function splitPdfInHalf(
  file: File,
  options: ProgressCallback & { direction?: 'vertical' | 'horizontal' } = {}
): Promise<Blob> {
  const direction = options.direction ?? 'vertical';
  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const total = srcDoc.getPageCount();

  for (let i = 0; i < total; i++) {
    options.onProgress?.(i + 1, total, `Splitting page ${i + 1} of ${total} in half...`);
    const [firstHalf] = await outDoc.copyPages(srcDoc, [i]);
    const [secondHalf] = await outDoc.copyPages(srcDoc, [i]);
    if (!firstHalf || !secondHalf) continue;
    const box = firstHalf.getCropBox() || firstHalf.getMediaBox();

    if (direction === 'vertical') {
      const halfW = box.width / 2;
      firstHalf.setCropBox(box.x, box.y, halfW, box.height);
      firstHalf.setMediaBox(box.x, box.y, halfW, box.height);

      secondHalf.setCropBox(box.x + halfW, box.y, halfW, box.height);
      secondHalf.setMediaBox(box.x + halfW, box.y, halfW, box.height);
    } else {
      const halfH = box.height / 2;
      // Top half first in reading order, then bottom half
      firstHalf.setCropBox(box.x, box.y + halfH, box.width, halfH);
      firstHalf.setMediaBox(box.x, box.y + halfH, box.width, halfH);

      secondHalf.setCropBox(box.x, box.y, box.width, halfH);
      secondHalf.setMediaBox(box.x, box.y, box.width, halfH);
    }

    outDoc.addPage(firstHalf);
    outDoc.addPage(secondHalf);
  }

  return toBlob(await outDoc.save(), 'application/pdf');
}

/**
 * Splits a PDF into multiple parts targeting a maximum file size in MB.
 */
export async function splitPdfBySize(
  file: File,
  options: ProgressCallback & { maxSizeMb?: number } = {}
): Promise<{ blob: Blob; partCount: number }> {
  const maxBytes = Math.max(0.1, options.maxSizeMb ?? 2) * 1024 * 1024;
  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const zip = new JSZip();

  let currentPages: number[] = [];
  let partIdx = 1;
  let lastValidBytes: Uint8Array | null = null;

  for (let i = 0; i < total; i++) {
    options.onProgress?.(i + 1, total, `Packing page ${i + 1} of ${total}...`);
    const candidatePages = [...currentPages, i];
    const testDoc = await PDFDocument.create();
    const copied = await testDoc.copyPages(srcDoc, candidatePages);
    copied.forEach((p) => testDoc.addPage(p));
    const testBytes = await testDoc.save();

    if (testBytes.byteLength > maxBytes && currentPages.length > 0 && lastValidBytes) {
      zip.file(`part_${String(partIdx++).padStart(2, '0')}.pdf`, lastValidBytes);
      currentPages = [i];
      const singleDoc = await PDFDocument.create();
      const [singleCopied] = await singleDoc.copyPages(srcDoc, [i]);
      singleDoc.addPage(singleCopied);
      lastValidBytes = await singleDoc.save();
    } else {
      currentPages = candidatePages;
      lastValidBytes = testBytes;
    }
  }

  if (lastValidBytes && currentPages.length > 0) {
    zip.file(`part_${String(partIdx++).padStart(2, '0')}.pdf`, lastValidBytes);
  }

  return {
    blob: await zip.generateAsync({ type: 'blob' }),
    partCount: partIdx - 1,
  };
}

/**
 * Splits a PDF into multiple documents when a specific text marker appears or changes across pages.
 */
export async function splitPdfByText(
  file: File,
  options: ProgressCallback & { query: string; mode?: 'contains' | 'changes' }
): Promise<{ blob: Blob; partCount: number }> {
  const query = options.query.trim();
  const mode = options.mode ?? 'contains';
  if (!query) {
    throw new Error('Please enter a text marker or prefix to split by.');
  }

  const bytes = await file.arrayBuffer();
  const pdfJsDoc = await loadPdfDocument(bytes);
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();

  try {
    const groups: number[][] = [];
    let currentGroup: number[] = [];
    let lastMatchedValue: string | null = null;
    const lowerQuery = query.toLowerCase();

    for (let i = 0; i < total; i++) {
      options.onProgress?.(i + 1, total, `Scanning text on page ${i + 1} of ${total}...`);
      const page = await pdfJsDoc.getPage(i + 1);
      const tc = await page.getTextContent();
      const pageText = (tc.items as Array<{ str?: string }>)
        .map((it) => it.str || '')
        .join(' ')
        .replace(/\s+/g, ' ');
      page.cleanup?.();

      const idx = pageText.toLowerCase().indexOf(lowerQuery);
      let shouldStartNew = false;

      if (mode === 'contains') {
        shouldStartNew = idx !== -1 && currentGroup.length > 0;
      } else {
        // 'changes': extract value right after query (up to 40 chars / next punctuation)
        const currentValue: string | null =
          idx !== -1
            ? pageText
                .slice(idx + query.length, idx + query.length + 40)
                .trim()
                .split(/[\s,;:|]+/)[0] || ''
            : lastMatchedValue;
        if (
          currentValue &&
          lastMatchedValue !== null &&
          currentValue !== lastMatchedValue &&
          currentGroup.length > 0
        ) {
          shouldStartNew = true;
        }
        if (currentValue) lastMatchedValue = currentValue;
      }

      if (shouldStartNew) {
        groups.push(currentGroup);
        currentGroup = [i];
      } else {
        currentGroup.push(i);
      }
    }

    if (currentGroup.length > 0) {
      groups.push(currentGroup);
    }

    const zip = new JSZip();
    for (let g = 0; g < groups.length; g++) {
      const partDoc = await PDFDocument.create();
      const copied = await partDoc.copyPages(srcDoc, groups[g]!);
      copied.forEach((p) => partDoc.addPage(p));
      zip.file(`section_${String(g + 1).padStart(2, '0')}.pdf`, await partDoc.save());
    }

    return {
      blob: await zip.generateAsync({ type: 'blob' }),
      partCount: groups.length,
    };
  } finally {
    await pdfJsDoc.destroy?.();
  }
}
