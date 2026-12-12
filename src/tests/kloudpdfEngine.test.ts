import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { PageViewport } from 'pdfjs-dist';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import ExcelJS from 'exceljs';
import {
  extractTablesWithKloudPdfEngine,
  exportSpreadsheetWithKloudPdfEngine,
  isKloudPdfEngineEnabled,
  setKloudPdfEngineEnabled,
} from '../engine/kloudpdf';
import { KloudPdfEngineError } from '../engine/kloudpdf/core/errors';
import { parseTypedCellValue, isIdentifierColumnHeader } from '../engine/kloudpdf/types/dataTypeRecognizer';
import { classifyPage } from '../engine/kloudpdf/analysis/classifier';
import { syncStaticEngineRollbackFlag } from '../engine/kloudpdf/core/featureFlag';
import { parseExcelWorkbook } from '../services/conversion/excelToPdf';

async function loadExportedXlsx(blob: Blob): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  return wb;
}

describe('KloudPDF Engine v3 — Modular PDF-to-Excel Engine', () => {
  test('DataTypeRecognizer handles currencies, accounting negatives, percentages, leading zeros, 18-digit IDs, ISO dates, and formula injection', () => {
    const usd = parseTypedCellValue('$1,250.50');
    assert.strictEqual(usd.dataType, 'currency');
    assert.strictEqual(usd.typedValue, 1250.5);

    const negNum = parseTypedCellValue('(4,500.75)');
    assert.strictEqual(negNum.dataType, 'number');
    assert.strictEqual(negNum.typedValue, -4500.75);

    const negCurr = parseTypedCellValue('($4,500.75)');
    assert.strictEqual(negCurr.dataType, 'currency');
    assert.strictEqual(negCurr.typedValue, -4500.75);

    const indian = parseTypedCellValue('₹1,25,000.00');
    assert.strictEqual(indian.dataType, 'currency');
    assert.strictEqual(indian.typedValue, 125000);

    const pct = parseTypedCellValue('18.5%');
    assert.strictEqual(pct.dataType, 'percentage');
    assert.strictEqual(Number((pct.typedValue as number).toFixed(4)), 0.185);

    const leadingZero = parseTypedCellValue('00412');
    assert.strictEqual(leadingZero.dataType, 'identifier');
    assert.strictEqual(leadingZero.typedValue, '00412');

    const longAcct = parseTypedCellValue('987654321012345678');
    assert.strictEqual(longAcct.dataType, 'identifier');
    assert.strictEqual(longAcct.typedValue, '987654321012345678');

    const idHeaderFlag = isIdentifierColumnHeader('Account No');
    assert.strictEqual(idHeaderFlag, true);
    const idViaHeader = parseTypedCellValue('123456', true);
    assert.strictEqual(idViaHeader.typedValue, '123456');

    const dt = parseTypedCellValue('2026-03-15');
    assert.strictEqual(dt.dataType, 'date');
    assert.ok(dt.typedValue instanceof Date);

    const formula = parseTypedCellValue('=CMD|"/c calc"!A0');
    assert.strictEqual(formula.dataType, 'formula-escaped');
    assert.strictEqual(formula.typedValue, '\'=CMD|"/c calc"!A0');
  });

  test('Classifier distinguishes digital, scanned (image without text), and mixed pages', () => {
    const mockViewport = { width: 600, height: 800 } as unknown as PageViewport;
    const digital = classifyPage(
      [
        { str: 'Item', x: 50, y: 100, width: 30, height: 10, fontSize: 10 },
        { str: 'Qty', x: 200, y: 100, width: 20, height: 10, fontSize: 10 },
        { str: 'Price', x: 320, y: 100, width: 30, height: 10, fontSize: 10 },
      ],
      { verticalRules: [], horizontalRules: [], filledRects: [], imageBoxes: [] },
      mockViewport,
      'auto'
    );
    assert.strictEqual(digital.classification, 'digital');
    assert.strictEqual(digital.needsOcr, false);

    const scanned = classifyPage(
      [],
      {
        verticalRules: [],
        horizontalRules: [],
        filledRects: [],
        imageBoxes: [{ left: 20, top: 20, right: 580, bottom: 780 }],
      },
      mockViewport,
      'auto'
    );
    assert.strictEqual(scanned.classification, 'scanned');
    assert.strictEqual(scanned.needsOcr, true);

    const mixed = classifyPage(
      [
        { str: 'Header Title', x: 50, y: 40, width: 90, height: 12, fontSize: 12 },
        { str: 'Subtotal $100', x: 50, y: 720, width: 90, height: 11, fontSize: 11 },
      ],
      {
        verticalRules: [],
        horizontalRules: [],
        filledRects: [],
        imageBoxes: [{ left: 40, top: 100, right: 560, bottom: 680 }],
      },
      mockViewport,
      'auto'
    );
    assert.strictEqual(mixed.classification, 'mixed');
    assert.strictEqual(mixed.needsOcr, true);
  });

  test('Reconstructs bordered tables with merged colSpan cells and preserves edited cells in ExcelJS XLSX', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 500]);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const reg = await pdf.embedFont(StandardFonts.Helvetica);

    // Draw bordered grid: top super-header spans cols 1+2 (no vertical divider at x=350 on top row)
    const x0 = 50;
    const x1 = 200;
    const x2 = 350;
    const x3 = 500;
    const yTop = 420;
    const rowH = 26;

    // Horizontal lines (4 lines = 3 rows)
    for (let r = 0; r <= 3; r++) {
      page.drawLine({
        start: { x: x0, y: yTop - r * rowH },
        end: { x: x3, y: yTop - r * rowH },
        thickness: 0.75,
        color: rgb(0.2, 0.2, 0.2),
      });
    }
    // Outer left/right & internal col 1 vertical full height
    for (const x of [x0, x1, x3]) {
      page.drawLine({
        start: { x, y: yTop },
        end: { x, y: yTop - 3 * rowH },
        thickness: 0.75,
        color: rgb(0.2, 0.2, 0.2),
      });
    }
    // Internal col 2 vertical line ONLY on rows 2..3 (row 1 merged across cols 1-2!)
    page.drawLine({
      start: { x: x2, y: yTop - rowH },
      end: { x: x2, y: yTop - 3 * rowH },
      thickness: 0.75,
      color: rgb(0.2, 0.2, 0.2),
    });

    page.drawText('Account', { x: 60, y: yTop - 17, size: 10, font: bold });
    page.drawText('FY 2026 Summary', { x: 260, y: yTop - 17, size: 10, font: bold });

    page.drawText('0004512', { x: 60, y: yTop - rowH - 17, size: 10, font: reg });
    page.drawText('$1,250.00', { x: 210, y: yTop - rowH - 17, size: 10, font: reg });
    page.drawText('($250.00)', { x: 360, y: yTop - rowH - 17, size: 10, font: reg });

    page.drawText('=SUM(A1)', { x: 60, y: yTop - 2 * rowH - 17, size: 10, font: reg });
    page.drawText('500.00', { x: 210, y: yTop - 2 * rowH - 17, size: 10, font: reg });
    page.drawText('12.5%', { x: 360, y: yTop - 2 * rowH - 17, size: 10, font: reg });

    const bytes = await pdf.save();
    const file = new File([bytes], 'merged-bordered.pdf', { type: 'application/pdf' });

    const res = await extractTablesWithKloudPdfEngine(file, { conversionMode: 'no-ocr', useWorker: false });
    assert.strictEqual(res.metrics.engineVersion, 'kloudpdf-v3');
    assert.ok(res.tables.length >= 1);
    const tbl = res.tables[0]!;
    assert.strictEqual(tbl.rows.length, 3);
    assert.strictEqual(tbl.colCount, 3);
    assert.ok(
      tbl.merges.some((m) => m.startRow === 0 && m.startCol === 1 && m.endCol === 2),
      `Expected colSpan merge on row 0 cols 1..2, got ${JSON.stringify(tbl.merges)}`
    );

    // Simulate manual user edit in ColumnReview UI
    tbl.rows[1]![1] = '$2,500.00';

    const exported = await exportSpreadsheetWithKloudPdfEngine(res.tables, 'xlsx', 'merged-bordered');
    const wb = await loadExportedXlsx(exported.blob);
    const ws = wb.worksheets[0]!;
    assert.strictEqual(ws.getRow(2).getCell(1).value, '0004512');
    assert.strictEqual(ws.getRow(2).getCell(2).value, 2500);
    assert.strictEqual(ws.getRow(2).getCell(3).value, -250);
    assert.strictEqual(ws.getRow(3).getCell(1).value, "'=SUM(A1)");
    assert.ok(ws.getRow(1).getCell(3).isMerged, 'Expected B1:C1 merged inside generated XLSX');

    // Verify ExcelToPdf parses our ExcelJS XLSX output cleanly without SheetJS
    const xlsxFile = new File([await exported.blob.arrayBuffer()], 'merged-bordered.xlsx');
    const parsedInfo = await parseExcelWorkbook(xlsxFile);
    assert.strictEqual(parsedInfo.sheetNames.length, 1);
    assert.ok(parsedInfo.workbook.sheets[parsedInfo.sheetNames[0]!]!.rows.length === 3);
  });

  test('Handles 3-page continued tables with repeated header deduplication and rotated 90deg pages', async () => {
    const pdf = await PDFDocument.create();
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const reg = await pdf.embedFont(StandardFonts.Helvetica);

    for (let p = 0; p < 3; p++) {
      const page = pdf.addPage([600, 500]);
      page.drawText('ID', { x: 50, y: 420, size: 10, font: bold });
      page.drawText('Category', { x: 180, y: 420, size: 10, font: bold });
      page.drawText('Amount', { x: 380, y: 420, size: 10, font: bold });

      page.drawText(`00${p * 2 + 1}`, { x: 50, y: 390, size: 10, font: reg });
      page.drawText(`Group ${p + 1}A`, { x: 180, y: 390, size: 10, font: reg });
      page.drawText(`${(p + 1) * 100}.00`, { x: 380, y: 390, size: 10, font: reg });

      page.drawText(`00${p * 2 + 2}`, { x: 50, y: 365, size: 10, font: reg });
      page.drawText(`Group ${p + 1}B`, { x: 180, y: 365, size: 10, font: reg });
      page.drawText(`${(p + 1) * 150}.00`, { x: 380, y: 365, size: 10, font: reg });
    }

    const multiBytes = await pdf.save();
    const multiFile = new File([multiBytes], 'multipage3.pdf', { type: 'application/pdf' });
    const multiRes = await extractTablesWithKloudPdfEngine(multiFile, {
      conversionMode: 'no-ocr',
      useWorker: false,
    });
    assert.strictEqual(multiRes.tables.length, 1, 'Expected 3-page continued table merged into 1 table');
    assert.strictEqual(multiRes.tables[0]!.rows.length, 7, 'Expected 1 header + 6 body rows across 3 pages');

    // Rotated 90 degree page
    const rotPdf = await PDFDocument.create();
    const rotBold = await rotPdf.embedFont(StandardFonts.HelveticaBold);
    const rotReg = await rotPdf.embedFont(StandardFonts.Helvetica);
    const rotPage = rotPdf.addPage([600, 500]);
    rotPage.setRotation(degrees(90));
    rotPage.drawText('Code', { x: 50, y: 420, size: 10, font: rotBold });
    rotPage.drawText('Item', { x: 220, y: 420, size: 10, font: rotBold });
    rotPage.drawText('Price', { x: 400, y: 420, size: 10, font: rotBold });
    rotPage.drawText('A10', { x: 50, y: 390, size: 10, font: rotReg });
    rotPage.drawText('Widget', { x: 220, y: 390, size: 10, font: rotReg });
    rotPage.drawText('42.50', { x: 400, y: 390, size: 10, font: rotReg });

    const rotRes = await extractTablesWithKloudPdfEngine(
      new File([await rotPdf.save()], 'rot90.pdf', { type: 'application/pdf' }),
      { conversionMode: 'no-ocr', useWorker: false }
    );
    assert.strictEqual(rotRes.tables.length, 1);
    assert.strictEqual(rotRes.tables[0]!.rows.length, 2);
    assert.strictEqual(rotRes.tables[0]!.rows[1]![1], 'Widget');
  });

  test('Feature flag rollback switches cleanly to legacy engine and restores v3', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([500, 400]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('ColA', { x: 40, y: 320, size: 10, font });
    page.drawText('ColB', { x: 200, y: 320, size: 10, font });
    page.drawText('Val1', { x: 40, y: 295, size: 10, font });
    page.drawText('100', { x: 200, y: 295, size: 10, font });

    const file = new File([await pdf.save()], 'flag.pdf', { type: 'application/pdf' });

    assert.strictEqual(isKloudPdfEngineEnabled(), true);
    setKloudPdfEngineEnabled(false);
    try {
      const legacyRes = await extractTablesWithKloudPdfEngine(file, {
        conversionMode: 'no-ocr',
        useWorker: false,
      });
      assert.strictEqual(legacyRes.metrics.usedFallback, true);
      assert.strictEqual(legacyRes.metrics.fallbackReason, 'feature-flag-disabled');
      assert.ok(legacyRes.tables.length >= 1);
    } finally {
      setKloudPdfEngineEnabled(true);
    }
    assert.strictEqual(isKloudPdfEngineEnabled(), true);
  });

  test('Handles AbortSignal cancellation, invalid PDF input, and password-protected PDFs with structured errors', async () => {
    const validPdf = await PDFDocument.create();
    const page = validPdf.addPage([500, 400]);
    const font = await validPdf.embedFont(StandardFonts.Helvetica);
    page.drawText('Col1', { x: 40, y: 320, size: 10, font });
    page.drawText('Col2', { x: 200, y: 320, size: 10, font });
    page.drawText('A', { x: 40, y: 295, size: 10, font });
    page.drawText('1', { x: 200, y: 295, size: 10, font });
    const validBytes = await validPdf.save();

    // 1. Pre-aborted signal rejects with CANCELLED and does not fall back
    const abortedController = new AbortController();
    abortedController.abort();
    await assert.rejects(
      () =>
        extractTablesWithKloudPdfEngine(
          new File([validBytes], 'cancel.pdf', { type: 'application/pdf' }),
          { conversionMode: 'no-ocr', useWorker: false, signal: abortedController.signal }
        ),
      (err: unknown) => err instanceof KloudPdfEngineError && err.code === 'CANCELLED'
    );

    // 2. Corrupted PDF bytes reject cleanly with INVALID_INPUT
    const corruptFile = new File([new Uint8Array([1, 2, 3, 4, 5])], 'bad.pdf', {
      type: 'application/pdf',
    });
    await assert.rejects(
      () =>
        extractTablesWithKloudPdfEngine(corruptFile, {
          conversionMode: 'no-ocr',
          useWorker: false,
        }),
      (err: unknown) => err instanceof KloudPdfEngineError && err.code === 'INVALID_INPUT'
    );

    // 3. Password-protected PDF rejects cleanly with PASSWORD_PROTECTED
    const encryptedBytes = await encryptPDF(new Uint8Array(validBytes), 'Secret123!');
    const lockedFile = new File([encryptedBytes], 'locked.pdf', { type: 'application/pdf' });
    await assert.rejects(
      () =>
        extractTablesWithKloudPdfEngine(lockedFile, {
          conversionMode: 'no-ocr',
          useWorker: false,
        }),
      (err: unknown) => err instanceof KloudPdfEngineError && err.code === 'PASSWORD_PROTECTED'
    );
  });

  test('Extracts multiple stacked tables on a single page and exports sanitized RFC 4180 CSV', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 750]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);

    // Top table
    page.drawText('Item', { x: 50, y: 680, size: 10, font });
    page.drawText('Qty', { x: 220, y: 680, size: 10, font });
    page.drawText('Bolt, M6', { x: 50, y: 655, size: 10, font });
    page.drawText('12', { x: 220, y: 655, size: 10, font });

    // Wide vertical gap (> 150pt) separating second independent table
    page.drawText('Month', { x: 50, y: 420, size: 10, font });
    page.drawText('FormulaNote', { x: 220, y: 420, size: 10, font });
    page.drawText('Jan', { x: 50, y: 395, size: 10, font });
    page.drawText('=1+1', { x: 220, y: 395, size: 10, font });

    const file = new File([await pdf.save()], 'multi-vertical.pdf', { type: 'application/pdf' });
    const res = await extractTablesWithKloudPdfEngine(file, {
      conversionMode: 'no-ocr',
      useWorker: false,
    });
    assert.strictEqual(res.tables.length, 2, 'Expected 2 distinct tables separated by large vertical gap');

    const csvExp = await exportSpreadsheetWithKloudPdfEngine(res.tables, 'csv', 'multi-vertical', 'one-sheet');
    const csvText = await csvExp.blob.text();
    assert.ok(csvText.includes('"Bolt, M6"'), 'Expected RFC 4180 quoted CSV field for embedded comma');
    assert.ok(csvText.includes("'=1+1"), 'Expected formula prefix escaped in CSV export');
  });

  test('Parses legacy binary BIFF8 .xls workbooks cleanly without SheetJS and ignores __proto__ sheets', async () => {
    // Build a valid minimal OLE2 Compound File containing a BIFF8 Workbook stream
    const makeRec = (type: number, payload: number[]): number[] => [
      type & 0xff,
      (type >> 8) & 0xff,
      payload.length & 0xff,
      (payload.length >> 8) & 0xff,
      ...payload,
    ];
    const biffGlobalsStart = [
      ...makeRec(0x0809, [0x00, 0x06, 0x05, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    ];
    const sheetHeaderOffsetPlaceholder = biffGlobalsStart.length;
    const sheet1Name = Array.from('Ledger').map((c) => c.charCodeAt(0));
    const boundSheetPlaceholder = makeRec(0x0085, [0, 0, 0, 0, 0, 0, sheet1Name.length, 0, ...sheet1Name]);
    const protoName = Array.from('__proto__').map((c) => c.charCodeAt(0));
    const protoBoundSheet = makeRec(0x0085, [0, 0, 0, 0, 0, 0, protoName.length, 0, ...protoName]);
    const eofRec = makeRec(0x000a, []);

    const labelStr = 'Revenue';
    const labelPayload = [0, 0, 0, 0, 0x0f, 0, labelStr.length, 0, 0, ...Array.from(labelStr).map((c) => c.charCodeAt(0))];
    const numBuf = new ArrayBuffer(8);
    new DataView(numBuf).setFloat64(0, 4250.5, true);
    const numPayload = [0, 0, 1, 0, 0x0f, 0, ...Array.from(new Uint8Array(numBuf))];

    const subStream = [
      ...makeRec(0x0809, [0x00, 0x06, 0x10, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ...makeRec(0x0204, labelPayload),
      ...makeRec(0x0203, numPayload),
      ...eofRec,
    ];

    const subOffset =
      biffGlobalsStart.length + boundSheetPlaceholder.length + protoBoundSheet.length + eofRec.length;
    const boundSheet = makeRec(0x0085, [
      subOffset & 0xff,
      (subOffset >> 8) & 0xff,
      (subOffset >> 16) & 0xff,
      (subOffset >> 24) & 0xff,
      0,
      0,
      sheet1Name.length,
      0,
      ...sheet1Name,
    ]);
    void sheetHeaderOffsetPlaceholder;

    const wbStream = new Uint8Array([
      ...biffGlobalsStart,
      ...boundSheet,
      ...protoBoundSheet,
      ...eofRec,
      ...subStream,
    ]);

    // 5 sectors total (512 bytes each): header + sec0 FAT + sec1 Dir + sec2..sec10 Workbook (>= 4096 bytes)
    const wbSectors = Math.max(8, Math.ceil(wbStream.length / 512));
    const totalSectors = 2 + wbSectors;
    const ole = new Uint8Array(512 + totalSectors * 512);
    const dv = new DataView(ole.buffer);

    [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((b, i) => (ole[i] = b));
    dv.setUint16(24, 0x003e, true);
    dv.setUint16(26, 0x0003, true);
    dv.setUint16(28, 0xfffe, true);
    dv.setUint16(30, 9, true); // 512B sector
    dv.setUint16(32, 6, true);
    dv.setUint32(44, 1, true); // 1 FAT sector
    dv.setUint32(48, 1, true); // Dir start sector 1
    dv.setUint32(56, 4096, true);
    dv.setUint32(60, 0xfffffffe, true);
    dv.setUint32(68, 0xfffffffe, true);
    dv.setUint32(76, 0, true); // DIFAT[0] = sector 0

    // Sector 0 = FAT
    const fatOff = 512;
    dv.setUint32(fatOff + 0 * 4, 0xfffffffd, true); // FATSEC
    dv.setUint32(fatOff + 1 * 4, 0xfffffffe, true); // Dir EOC
    for (let s = 0; s < wbSectors; s++) {
      dv.setUint32(fatOff + (2 + s) * 4, s + 1 < wbSectors ? 2 + s + 1 : 0xfffffffe, true);
    }

    // Sector 1 = Directory: Entry 0 = Root Entry, Entry 1 = Workbook
    const dirOff = 512 + 512;
    const writeDirName = (entryOff: number, name: string) => {
      for (let i = 0; i < name.length; i++) dv.setUint16(entryOff + i * 2, name.charCodeAt(i), true);
      dv.setUint16(entryOff + 64, (name.length + 1) * 2, true);
    };
    writeDirName(dirOff, 'Root Entry');
    ole[dirOff + 66] = 5;
    dv.setUint32(dirOff + 116, 0xfffffffe, true);

    const wbDir = dirOff + 128;
    writeDirName(wbDir, 'Workbook');
    ole[wbDir + 66] = 2;
    dv.setUint32(wbDir + 116, 2, true); // starts at sector 2
    dv.setUint32(wbDir + 120, wbStream.length, true);

    ole.set(wbStream, 512 + 2 * 512);

    const parsed = await parseExcelWorkbook(new File([ole], 'legacy.xls'));
    assert.deepEqual(parsed.sheetNames, ['Ledger']);
    assert.deepEqual(parsed.workbook.sheets.Ledger!.rows, [['Revenue', '4250.5']]);
  });

  test('Recovers via legacy fallback after Worker crash with transferred ArrayBuffer and honours static rollback', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([500, 400]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('Code', { x: 40, y: 320, size: 10, font });
    page.drawText('Amount', { x: 200, y: 320, size: 10, font });
    page.drawText('A1', { x: 40, y: 295, size: 10, font });
    page.drawText('99.50', { x: 200, y: 295, size: 10, font });
    const file = new File([await pdf.save()], 'worker-recovery.pdf', { type: 'application/pdf' });

    const originalWorker = globalThis.Worker;
    class FailingMockWorker {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((err: ErrorEvent) => void) | null = null;
      postMessage(msg: { id: string; buffer: ArrayBuffer }, transfer?: Transferable[]) {
        assert.ok(transfer && transfer.length === 1 && msg.buffer.byteLength > 0);
        setTimeout(() => {
          this.onmessage?.({
            data: { type: 'error', id: msg.id, code: 'WORKER_FAILED', message: 'Simulated worker crash' },
          } as MessageEvent);
        }, 5);
      }
      terminate() {}
    }

    (globalThis as { Worker: unknown }).Worker = FailingMockWorker;
    try {
      // Worker fails after buffer transfer; File re-read recovers cleanly via legacy fallback
      const recovered = await extractTablesWithKloudPdfEngine(file, {
        conversionMode: 'no-ocr',
        useWorker: true,
      });
      assert.strictEqual(recovered.metrics.usedFallback, true);
      assert.strictEqual(recovered.tables[0]?.rows[1]?.[0], 'A1');

      // Aborted Worker job rejects cleanly with CANCELLED instead of triggering legacy fallback
      const abortCtrl = new AbortController();
      const cancelPromise = extractTablesWithKloudPdfEngine(file, {
        conversionMode: 'no-ocr',
        useWorker: true,
        signal: abortCtrl.signal,
      });
      setTimeout(() => abortCtrl.abort(), 1);
      await assert.rejects(
        () => cancelPromise,
        (err: unknown) => err instanceof KloudPdfEngineError && err.code === 'CANCELLED'
      );
    } finally {
      (globalThis as { Worker: unknown }).Worker = originalWorker;
    }

    // Verify static rollback flag helper returns boolean safely
    assert.strictEqual(await syncStaticEngineRollbackFlag(), true);
  });
});
