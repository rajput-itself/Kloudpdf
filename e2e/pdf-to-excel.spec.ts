import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import ExcelJS from 'exceljs';
import { readDownloadBytes } from './helpers/pdfFixtures';

test('review a table, correct a reference, and download the corrected workbook', async ({ page }) => {
  const doc = await PDFDocument.create();
  const pdfPage = doc.addPage([450, 420]);
  const rows = [['Reference','Debit','Credit'],['000127','','125.00'],['000128','80.00','']];
  rows.forEach((row,r) => row.forEach((value,c) => {
    if (value) pdfPage.drawText(value,{x:40+c*120,y:330-r*24,size:12});
  }));
  const submissions: string[] = [];
  page.on('request', req => { if (['POST','PUT','PATCH'].includes(req.method())) submissions.push(req.url()); });
  await page.goto('/pdf-to-excel/');
  await page.locator('input[type=file]').first().setInputFiles({
    name:'sample.pdf', mimeType:'application/pdf', buffer:Buffer.from(await doc.save()),
  });
  await expect(page.getByLabel('Table 1 row 2 column 2',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Review source and column boundaries'}).click();
  await page.getByRole('slider',{name:'Column boundary 1',exact:true}).press('ArrowRight');
  await page.getByLabel('Table 1 row 2 column 1',{exact:true}).fill('000129');
  await page.getByRole('button',{name:'Export Spreadsheet'}).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'Download Excel workbook'}).click();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await readDownloadBytes(await download));
  const sheet = wb.worksheets[0]!;
  const extractedRows: (string | number | null)[][] = [];
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    extractedRows.push(
      Array.from({ length: sheet.columnCount }, (_, c) => {
        const v = row.getCell(c + 1).value;
        return v === undefined || v === '' ? null : (v as string | number | null);
      })
    );
  }
  expect(extractedRows).toEqual([
    rows[0],['000129',null,125],['000128',80,null],
  ]);
  expect(submissions).toEqual([]);
});
