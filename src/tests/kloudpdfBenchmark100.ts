import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import ExcelJS from 'exceljs';
import {
  extractTablesWithKloudPdfEngine,
  exportSpreadsheetWithKloudPdfEngine,
} from '../engine/kloudpdf';
import { extractTablesFromPdf, exportTablesToSpreadsheet } from '../services/conversion/pdfToExcel';

interface BenchmarkCase {
  id: string;
  category: string;
  expectedRows: string[][];
  buildPdf: () => Promise<Uint8Array>;
}

function drawGridLines(
  page: ReturnType<PDFDocument['addPage']>,
  x: number,
  yTop: number,
  colWidths: number[],
  rowHeights: number[],
  options: { skipColDividerOnRow?: { row: number; col: number } } = {}
) {
  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const totalH = rowHeights.reduce((a, b) => a + b, 0);

  let curY = yTop;
  for (let r = 0; r <= rowHeights.length; r++) {
    page.drawLine({
      start: { x, y: curY },
      end: { x: x + totalW, y: curY },
      thickness: 0.75,
      color: rgb(0.2, 0.2, 0.2),
    });
    if (r < rowHeights.length) curY -= rowHeights[r]!;
  }

  let curX = x;
  for (let c = 0; c <= colWidths.length; c++) {
    const skip = options.skipColDividerOnRow;
    if (skip && skip.col === c && skip.row === 0) {
      const topRowH = rowHeights[0] ?? 24;
      page.drawLine({
        start: { x: curX, y: yTop - topRowH },
        end: { x: curX, y: yTop - totalH },
        thickness: 0.75,
        color: rgb(0.2, 0.2, 0.2),
      });
    } else {
      page.drawLine({
        start: { x: curX, y: yTop },
        end: { x: curX, y: yTop - totalH },
        thickness: 0.75,
        color: rgb(0.2, 0.2, 0.2),
      });
    }
    if (c < colWidths.length) curX += colWidths[c]!;
  }
}

async function generateCorpus(): Promise<BenchmarkCase[]> {
  const cases: BenchmarkCase[] = [];

  // 1..20: Bordered & Borderless Invoices / GST Statements across 5 page sizes / fonts
  for (let i = 0; i < 20; i++) {
    const bordered = i % 2 === 0;
    const hsn = `0${900 + i}`;
    const qty = String(2 + (i % 7));
    const taxable = `${(1000 * (i + 1)).toLocaleString('en-US')}.00`;
    const gst = `${(180 * (i + 1)).toLocaleString('en-US')}.00`;
    const total = `${(1180 * (i + 1)).toLocaleString('en-US')}.00`;
    const expectedRows = [
      ['HSN', 'Description', 'Qty', 'Taxable', 'GST', 'Total'],
      [hsn, `Industrial Valve #${i + 1}`, qty, taxable, gst, total],
      [`0${840 + i}`, `Sensor Unit ${i + 1}`, '1', '500.00', '90.00', '590.00'],
    ];

    cases.push({
      id: `inv_${String(i + 1).padStart(2, '0')}_${bordered ? 'bordered' : 'borderless'}`,
      category: 'invoice-gst',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const w = 595 + (i % 3) * 40;
        const h = 760 + (i % 2) * 80;
        const page = pdf.addPage([w, h]);
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const reg = await pdf.embedFont(StandardFonts.Helvetica);
        const widths = [70, 175, 55, 85, 75, 85];
        const xs = [28];
        for (const cw of widths) xs.push(xs.at(-1)! + cw);
        const rowH = 24;
        const yTop = h - 70;
        if (bordered) {
          drawGridLines(page, xs[0]!, yTop, widths, [rowH, rowH, rowH]);
        }
        expectedRows.forEach((r, rIdx) => {
          r.forEach((val, cIdx) => {
            const font = rIdx === 0 ? bold : reg;
            const alignRight = cIdx >= 2 && rIdx > 0;
            const tw = font.widthOfTextAtSize(val, 9.5);
            const tx = alignRight ? xs[cIdx + 1]! - 6 - tw : xs[cIdx]! + 6;
            page.drawText(val, { x: tx, y: yTop - rIdx * rowH - 16, size: 9.5, font });
          });
        });
        return pdf.save();
      },
    });
  }

  // 21..35: Bank Statements (leading zeros, empty debit/credit cells, 18-digit ref IDs, accounting negatives)
  for (let i = 0; i < 15; i++) {
    const longId = `9100000000000123${String(40 + i)}`;
    const refZero = `000${120 + i}`;
    const expectedRows = [
      ['Date', 'Ref No', 'Narration', 'Debit', 'Credit', 'Balance'],
      [`2026-03-${String((i % 20) + 10)}`, refZero, 'ATM Cash Withdrawal', '(450.00)', '', '19,550.00'],
      [`2026-03-${String((i % 20) + 11)}`, longId, 'NEFT Settlement', '', '5,000.00', '24,550.00'],
    ];
    cases.push({
      id: `bank_${String(i + 1).padStart(2, '0')}`,
      category: 'bank-statement',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([680, 620]);
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const reg = await pdf.embedFont(StandardFonts.Helvetica);
        const cols = [40, 125, 270, 415, 495, 575];
        expectedRows.forEach((r, rIdx) => {
          r.forEach((val, cIdx) => {
            if (!val) return;
            page.drawText(val, {
              x: cols[cIdx]!,
              y: 540 - rIdx * 24,
              size: 9.5,
              font: rIdx === 0 ? bold : reg,
            });
          });
        });
        return pdf.save();
      },
    });
  }

  // 36..50: Multi-page Continued Tables (2-page & 3-page with repeated headers and headerless continuations)
  for (let i = 0; i < 15; i++) {
    const pages = i % 2 === 0 ? 3 : 2;
    const withRepeatHeader = i % 3 !== 0;
    const bodyRows: string[][] = [];
    for (let p = 0; p < pages; p++) {
      bodyRows.push([`TX-${p * 2 + 1}`, `Region ${p + 1}A`, `$${(p + 1) * 120}.00`]);
      bodyRows.push([`TX-${p * 2 + 2}`, `Region ${p + 1}B`, `$${(p + 1) * 240}.00`]);
    }
    const header = ['Code', 'Division', 'Revenue'];
    const expectedRows = [header, ...bodyRows];

    cases.push({
      id: `multipage_${String(i + 1).padStart(2, '0')}_${pages}p_${withRepeatHeader ? 'rep' : 'norep'}`,
      category: 'multipage',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const reg = await pdf.embedFont(StandardFonts.Helvetica);
        const xs = [50, 180, 380];
        for (let p = 0; p < pages; p++) {
          const page = pdf.addPage([595, 650]);
          let y = 570;
          if (p === 0 || withRepeatHeader) {
            header.forEach((hText, cIdx) => {
              page.drawText(hText, { x: xs[cIdx]!, y, size: 10.5, font: bold });
            });
            y -= 26;
          }
          const slice = bodyRows.slice(p * 2, p * 2 + 2);
          for (const row of slice) {
            row.forEach((v, cIdx) => {
              page.drawText(v, { x: xs[cIdx]!, y, size: 10, font: reg });
            });
            y -= 24;
          }
        }
        return pdf.save();
      },
    });
  }

  // 51..65: Bordered Merged Cells (colSpan super-headers + nested headers)
  for (let i = 0; i < 15; i++) {
    const expectedRows = [
      ['Metric', `FY 202${4 + (i % 3)} Performance`, ''],
      ['Unit A', String(100 + i * 5), String(120 + i * 5)],
      ['Unit B', String(200 + i * 3), String(250 + i * 3)],
    ];
    cases.push({
      id: `merged_${String(i + 1).padStart(2, '0')}`,
      category: 'merged-cells',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([600, 500]);
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const reg = await pdf.embedFont(StandardFonts.Helvetica);
        const widths = [160, 140, 140];
        const yTop = 420;
        const rowH = 26;
        drawGridLines(page, 60, yTop, widths, [rowH, rowH, rowH], {
          skipColDividerOnRow: { row: 0, col: 2 },
        });
        page.drawText('Metric', { x: 70, y: yTop - 17, size: 10, font: bold });
        page.drawText(`FY 202${4 + (i % 3)} Performance`, { x: 260, y: yTop - 17, size: 10, font: bold });
        for (let r = 1; r <= 2; r++) {
          page.drawText(expectedRows[r]![0]!, { x: 70, y: yTop - r * rowH - 17, size: 10, font: reg });
          page.drawText(expectedRows[r]![1]!, { x: 230, y: yTop - r * rowH - 17, size: 10, font: reg });
          page.drawText(expectedRows[r]![2]!, { x: 370, y: yTop - r * rowH - 17, size: 10, font: reg });
        }
        return pdf.save();
      },
    });
  }

  // 66..75: Rotated Pages (90, 180, 270 deg)
  for (let i = 0; i < 10; i++) {
    const rot = [90, 180, 270][i % 3]!;
    const expectedRows = [
      ['SKU', 'Warehouse', 'Stock'],
      [`SK-${i + 1}`, 'Mumbai', String(40 + i)],
      [`SK-${i + 2}`, 'Pune', String(75 + i)],
    ];
    cases.push({
      id: `rotated_${String(i + 1).padStart(2, '0')}_${rot}`,
      category: 'rotated-pages',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([600, 500]);
        page.setRotation(degrees(rot));
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        const xs = [60, 210, 390];
        expectedRows.forEach((row, rIdx) => {
          row.forEach((v, cIdx) => {
            page.drawText(v, { x: xs[cIdx]!, y: 400 - rIdx * 24, size: 10, font });
          });
        });
        return pdf.save();
      },
    });
  }

  // 76..85: Student Marksheets & Formula-Injection Safety & Percentages
  for (let i = 0; i < 10; i++) {
    const expectedRows = [
      ['Roll No', 'Student', 'Score', 'Pct'],
      [`00${300 + i}`, `=User${i}`, String(80 + i), `${80 + i}.5%`],
      [`00${400 + i}`, `Asha_${i}`, '92', '92.0%'],
    ];
    cases.push({
      id: `marksheet_${String(i + 1).padStart(2, '0')}`,
      category: 'marksheet-security',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([600, 500]);
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        const xs = [50, 170, 340, 440];
        expectedRows.forEach((row, rIdx) => {
          row.forEach((v, cIdx) => {
            page.drawText(v, { x: xs[cIdx]!, y: 410 - rIdx * 24, size: 10, font });
          });
        });
        return pdf.save();
      },
    });
  }

  // 86..95: Multiple Side-by-Side Tables & Irregular Column Widths
  for (let i = 0; i < 10; i++) {
    const expectedRows = [
      ['Quarter', 'Target', 'Actual'],
      ['Q1', '100', String(105 + i)],
      ['Q2', '120', String(125 + i)],
    ];
    cases.push({
      id: `side_by_side_${String(i + 1).padStart(2, '0')}`,
      category: 'multi-table',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([840, 500]);
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        // Left table
        const xsL = [40, 140, 240];
        expectedRows.forEach((row, rIdx) => {
          row.forEach((v, cIdx) => {
            page.drawText(v, { x: xsL[cIdx]!, y: 400 - rIdx * 24, size: 10, font });
          });
        });
        // Right table separated by wide horizontal gutter (360pt -> 560pt)
        const xsR = [560, 660, 750];
        expectedRows.forEach((row, rIdx) => {
          row.forEach((v, cIdx) => {
            page.drawText(v, { x: xsR[cIdx]!, y: 400 - rIdx * 24, size: 10, font });
          });
        });
        return pdf.save();
      },
    });
  }

  // 96..105: Multiline Wrapped Cell Financial Reports + Unicode Latin-Extended
  for (let i = 0; i < 10; i++) {
    const expectedRows = [
      ['Account', 'Notes', 'Amount'],
      [`AC-0${i + 1}`, `Operating Line ${i + 1} Reserve Fund`, `${(i + 1) * 550}.25`],
      [`AC-0${i + 2}`, `Capital Buffer`, `${(i + 2) * 320}.75`],
    ];
    cases.push({
      id: `multiline_${String(i + 1).padStart(2, '0')}`,
      category: 'multiline-financial',
      expectedRows,
      buildPdf: async () => {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([620, 500]);
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        page.drawText('Account', { x: 50, y: 410, size: 10, font });
        page.drawText('Notes', { x: 180, y: 410, size: 10, font });
        page.drawText('Amount', { x: 450, y: 410, size: 10, font });

        // First body row wraps Notes on 2 lines inside column 1 (x=180)
        page.drawText(`AC-0${i + 1}`, { x: 50, y: 384, size: 10, font });
        page.drawText(`Operating Line ${i + 1}`, { x: 180, y: 384, size: 10, font });
        page.drawText(`${(i + 1) * 550}.25`, { x: 450, y: 384, size: 10, font });
        page.drawText('Reserve Fund', { x: 180, y: 372, size: 10, font });

        page.drawText(`AC-0${i + 2}`, { x: 50, y: 344, size: 10, font });
        page.drawText('Capital Buffer', { x: 180, y: 344, size: 10, font });
        page.drawText(`${(i + 2) * 320}.75`, { x: 450, y: 344, size: 10, font });
        return pdf.save();
      },
    });
  }

  return cases;
}

function normalizeVal(v: string): string {
  return v.replace(/^'/, '').replace(/\s+/g, ' ').trim();
}

function scoreRows(expected: string[][], actual: string[][]): { matched: number; total: number } {
  let matched = 0;
  let total = 0;
  for (let r = 0; r < expected.length; r++) {
    const expRow = expected[r]!;
    const actRow = actual[r] ?? [];
    for (let c = 0; c < expRow.length; c++) {
      total++;
      const exp = normalizeVal(expRow[c] ?? '');
      const act = normalizeVal(actRow[c] ?? '');
      if (exp === act) {
        matched++;
      } else if (exp !== '' && act !== '') {
        const expNum = Number(exp.replace(/[$,%()]/g, '').replace(/,/g, ''));
        const actNum = Number(act.replace(/[$,%()]/g, '').replace(/,/g, ''));
        if (Number.isFinite(expNum) && Number.isFinite(actNum) && Math.abs(expNum - actNum) < 0.01) {
          matched++;
        }
      }
    }
  }
  return { matched, total };
}

async function runBenchmark() {
  const corpus = await generateCorpus();
  console.log(`Generated ${corpus.length} benchmark PDF documents across 7 categories.\n`);

  let v3Matched = 0;
  let v3Total = 0;
  let v3ValidWorkbooks = 0;
  let v3StructureExact = 0;
  let v3ExtractMs = 0;
  let v3ExportMs = 0;
  let v3ColdMs = 0;

  let legMatched = 0;
  let legTotal = 0;
  let legValidWorkbooks = 0;
  let legStructureExact = 0;
  let legExtractMs = 0;
  let legExportMs = 0;
  let legColdMs = 0;

  const perCategory: Record<string, { docs: number; v3Ok: number; legOk: number }> = {};

  for (let idx = 0; idx < corpus.length; idx++) {
    const c = corpus[idx]!;
    const pdfBytes = await c.buildPdf();
    const file = new File([pdfBytes], `${c.id}.pdf`, { type: 'application/pdf' });

    perCategory[c.category] ??= { docs: 0, v3Ok: 0, legOk: 0 };
    perCategory[c.category]!.docs++;

    // KloudPDF Engine v3 (isolated timing)
    const tV3Extract0 = performance.now();
    const v3Res = await extractTablesWithKloudPdfEngine(file, {
      conversionMode: 'no-ocr',
      useWorker: false,
    });
    const tV3Extract = performance.now() - tV3Extract0;
    v3ExtractMs += tV3Extract;

    const v3Rows = v3Res.tables[0]?.rows ?? [];
    const s3 = scoreRows(c.expectedRows, v3Rows);
    v3Matched += s3.matched;
    v3Total += s3.total;
    if (v3Rows.length === c.expectedRows.length && (v3Rows[0]?.length ?? 0) === c.expectedRows[0]!.length) {
      v3StructureExact++;
    }
    if (s3.matched === s3.total) {
      perCategory[c.category]!.v3Ok++;
    } else if (process.env.DEBUG_MISMATCH) {
      console.log('[v3 mismatch]', c.id, JSON.stringify({ expected: c.expectedRows, actual: v3Rows, bounds: v3Res.tables[0]?.columnBoundaries }));
    }
    if (v3Res.tables.length > 0) {
      const tV3Exp0 = performance.now();
      const exported = await exportSpreadsheetWithKloudPdfEngine(v3Res.tables, 'xlsx', c.id);
      const tV3Exp = performance.now() - tV3Exp0;
      v3ExportMs += tV3Exp;
      if (idx === 0) v3ColdMs = Math.round((tV3Extract + tV3Exp) * 10) / 10;

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await exported.blob.arrayBuffer());
      if (wb.worksheets.length > 0 && wb.worksheets[0]!.rowCount >= c.expectedRows.length) {
        v3ValidWorkbooks++;
      }
    }

    // Legacy pdfToExcel.ts v1 (isolated timing)
    const tLegExt0 = performance.now();
    const legRes = await extractTablesFromPdf(file, { conversionMode: 'no-ocr' });
    const tLegExt = performance.now() - tLegExt0;
    legExtractMs += tLegExt;

    const legRows = legRes.tables[0]?.rows ?? [];
    const s1 = scoreRows(c.expectedRows, legRows);
    legMatched += s1.matched;
    legTotal += s1.total;
    if (legRows.length === c.expectedRows.length && (legRows[0]?.length ?? 0) === c.expectedRows[0]!.length) {
      legStructureExact++;
    }
    if (s1.matched === s1.total) {
      perCategory[c.category]!.legOk++;
    }
    if (legRes.tables.length > 0) {
      const tLegExp0 = performance.now();
      const legExp = exportTablesToSpreadsheet(legRes.tables, 'xlsx', c.id);
      const tLegExp = performance.now() - tLegExp0;
      legExportMs += tLegExp;
      if (idx === 0) legColdMs = Math.round((tLegExt + tLegExp) * 10) / 10;

      const wb1 = new ExcelJS.Workbook();
      await wb1.xlsx.load(await legExp.blob.arrayBuffer());
      if (wb1.worksheets.length > 0) {
        legValidWorkbooks++;
      }
    }
  }

  const v3Ms = Math.round(v3ExtractMs + v3ExportMs);
  const legMs = Math.round(legExtractMs + legExportMs);
  const v3WarmAvgMs = Number(((v3Ms - v3ColdMs) / Math.max(1, corpus.length - 1)).toFixed(2));
  const legWarmAvgMs = Number(((legMs - legColdMs) / Math.max(1, corpus.length - 1)).toFixed(2));
  const heapMb = Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1));

  console.log('=== KloudPDF 105-Document Benchmark Summary ===');
  console.log(
    `KloudPDF Engine v3 : ${v3Matched}/${v3Total} cells (${((v3Matched / v3Total) * 100).toFixed(1)}%) | Exact structures: ${v3StructureExact}/${corpus.length} | Valid ExcelJS Workbooks: ${v3ValidWorkbooks}/${corpus.length}`
  );
  console.log(
    `  Timing v3        : total=${v3Ms}ms (extract=${Math.round(v3ExtractMs)}ms, export=${Math.round(v3ExportMs)}ms, cold=${v3ColdMs}ms, warmAvg=${v3WarmAvgMs}ms/doc)`
  );
  console.log(
    `Legacy pdfToExcel v1: ${legMatched}/${legTotal} cells (${((legMatched / legTotal) * 100).toFixed(1)}%) | Exact structures: ${legStructureExact}/${corpus.length} | Valid OOXML Workbooks: ${legValidWorkbooks}/${corpus.length}`
  );
  console.log(
    `  Timing legacy    : total=${legMs}ms (extract=${Math.round(legExtractMs)}ms, export=${Math.round(legExportMs)}ms, cold=${legColdMs}ms, warmAvg=${legWarmAvgMs}ms/doc)`
  );
  console.log(`Node Process Heap Used: ${heapMb} MB\n`);
  console.log('Per-Category Exact Document Matches:');
  for (const [cat, stats] of Object.entries(perCategory)) {
    console.log(`  - ${cat.padEnd(20)}: v3=${stats.v3Ok}/${stats.docs} | legacy=${stats.legOk}/${stats.docs}`);
  }

  // Large PDF end-to-end test: 25 pages x 20 data rows (500 body rows + repeated headers -> 1 merged table)
  const bigPdf = await PDFDocument.create();
  const bigBold = await bigPdf.embedFont(StandardFonts.HelveticaBold);
  const bigReg = await bigPdf.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 25; p++) {
    const page = bigPdf.addPage([620, 760]);
    const xs = [45, 165, 365, 495];
    ['LedgerID', 'Description', 'Category', 'Amount'].forEach((h, c) =>
      page.drawText(h, { x: xs[c]!, y: 710, size: 9.5, font: bigBold })
    );
    for (let r = 0; r < 20; r++) {
      const y = 684 - r * 24;
      const rowNum = p * 20 + r + 1;
      page.drawText(`00${String(rowNum).padStart(4, '0')}`, { x: xs[0]!, y, size: 9, font: bigReg });
      page.drawText(`Entry Line #${rowNum}`, { x: xs[1]!, y, size: 9, font: bigReg });
      page.drawText(r % 2 === 0 ? 'Operations' : 'Reserve', { x: xs[2]!, y, size: 9, font: bigReg });
      page.drawText(`$${(rowNum * 12.5).toFixed(2)}`, { x: xs[3]!, y, size: 9, font: bigReg });
    }
  }
  const bigFile = new File([await bigPdf.save()], 'large_25p_500rows.pdf', { type: 'application/pdf' });
  const bigHeapBefore = process.memoryUsage().heapUsed;
  const bigT0 = performance.now();
  const bigExt = await extractTablesWithKloudPdfEngine(bigFile, { conversionMode: 'no-ocr', useWorker: false });
  const bigT1 = performance.now();
  const bigXlsx = await exportSpreadsheetWithKloudPdfEngine(bigExt.tables, 'xlsx', 'large_25p');
  const bigT2 = performance.now();
  const bigHeapAfter = process.memoryUsage().heapUsed;
  const bigWb = new ExcelJS.Workbook();
  await bigWb.xlsx.load(await bigXlsx.blob.arrayBuffer());
  console.log('\n=== Large PDF End-to-End Stress Benchmark (25 pages, 500 body rows) ===');
  console.log(
    `Merged Tables: ${bigExt.tables.length} | Extracted Rows: ${bigExt.tables[0]?.rows.length ?? 0} | ExcelJS Worksheet Rows: ${bigWb.worksheets[0]?.rowCount ?? 0}`
  );
  console.log(
    `Timing: extract=${Math.round(bigT1 - bigT0)}ms | export=${Math.round(bigT2 - bigT1)}ms | endToEnd=${Math.round(bigT2 - bigT0)}ms | HeapDelta=${((bigHeapAfter - bigHeapBefore) / (1024 * 1024)).toFixed(1)} MB`
  );
}

void runBenchmark();
