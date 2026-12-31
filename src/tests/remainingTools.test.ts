import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import JSZip from 'jszip';
import {
  alternateAndMixPdfs,
  splitPdfInHalf,
  splitPdfBySize,
  splitPdfByText,
} from '../services/pdf/advancedSplitAndMix';
import {
  createNupPdf,
  resizePdfPages,
  repairPdfFile,
  unlockPdfFile,
} from '../services/pdf/advancedOrganizeAndResize';
import {
  applyBatesNumbering,
  createPdfBookmarks,
  applyHeaderFooter,
  suggestPdfFilenameFromContent,
  removePdfAnnotations,
} from '../services/pdf/advancedEditAndStamp';

if (typeof window === 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      'file://' + process.cwd() + '/'
    ).href;
  } catch {
    // ignore
  }
}

async function makeSamplePdf(pageTexts: string[], size: [number, number] = [600, 800]): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pageTexts) {
    const p = doc.addPage(size);
    p.drawText(text, { x: 50, y: size[1] - 60, size: 12, font });
  }
  const bytes = await doc.save();
  return new File([bytes], 'sample.pdf', { type: 'application/pdf' });
}

describe('Remaining Tools Suite (15 Features)', () => {
  test('alternateAndMixPdfs interleaves pages from 2 PDFs', async () => {
    const f1 = await makeSamplePdf(['Doc1-P1', 'Doc1-P2']);
    const f2 = await makeSamplePdf(['Doc2-P1', 'Doc2-P2']);
    const mixed = await alternateAndMixPdfs([f1, f2], { reverseSecond: true });
    const loaded = await PDFDocument.load(await mixed.arrayBuffer());
    assert.strictEqual(loaded.getPageCount(), 4);
  });

  test('splitPdfInHalf doubles page count with halved CropBox width', async () => {
    const f = await makeSamplePdf(['Spread Page'], [800, 600]);
    const out = await splitPdfInHalf(f, { direction: 'vertical' });
    const loaded = await PDFDocument.load(await out.arrayBuffer());
    assert.strictEqual(loaded.getPageCount(), 2);
    assert.strictEqual(loaded.getPage(0).getCropBox().width, 400);
  });

  test('splitPdfBySize and splitPdfByText produce valid ZIP archives', async () => {
    const f = await makeSamplePdf(['Invoice #101 Page 1', 'Details', 'Invoice #102 Page 1']);
    const byText = await splitPdfByText(f, { query: 'Invoice #', mode: 'contains' });
    assert.strictEqual(byText.partCount, 2);
    const zipText = await JSZip.loadAsync(await byText.blob.arrayBuffer());
    assert.strictEqual(Object.keys(zipText.files).length, 2);

    const bySize = await splitPdfBySize(f, { maxSizeMb: 1 });
    assert.ok(bySize.partCount >= 1);
  });

  test('createNupPdf and resizePdfPages produce valid imposed/resized PDFs', async () => {
    const f = await makeSamplePdf(['P1', 'P2', 'P3', 'P4']);
    const nup = await createNupPdf(f, { pagesPerSheet: 4, paperSize: 'a4' });
    const nupDoc = await PDFDocument.load(await nup.arrayBuffer());
    assert.strictEqual(nupDoc.getPageCount(), 1);

    const resized = await resizePdfPages(f, { targetSize: 'letter', marginPt: 24 });
    const resDoc = await PDFDocument.load(await resized.arrayBuffer());
    assert.strictEqual(resDoc.getPageCount(), 4);
    assert.strictEqual(Math.round(resDoc.getPage(0).getWidth()), 612);
  });

  test('applyBatesNumbering, createPdfBookmarks, applyHeaderFooter, and suggestPdfFilenameFromContent work', async () => {
    const f = await makeSamplePdf(['Contract Agreement 2026', 'Page 2']);
    const bates = await applyBatesNumbering([f], { prefix: 'KLD-', startNumber: 10, digits: 4 });
    assert.strictEqual(bates.endNumber, 11);
    assert.strictEqual(bates.isZip, false);

    const bookmarked = await createPdfBookmarks(f, [
      { pageNumber: 1, title: 'Cover' },
      { pageNumber: 2, title: 'Terms' },
    ]);
    const bmDoc = await PDFDocument.load(await bookmarked.arrayBuffer());
    assert.ok(bmDoc.catalog.lookup(PDFName.of('Outlines')));

    const hf = await applyHeaderFooter(f, { headerText: 'Confidential', footerText: 'Page {page} of {total}' });
    const hfDoc = await PDFDocument.load(await hf.arrayBuffer());
    assert.strictEqual(hfDoc.getPageCount(), 2);

    const suggested = await suggestPdfFilenameFromContent(f);
    assert.ok(suggested.includes('Contract_Agreement_2026'));
  });

  test('removePdfAnnotations, repairPdfFile, and unlockPdfFile produce clean PDFs', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 700]);
    const annotRef = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Highlight' }));
    page.node.set(PDFName.of('Annots'), doc.context.obj([annotRef]));
    const f = new File([await doc.save()], 'annot.pdf', { type: 'application/pdf' });

    const cleaned = await removePdfAnnotations(f);
    assert.strictEqual(cleaned.removedCount, 1);
    const cleanedDoc = await PDFDocument.load(await cleaned.blob.arrayBuffer());
    assert.strictEqual(
      cleanedDoc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray),
      undefined
    );

    const repaired = await repairPdfFile(f);
    assert.strictEqual((await PDFDocument.load(await repaired.arrayBuffer())).getPageCount(), 1);

    const unlocked = await unlockPdfFile(f);
    assert.strictEqual((await PDFDocument.load(await unlocked.arrayBuffer())).getPageCount(), 1);
  });
});
