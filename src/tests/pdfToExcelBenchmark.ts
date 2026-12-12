import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import ExcelJS from 'exceljs';
import { extractTablesFromPdf, exportTablesToSpreadsheet } from '../services/conversion/pdfToExcel';
import {
  extractCanonicalTablesFromPdf,
  exportCanonicalTablesToSpreadsheet,
} from '../services/conversion/pdfToExcelV2';

export interface BenchmarkCase {
  id: string;
  category: string;
  complexity: 'simple-digital' | 'complex-digital' | 'scanned';
  expectedRows: string[][];
  buildPdf: () => Promise<Uint8Array>;
}

function drawGrid(
  page: any,
  x: number,
  yTop: number,
  colWidths: number[],
  rowHeights: number[]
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
    page.drawLine({
      start: { x: curX, y: yTop },
      end: { x: curX, y: yTop - totalH },
      thickness: 0.75,
      color: rgb(0.2, 0.2, 0.2),
    });
    if (c < colWidths.length) curX += colWidths[c]!;
  }
}

async function makeSimpleTablePdf(
  rows: string[][],
  opts?: { bordered?: boolean; rotation?: number; colWidths?: number[] }
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  if (opts?.rotation) {
    page.setRotation({ type: 'degrees', angle: opts.rotation } as any);
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const colWidths = opts?.colWidths ?? rows[0]!.map(() => 110);
  const rowH = 22;
  const startX = 45;
  const startY = 760;

  if (opts?.bordered) {
    drawGrid(page, startX, startY + 14, colWidths, rows.map(() => rowH));
  }

  for (let r = 0; r < rows.length; r++) {
    const y = startY - r * rowH;
    let x = startX + 6;
    for (let c = 0; c < rows[r]!.length; c++) {
      page.drawText(rows[r]![c]!, {
        x,
        y,
        size: 10,
        font: r === 0 ? bold : font,
      });
      x += colWidths[c]!;
    }
  }
  return doc.save();
}

export function buildBenchmarkSuite(): BenchmarkCase[] {
  const cases: BenchmarkCase[] = [];

  // 1-3: Bordered tables
  cases.push({
    id: '01_bordered_simple',
    category: 'Bordered',
    complexity: 'simple-digital',
    expectedRows: [
      ['Product', 'SKU', 'Qty', 'Price'],
      ['Widget A', 'W-001', '10', '$12.50'],
      ['Widget B', 'W-002', '25', '$8.00'],
      ['Widget C', 'W-003', '5', '$45.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Product', 'SKU', 'Qty', 'Price'],
          ['Widget A', 'W-001', '10', '$12.50'],
          ['Widget B', 'W-002', '25', '$8.00'],
          ['Widget C', 'W-003', '5', '$45.00'],
        ],
        { bordered: true }
      ),
  });

  cases.push({
    id: '02_bordered_dense',
    category: 'Bordered',
    complexity: 'simple-digital',
    expectedRows: [
      ['Code', 'Item', 'Unit', 'Rate', 'Total'],
      ['001', 'Paper A4', 'Ream', '4.50', '45.00'],
      ['002', 'Toner Black', 'Box', '65.00', '130.00'],
      ['003', 'Stapler', 'Pcs', '12.00', '24.00'],
      ['004', 'Folder', 'Pack', '9.25', '92.50'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Code', 'Item', 'Unit', 'Rate', 'Total'],
          ['001', 'Paper A4', 'Ream', '4.50', '45.00'],
          ['002', 'Toner Black', 'Box', '65.00', '130.00'],
          ['003', 'Stapler', 'Pcs', '12.00', '24.00'],
          ['004', 'Folder', 'Pack', '9.25', '92.50'],
        ],
        { bordered: true, colWidths: [60, 140, 70, 80, 90] }
      ),
  });

  cases.push({
    id: '03_bordered_empty_cells',
    category: 'Bordered',
    complexity: 'complex-digital',
    expectedRows: [
      ['Region', 'Q1', 'Q2', 'Q3', 'Q4'],
      ['North', '100', '', '150', '200'],
      ['South', '', '120', '', '180'],
      ['West', '90', '110', '130', ''],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Region', 'Q1', 'Q2', 'Q3', 'Q4'],
          ['North', '100', '', '150', '200'],
          ['South', '', '120', '', '180'],
          ['West', '90', '110', '130', ''],
        ],
        { bordered: true, colWidths: [100, 75, 75, 75, 75] }
      ),
  });

  // 4-6: Borderless tables
  cases.push({
    id: '04_borderless_simple',
    category: 'Borderless',
    complexity: 'simple-digital',
    expectedRows: [
      ['Name', 'Role', 'Department', 'Ext'],
      ['Alice', 'Engineer', 'Platform', '4102'],
      ['Bob', 'Designer', 'Product', '4105'],
      ['Carol', 'Manager', 'Operations', '4110'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf([
        ['Name', 'Role', 'Department', 'Ext'],
        ['Alice', 'Engineer', 'Platform', '4102'],
        ['Bob', 'Designer', 'Product', '4105'],
        ['Carol', 'Manager', 'Operations', '4110'],
      ]),
  });

  cases.push({
    id: '05_borderless_right_aligned',
    category: 'Borderless',
    complexity: 'complex-digital',
    expectedRows: [
      ['Account', 'Jan', 'Feb', 'Mar'],
      ['Revenue', '$12,500.00', '$14,200.50', '$15,800.00'],
      ['COGS', '$4,100.00', '$4,500.00', '$4,900.25'],
      ['Gross Profit', '$8,400.00', '$9,700.50', '$10,899.75'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const bold = await doc.embedFont(StandardFonts.HelveticaBold);
      const rows = [
        ['Account', 'Jan', 'Feb', 'Mar'],
        ['Revenue', '$12,500.00', '$14,200.50', '$15,800.00'],
        ['COGS', '$4,100.00', '$4,500.00', '$4,900.25'],
        ['Gross Profit', '$8,400.00', '$9,700.50', '$10,899.75'],
      ];
      const rightEdges = [260, 380, 500];
      rows.forEach((row, r) => {
        const y = 760 - r * 22;
        const f = r === 0 ? bold : font;
        page.drawText(row[0]!, { x: 50, y, size: 10, font: f });
        for (let c = 1; c < row.length; c++) {
          const w = f.widthOfTextAtSize(row[c]!, 10);
          page.drawText(row[c]!, { x: rightEdges[c - 1]! - w, y, size: 10, font: f });
        }
      });
      return doc.save();
    },
  });

  cases.push({
    id: '06_borderless_narrow_cols',
    category: 'Borderless',
    complexity: 'complex-digital',
    expectedRows: [
      ['ID', 'A', 'B', 'C', 'D', 'E'],
      ['1', '10', '20', '30', '40', '50'],
      ['2', '15', '25', '35', '45', '55'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['ID', 'A', 'B', 'C', 'D', 'E'],
          ['1', '10', '20', '30', '40', '50'],
          ['2', '15', '25', '35', '45', '55'],
        ],
        { colWidths: [50, 55, 55, 55, 55, 55] }
      ),
  });

  // 7-9: Bank statements
  cases.push({
    id: '07_bank_statement_basic',
    category: 'Bank Statement',
    complexity: 'complex-digital',
    expectedRows: [
      ['Date', 'Description', 'Debit', 'Credit', 'Balance'],
      ['01/04/2026', 'Opening Balance', '', '', '5,000.00'],
      ['02/04/2026', 'ACH Deposit', '', '2,500.00', '7,500.00'],
      ['03/04/2026', 'Wire Transfer', '1,200.50', '', '6,299.50'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Date', 'Description', 'Debit', 'Credit', 'Balance'],
          ['01/04/2026', 'Opening Balance', '', '', '5,000.00'],
          ['02/04/2026', 'ACH Deposit', '', '2,500.00', '7,500.00'],
          ['03/04/2026', 'Wire Transfer', '1,200.50', '', '6,299.50'],
        ],
        { bordered: true, colWidths: [85, 150, 80, 80, 90] }
      ),
  });

  cases.push({
    id: '08_bank_statement_leading_zeros',
    category: 'Bank Statement',
    complexity: 'complex-digital',
    expectedRows: [
      ['Acct No', 'IFSC', 'Ref', 'Amount'],
      ['000451200891', '001234', 'TXN-0091', '$950.00'],
      ['000451200892', '001235', 'TXN-0092', '($125.00)'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Acct No', 'IFSC', 'Ref', 'Amount'],
          ['000451200891', '001234', 'TXN-0091', '$950.00'],
          ['000451200892', '001235', 'TXN-0092', '($125.00)'],
        ],
        { bordered: true, colWidths: [120, 85, 100, 95] }
      ),
  });

  cases.push({
    id: '09_bank_statement_long_ids',
    category: 'Bank Statement',
    complexity: 'simple-digital',
    expectedRows: [
      ['Card Number', 'Merchant', 'Amount'],
      ['4111111111111111', 'Cloud Host', '49.99'],
      ['5500000000000004', 'Domain Reg', '14.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Card Number', 'Merchant', 'Amount'],
          ['4111111111111111', 'Cloud Host', '49.99'],
          ['5500000000000004', 'Domain Reg', '14.00'],
        ],
        { bordered: true, colWidths: [150, 140, 90] }
      ),
  });

  // 10-12: GST Invoices
  cases.push({
    id: '10_gst_invoice_cgst_sgst',
    category: 'GST Invoice',
    complexity: 'complex-digital',
    expectedRows: [
      ['HSN', 'Item', 'Taxable', 'CGST 9%', 'SGST 9%', 'Total'],
      ['0901', 'Coffee Beans', '1,000.00', '90.00', '90.00', '1,180.00'],
      ['8471', 'USB Hub', '2,000.00', '180.00', '180.00', '2,360.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['HSN', 'Item', 'Taxable', 'CGST 9%', 'SGST 9%', 'Total'],
          ['0901', 'Coffee Beans', '1,000.00', '90.00', '90.00', '1,180.00'],
          ['8471', 'USB Hub', '2,000.00', '180.00', '180.00', '2,360.00'],
        ],
        { bordered: true, colWidths: [65, 110, 80, 75, 75, 85] }
      ),
  });

  cases.push({
    id: '11_gst_invoice_igst',
    category: 'GST Invoice',
    complexity: 'simple-digital',
    expectedRows: [
      ['HSN', 'Service', 'Rate', 'IGST 18%', 'Net'],
      ['998314', 'SaaS License', '10,000.00', '1,800.00', '11,800.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['HSN', 'Service', 'Rate', 'IGST 18%', 'Net'],
          ['998314', 'SaaS License', '10,000.00', '1,800.00', '11,800.00'],
        ],
        { bordered: true, colWidths: [75, 120, 95, 90, 95] }
      ),
  });

  cases.push({
    id: '12_gst_invoice_multiline_desc',
    category: 'GST Invoice',
    complexity: 'complex-digital',
    expectedRows: [
      ['Item', 'Qty', 'Total'],
      ['Enterprise Support\nAnnual Plan', '1', '2,400.00'],
      ['Setup Fee', '1', '500.00'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const bold = await doc.embedFont(StandardFonts.HelveticaBold);
      page.drawText('Item', { x: 50, y: 760, size: 10, font: bold });
      page.drawText('Qty', { x: 260, y: 760, size: 10, font: bold });
      page.drawText('Total', { x: 350, y: 760, size: 10, font: bold });

      page.drawText('Enterprise Support', { x: 50, y: 735, size: 10, font });
      page.drawText('1', { x: 260, y: 735, size: 10, font });
      page.drawText('2,400.00', { x: 350, y: 735, size: 10, font });
      page.drawText('Annual Plan', { x: 50, y: 721, size: 10, font });

      page.drawText('Setup Fee', { x: 50, y: 695, size: 10, font });
      page.drawText('1', { x: 260, y: 695, size: 10, font });
      page.drawText('500.00', { x: 350, y: 695, size: 10, font });
      return doc.save();
    },
  });

  // 13-15: Financial reports
  cases.push({
    id: '13_financial_pnl',
    category: 'Financial Report',
    complexity: 'simple-digital',
    expectedRows: [
      ['Line Item', 'FY25', 'FY26', 'YoY %'],
      ['Operating Revenue', '100,000', '125,000', '25.0%'],
      ['Operating Expense', '(60,000)', '(70,000)', '16.7%'],
      ['EBITDA', '40,000', '55,000', '37.5%'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Line Item', 'FY25', 'FY26', 'YoY %'],
          ['Operating Revenue', '100,000', '125,000', '25.0%'],
          ['Operating Expense', '(60,000)', '(70,000)', '16.7%'],
          ['EBITDA', '40,000', '55,000', '37.5%'],
        ],
        { bordered: true, colWidths: [150, 95, 95, 80] }
      ),
  });

  cases.push({
    id: '14_financial_balance_sheet',
    category: 'Financial Report',
    complexity: 'simple-digital',
    expectedRows: [
      ['Assets', '2025', '2026'],
      ['Cash', '25,000.00', '32,500.00'],
      ['Receivables', '12,000.00', '14,200.00'],
      ['Total Assets', '37,000.00', '46,700.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Assets', '2025', '2026'],
          ['Cash', '25,000.00', '32,500.00'],
          ['Receivables', '12,000.00', '14,200.00'],
          ['Total Assets', '37,000.00', '46,700.00'],
        ],
        { bordered: true, colWidths: [150, 110, 110] }
      ),
  });

  cases.push({
    id: '15_financial_cash_flow',
    category: 'Financial Report',
    complexity: 'simple-digital',
    expectedRows: [
      ['Cash Flow', 'Q1', 'Q2'],
      ['Operating', '18,500', '21,000'],
      ['Investing', '(5,000)', '(3,200)'],
      ['Net Cash', '13,500', '17,800'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Cash Flow', 'Q1', 'Q2'],
          ['Operating', '18,500', '21,000'],
          ['Investing', '(5,000)', '(3,200)'],
          ['Net Cash', '13,500', '17,800'],
        ],
        { bordered: true, colWidths: [140, 100, 100] }
      ),
  });

  // 16-18: Multi-page tables
  for (let idx = 16; idx <= 18; idx++) {
    const pages = idx === 17 ? 3 : 2;
    const expected: string[][] = [['ID', 'Name', 'Status']];
    for (let p = 1; p <= pages; p++) {
      expected.push([`${p}01`, `Item ${p}A`, 'Active']);
      expected.push([`${p}02`, `Item ${p}B`, 'Pending']);
    }
    cases.push({
      id: `${idx}_multipage_${pages}p`,
      category: 'Multi-page',
      complexity: 'complex-digital',
      expectedRows: expected,
      buildPdf: async () => {
        const doc = await PDFDocument.create();
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const bold = await doc.embedFont(StandardFonts.HelveticaBold);
        for (let p = 1; p <= pages; p++) {
          const page = doc.addPage([595, 842]);
          const rows = [
            ['ID', 'Name', 'Status'],
            [`${p}01`, `Item ${p}A`, 'Active'],
            [`${p}02`, `Item ${p}B`, 'Pending'],
          ];
          drawGrid(page, 50, 774, [80, 150, 100], rows.map(() => 22));
          rows.forEach((r, ri) => {
            const y = 760 - ri * 22;
            page.drawText(r[0]!, { x: 56, y, size: 10, font: ri === 0 ? bold : font });
            page.drawText(r[1]!, { x: 136, y, size: 10, font: ri === 0 ? bold : font });
            page.drawText(r[2]!, { x: 286, y, size: 10, font: ri === 0 ? bold : font });
          });
        }
        return doc.save();
      },
    });
  }

  // 19-20: Merged cells
  cases.push({
    id: '19_merged_colspan',
    category: 'Merged Cells',
    complexity: 'complex-digital',
    expectedRows: [
      ['Q1 Summary', '', 'Q2 Summary', ''],
      ['Jan', 'Feb', 'Apr', 'May'],
      ['100', '120', '140', '160'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const bold = await doc.embedFont(StandardFonts.HelveticaBold);
      page.drawText('Q1 Summary', { x: 90, y: 760, size: 10, font: bold });
      page.drawText('Q2 Summary', { x: 290, y: 760, size: 10, font: bold });
      const r2 = ['Jan', 'Feb', 'Apr', 'May'];
      const r3 = ['100', '120', '140', '160'];
      [60, 160, 260, 360].forEach((x, i) => {
        page.drawText(r2[i]!, { x, y: 738, size: 10, font: bold });
        page.drawText(r3[i]!, { x, y: 716, size: 10, font });
      });
      return doc.save();
    },
  });

  cases.push({
    id: '20_merged_rowspan',
    category: 'Merged Cells',
    complexity: 'complex-digital',
    expectedRows: [
      ['Category', 'Item', 'Cost'],
      ['Hardware', 'Laptop', '1,200'],
      ['', 'Monitor', '350'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Category', 'Item', 'Cost'],
          ['Hardware', 'Laptop', '1,200'],
          ['', 'Monitor', '350'],
        ],
        { bordered: true, colWidths: [110, 120, 90] }
      ),
  });

  // 21-22: Multi-line cells
  cases.push({
    id: '21_multiline_address',
    category: 'Multi-line',
    complexity: 'complex-digital',
    expectedRows: [
      ['Client', 'Address', 'Balance'],
      ['Acme Corp', '123 Main St\nSuite 400', '$1,500'],
      ['Beta LLC', '99 Oak Ave', '$800'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const bold = await doc.embedFont(StandardFonts.HelveticaBold);
      page.drawText('Client', { x: 50, y: 760, size: 10, font: bold });
      page.drawText('Address', { x: 180, y: 760, size: 10, font: bold });
      page.drawText('Balance', { x: 350, y: 760, size: 10, font: bold });

      page.drawText('Acme Corp', { x: 50, y: 735, size: 10, font });
      page.drawText('123 Main St', { x: 180, y: 735, size: 10, font });
      page.drawText('$1,500', { x: 350, y: 735, size: 10, font });
      page.drawText('Suite 400', { x: 180, y: 721, size: 10, font });

      page.drawText('Beta LLC', { x: 50, y: 695, size: 10, font });
      page.drawText('99 Oak Ave', { x: 180, y: 695, size: 10, font });
      page.drawText('$800', { x: 350, y: 695, size: 10, font });
      return doc.save();
    },
  });

  cases.push({
    id: '22_multiline_3lines',
    category: 'Multi-line',
    complexity: 'complex-digital',
    expectedRows: [
      ['Task', 'Notes', 'Hours'],
      ['Audit', 'Phase 1\nPhase 2\nSignoff', '12'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const bold = await doc.embedFont(StandardFonts.HelveticaBold);
      page.drawText('Task', { x: 50, y: 760, size: 10, font: bold });
      page.drawText('Notes', { x: 160, y: 760, size: 10, font: bold });
      page.drawText('Hours', { x: 320, y: 760, size: 10, font: bold });

      page.drawText('Audit', { x: 50, y: 735, size: 10, font });
      page.drawText('Phase 1', { x: 160, y: 735, size: 10, font });
      page.drawText('12', { x: 320, y: 735, size: 10, font });
      page.drawText('Phase 2', { x: 160, y: 722, size: 10, font });
      page.drawText('Signoff', { x: 160, y: 709, size: 10, font });
      return doc.save();
    },
  });

  // 23-24: Multiple tables per page
  cases.push({
    id: '23_multi_table_stacked',
    category: 'Multiple Tables',
    complexity: 'complex-digital',
    expectedRows: [
      ['A', 'B'],
      ['1', '2'],
      ['X', 'Y', 'Z'],
      ['10', '20', '30'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      page.drawText('A', { x: 50, y: 760, size: 10, font });
      page.drawText('B', { x: 150, y: 760, size: 10, font });
      page.drawText('1', { x: 50, y: 738, size: 10, font });
      page.drawText('2', { x: 150, y: 738, size: 10, font });

      page.drawText('X', { x: 50, y: 580, size: 10, font });
      page.drawText('Y', { x: 150, y: 580, size: 10, font });
      page.drawText('Z', { x: 250, y: 580, size: 10, font });
      page.drawText('10', { x: 50, y: 558, size: 10, font });
      page.drawText('20', { x: 150, y: 558, size: 10, font });
      page.drawText('30', { x: 250, y: 558, size: 10, font });
      return doc.save();
    },
  });

  cases.push({
    id: '24_multi_table_with_prose',
    category: 'Multiple Tables',
    complexity: 'complex-digital',
    expectedRows: [
      ['Metric', 'Value'],
      ['Uptime', '99.9%'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      page.drawText('Quarterly Service Level Report for 2026', { x: 50, y: 780, size: 12, font });
      page.drawText('Metric', { x: 50, y: 730, size: 10, font });
      page.drawText('Value', { x: 200, y: 730, size: 10, font });
      page.drawText('Uptime', { x: 50, y: 708, size: 10, font });
      page.drawText('99.9%', { x: 200, y: 708, size: 10, font });
      return doc.save();
    },
  });

  // 25-26: Scanned documents (blank/image-only PDFs without text layer in Node)
  cases.push({
    id: '25_scanned_no_text_layer',
    category: 'Scanned',
    complexity: 'scanned',
    expectedRows: [
      ['Item', 'Qty'],
      ['Scan A', '1'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      doc.addPage([595, 842]);
      return doc.save();
    },
  });

  cases.push({
    id: '26_scanned_low_text',
    category: 'Scanned',
    complexity: 'scanned',
    expectedRows: [
      ['Invoice', 'Total'],
      ['INV-100', '$250'],
    ],
    buildPdf: async () => {
      const doc = await PDFDocument.create();
      doc.addPage([595, 842]);
      return doc.save();
    },
  });

  // 27-28: Rotated documents
  cases.push({
    id: '27_rotated_90',
    category: 'Rotated',
    complexity: 'complex-digital',
    expectedRows: [
      ['Col1', 'Col2', 'Col3'],
      ['R1C1', 'R1C2', 'R1C3'],
      ['R2C1', 'R2C2', 'R2C3'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Col1', 'Col2', 'Col3'],
          ['R1C1', 'R1C2', 'R1C3'],
          ['R2C1', 'R2C2', 'R2C3'],
        ],
        { bordered: true, rotation: 90 }
      ),
  });

  cases.push({
    id: '28_rotated_270',
    category: 'Rotated',
    complexity: 'complex-digital',
    expectedRows: [
      ['Col1', 'Col2', 'Col3'],
      ['A1', 'B1', 'C1'],
      ['A2', 'B2', 'C2'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Col1', 'Col2', 'Col3'],
          ['A1', 'B1', 'C1'],
          ['A2', 'B2', 'C2'],
        ],
        { bordered: true, rotation: 270 }
      ),
  });

  // 29-30: English & Hindi / Unicode
  cases.push({
    id: '29_english_currency_symbols',
    category: 'English/Unicode',
    complexity: 'simple-digital',
    expectedRows: [
      ['Currency', 'Amount'],
      ['USD', '$1,000.00'],
      ['EUR', '1,000.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Currency', 'Amount'],
          ['USD', '$1,000.00'],
          ['EUR', '1,000.00'],
        ],
        { bordered: true }
      ),
  });

  cases.push({
    id: '30_hindi_transliterated_bilingual',
    category: 'English/Hindi',
    complexity: 'simple-digital',
    expectedRows: [
      ['Serial', 'Vivaran (Item)', 'Rashi (Amount)'],
      ['1', 'Chawal (Rice)', '450.00'],
      ['2', 'Gehun (Wheat)', '320.00'],
    ],
    buildPdf: () =>
      makeSimpleTablePdf(
        [
          ['Serial', 'Vivaran (Item)', 'Rashi (Amount)'],
          ['1', 'Chawal (Rice)', '450.00'],
          ['2', 'Gehun (Wheat)', '320.00'],
        ],
        { bordered: true, colWidths: [70, 160, 120] }
      ),
  });

  return cases;
}

function normalizeCell(v: string): string {
  return v.replace(/\s+/g, ' ').trim();
}

export async function runBenchmark() {
  const suite = buildBenchmarkSuite();
  let totalCells = 0;
  let exactCells = 0;
  let validWorkbooks = 0;
  const failures: string[] = [];
  const startAll = performance.now();

  for (const tc of suite) {
    const bytes = await tc.buildPdf();
    const file = new File([bytes], `${tc.id}.pdf`, { type: 'application/pdf' });
    const res = await extractTablesFromPdf(file, { conversionMode: 'no-ocr' });
    const actualRows = res.tables.flatMap((t) => t.rows);

    let caseTotal = 0;
    let caseExact = 0;
    for (let r = 0; r < tc.expectedRows.length; r++) {
      for (let c = 0; c < tc.expectedRows[r]!.length; c++) {
        caseTotal++;
        totalCells++;
        const exp = normalizeCell(tc.expectedRows[r]![c]!);
        const got = normalizeCell(actualRows[r]?.[c] ?? '');
        if (exp === got) {
          caseExact++;
          exactCells++;
        }
      }
    }

    try {
      const xlsx = exportTablesToSpreadsheet(res.tables, 'xlsx', `${tc.id}.pdf`, 'one-sheet');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsx.blob.arrayBuffer());
      if (wb.worksheets.length > 0) validWorkbooks++;
    } catch {
      // invalid or empty workbook
    }

    if (caseExact < caseTotal) {
      failures.push(`${tc.id} (${tc.category}): ${caseExact}/${caseTotal} cells`);
    }
  }

  const elapsedMs = Math.round(performance.now() - startAll);
  console.log(`\n=== PDF to Excel Benchmark v1 (${suite.length} documents) ===`);
  console.log(`Exact cell accuracy: ${exactCells}/${totalCells} (${((exactCells / totalCells) * 100).toFixed(1)}%)`);
  console.log(`Valid workbooks: ${validWorkbooks}/${suite.length}`);
  console.log(`Total time: ${elapsedMs}ms`);
  console.log(`Failures (${failures.length}):`);
  for (const f of failures) console.log(`  - ${f}`);

  // Run v2-hybrid benchmark
  let v2Total = 0;
  let v2Exact = 0;
  let v2Valid = 0;
  const v2Failures: string[] = [];
  const v2Start = performance.now();

  for (const tc of suite) {
    const bytes = await tc.buildPdf();
    const file = new File([bytes], `${tc.id}.pdf`, { type: 'application/pdf' });
    let res: Awaited<ReturnType<typeof extractCanonicalTablesFromPdf>>;
    try {
      res = await extractCanonicalTablesFromPdf(file, { conversionMode: 'no-ocr' });
    } catch (err) {
      v2Failures.push(`${tc.id} (${tc.category}): ERROR ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const actualRows = res.tables.flatMap((t) => t.rows);

    let caseTotal = 0;
    let caseExact = 0;
    for (let r = 0; r < tc.expectedRows.length; r++) {
      for (let c = 0; c < tc.expectedRows[r]!.length; c++) {
        caseTotal++;
        v2Total++;
        const exp = normalizeCell(tc.expectedRows[r]![c]!);
        const got = normalizeCell(actualRows[r]?.[c] ?? '');
        if (exp === got) {
          caseExact++;
          v2Exact++;
        }
      }
    }

    try {
      const xlsx = exportCanonicalTablesToSpreadsheet(res.tables, 'xlsx', `${tc.id}.pdf`, 'one-sheet');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsx.blob.arrayBuffer());
      if (wb.worksheets.length > 0) v2Valid++;
    } catch {
      // invalid workbook
    }

    if (caseExact < caseTotal) {
      v2Failures.push(`${tc.id} (${tc.category}): ${caseExact}/${caseTotal} cells`);
    }
  }

  const v2Elapsed = Math.round(performance.now() - v2Start);
  console.log(`\n=== PDF to Excel Benchmark v2-hybrid (${suite.length} documents) ===`);
  console.log(`Exact cell accuracy: ${v2Exact}/${v2Total} (${((v2Exact / v2Total) * 100).toFixed(1)}%)`);
  console.log(`Valid workbooks: ${v2Valid}/${suite.length}`);
  console.log(`Total time: ${v2Elapsed}ms`);
  console.log(`Failures (${v2Failures.length}):`);
  for (const f of v2Failures) console.log(`  - ${f}`);
}

runBenchmark();
