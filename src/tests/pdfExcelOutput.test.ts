import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import ExcelJS from 'exceljs';
import { extractTablesFromPdf, exportTablesToSpreadsheet } from '../services/conversion/pdfToExcel';
import { editGeometryCell, placeCells } from '../services/conversion/tableGeometry';
import { checkTableRows } from '../services/conversion/tableChecks';

type Value = string | number | null;
interface Fixture { headers: string[]; printed: string[][]; values: Value[][] }
const cases: Record<string, Fixture> = {
  statement: {
    headers: ['Reference', 'Description', 'Debit', 'Credit', 'Balance'],
    printed: [['000127','Office supplies','500.00','','9,500.00'],['987654321012345678','Payment','','2,000.00','11,500.00']],
    values: [['000127','Office supplies',500,null,9500],['987654321012345678','Payment',null,2000,11500]],
  },
  invoice: {
    headers: ['HSN','Item','Taxable','CGST','SGST','Total'],
    printed: [['0901','Tea','1,00,000.00','9,000.00','9,000.00','1,18,000.00'],['0841','Part','100.00','9.00','9.00','118.00']],
    values: [['0901','Tea',100000,9000,9000,118000],['0841','Part',100,9,9,118]],
  },
  marksheet: {
    headers: ['Roll No','Student','Exam','Internal'],
    printed: [['001230','Asha','','0'],['900012345678901678','Ravi','52','25']],
    values: [['001230','Asha',null,0],['900012345678901678','Ravi',52,25]],
  },
};

for (const [name, fixture] of Object.entries(cases)) {
  for (let layout = 0; layout < 10; layout++) {
    test(name + ' layout ' + (layout+1) + ' preserves worksheet dimensions, values and types', async () => {
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const size = 8 + layout % 4;
      const xs = [30 + layout * 3];
      for (let c=0; c<fixture.headers.length; c++) xs.push(xs[c]! + (c === 0 ? 160 : 100) + layout);
      for (const record of fixture.printed) {
        const page = pdf.addPage([xs.at(-1)! + 40, 500]);
        if (layout > 6) page.setRotation(degrees(layout % 2 ? 270 : 90));
        [fixture.headers, record].forEach((row, r) => row.forEach((value, c) => {
          if (!value) return;
          const alignRight = layout % 2 && c > 1;
          const x = alignRight ? xs[c+1]! - 5 - font.widthOfTextAtSize(value, size) : xs[c]! + 5;
          page.drawText(value, { x, y: 416 - r*22, size, font });
        }));
        if (layout % 3 === 0) for (const x of xs) page.drawLine({ start: {x,y:430}, end: {x,y:382}, thickness: 1 });
      }
      const file = new File([await pdf.save()], name+'.pdf', {type:'application/pdf'});
      const {tables} = await extractTablesFromPdf(file, {conversionMode:'no-ocr'});
      assert.equal(tables.length, 2);
      for (const output of ['one-sheet','multiple-sheets'] as const) {
        const result = exportTablesToSpreadsheet(tables, 'xlsx', file.name, output);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await result.blob.arrayBuffer());
        assert.equal(wb.worksheets.length, 1);
        const sheet = wb.worksheets[0]!;
        const rows: Value[][] = [];
        for (let r = 1; r <= sheet.rowCount; r++) {
          const row = sheet.getRow(r);
          rows.push(
            Array.from({ length: sheet.columnCount }, (_, c) => {
              const v = row.getCell(c + 1).value;
              return v === undefined || v === '' ? null : (v as Value);
            })
          );
        }
        assert.deepEqual(rows, [fixture.headers, ...fixture.values]);
      }
    });
  }
}

test('manual divider and cell corrections reach XLSX; inconsistencies remain visible', async () => {
  const span = (str: string, x: number, y: number) => ({ str, x, y, width: 12, height:10, fontSize:10 });
  const source = { lines:[[span('ID',10,20),span('Cost',90,20)],[span('001',10,40),span('25',58,40)]],
    boundaries: [70], pageWidth: 140, rotation:0 };
  assert.deepEqual(placeCells(source).rows[1], ['001 25','']);
  const moved = {...source,boundaries:[50]};
  const geometry = editGeometryCell(moved,1,1,'₹1,23,456.78');
  const table = {id:'p1',title:'Summary',pageNumber:1,source:'vector-text' as const,geometry,...placeCells(geometry)};
  const { blob } = exportTablesToSpreadsheet([table], 'xlsx', 'review');
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(await blob.arrayBuffer());
  const sheet = wb2.getWorksheet('Summary')!;
  assert.equal(sheet.getCell('B2').value, 123456.78);
  assert.match(String(sheet.getCell('B2').numFmt ?? ''), /₹/);
  assert.equal(sheet.getCell('A2').value, '001');
  assert.equal(checkTableRows([['Debit','Credit','Balance'],['','','100'],['','10','120']]).has(2),true);
  assert.equal(checkTableRows([['Taxable','CGST','SGST','Total'],['100','9','9','118']]).size,0);
});

test('a page of ordinary prose produces a warning and no spreadsheet',async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('This page contains a paragraph.');
  const {tables,warnings} = await extractTablesFromPdf(new File([await pdf.save()],'prose.pdf'),{conversionMode:'no-ocr'});
  assert.equal(tables.length,0);
  assert.ok(warnings.length);
  assert.throws(()=>exportTablesToSpreadsheet(tables,'xlsx','prose'));
});
