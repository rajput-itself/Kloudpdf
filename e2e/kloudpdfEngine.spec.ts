import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import ExcelJS from 'exceljs';
import { readDownloadBytes } from './helpers/pdfFixtures';

async function createTabularPdfBuffer(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 500]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);

  page.drawText('Account', { x: 50, y: 420, size: 10, font: bold });
  page.drawText('Description', { x: 180, y: 420, size: 10, font: bold });
  page.drawText('Amount', { x: 400, y: 420, size: 10, font: bold });

  page.drawText('000412', { x: 50, y: 392, size: 10, font: reg });
  page.drawText('Server License', { x: 180, y: 392, size: 10, font: reg });
  page.drawText('$1,250.50', { x: 400, y: 392, size: 10, font: reg });

  page.drawText('987654321012345678', { x: 50, y: 366, size: 10, font: reg });
  page.drawText('Cloud Backup', { x: 180, y: 366, size: 10, font: reg });
  page.drawText('450.00', { x: 400, y: 366, size: 10, font: reg });

  return Buffer.from(await pdf.save());
}

test.describe('KloudPDF Engine v3 Browser & Worker Verification', () => {
  test('Lazy-loads ExcelJS, processes tables via Web Worker with zero network uploads, and exports valid XLSX', async ({
    page,
  }) => {
    const requestedAssets: string[] = [];
    const unexpectedUploads: string[] = [];
    const workerUrls: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      requestedAssets.push(url);
      if (req.method() !== 'GET' && req.method() !== 'HEAD') {
        unexpectedUploads.push(`${req.method()} ${url}`);
      }
      const isLocalOrigin =
        url.startsWith('http://127.0.0.1') ||
        url.startsWith('http://localhost') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      const isStaticFontCdn =
        url.startsWith('https://fonts.googleapis.com/') ||
        url.startsWith('https://fonts.gstatic.com/');
      if (!isLocalOrigin && !isStaticFontCdn) {
        unexpectedUploads.push(`EXTERNAL: ${url}`);
      }
    });

    page.on('worker', (w) => {
      workerUrls.push(w.url());
    });

    await page.goto('/pdf-to-excel/');
    await expect(page.getByRole('heading', { name: /PDF to Excel/i }).first()).toBeVisible();

    // ExcelJS heavy chunk must NOT be requested on initial route load
    expect(requestedAssets.some((u) => u.includes('office-exceljs'))).toBe(false);

    const pdfBuf = await createTabularPdfBuffer();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'invoice-test.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuf,
    });

    // Live table preview populates using KloudPDF Engine v3
    await expect(page.getByRole('textbox', { name: 'Table 1 row 2 column 2' })).toHaveValue('Server License', { timeout: 15000 });
    await expect(page.getByRole('textbox', { name: 'Table 1 row 2 column 1' })).toHaveValue('000412');

    // Web Worker must have been created locally
    expect(workerUrls.some((u) => u.includes('kloudPdfWorker'))).toBe(true);

    // Export XLSX
    await page.getByRole('button', { name: /Export Spreadsheet/i }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Download/i }).first().click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('invoice-test_tables.xlsx');

    // Now lazy office-exceljs chunk was loaded strictly on export
    expect(requestedAssets.some((u) => u.includes('office-exceljs'))).toBe(true);
    // Strict zero backend uploads
    expect(unexpectedUploads).toEqual([]);

    const xlsxBytes = await readDownloadBytes(download);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes);
    const ws = wb.worksheets[0]!;
    expect(ws.getRow(2).getCell(1).value).toBe('000412');
    expect(ws.getRow(2).getCell(3).value).toBe(1250.5);
    expect(ws.getRow(3).getCell(1).value).toBe('987654321012345678');
  });
});
