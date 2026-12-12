import { PDFDocument, PageSizes } from 'pdf-lib';
import { toBlob } from '../../utils/file';
import { escapeHtml, sanitizeHtmlStrict } from '../../utils/fileSecurity';
import { appendCanvasSlicesToPdf, captureOffscreenDom } from './domToPdfPipeline';

const MAX_PARSED_ROWS_PER_SHEET = 10000;
const MAX_PARSED_COLS_PER_ROW = 256;
const MAX_LEGACY_XLS_BYTES = 25 * 1024 * 1024;

export interface ParsedSheet {
  name: string;
  rows: string[][];
}

export interface ParsedWorkbook {
  sheetNames: string[];
  sheets: Record<string, ParsedSheet>;
}

export interface ExcelWorkbookInfo {
  sheetNames: string[];
  workbook: ParsedWorkbook;
}

export interface ExcelToPdfOptions {
  sheetNames?: string[]; // Specific sheets to include (defaults to all or first)
  orientation?: 'portrait' | 'landscape';
  pageSize?: 'a4' | 'letter';
  fitToWidth?: boolean;
  onProgress?: (current: number, total: number) => void;
  signal?: AbortSignal;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      if (row.length < MAX_PARSED_COLS_PER_ROW) row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (row.length < MAX_PARSED_COLS_PER_ROW) row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length >= MAX_PARSED_ROWS_PER_SHEET) break;
    } else {
      field += ch;
    }
  }

  if ((field.length > 0 || row.length > 0) && rows.length < MAX_PARSED_ROWS_PER_SHEET) {
    if (row.length < MAX_PARSED_COLS_PER_ROW) row.push(field);
    rows.push(row);
  }
  return rows;
}

function formatExcelJsCellValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) return formatExcelJsCellValue(obj.result);
    if ('text' in obj && typeof obj.text === 'string') return obj.text;
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''))
        .join('');
    }
    if ('hyperlink' in obj && typeof obj.hyperlink === 'string') {
      return typeof obj.text === 'string' ? obj.text : obj.hyperlink;
    }
  }
  return String(raw);
}

/**
 * Parses an Excel (.xlsx via lazy ExcelJS, legacy .xls via bounded SheetJS fallback) or CSV file
 * and returns sheet names + sanitized row matrices without invoking CVE-2023-30533/CVE-2024-22363 paths for .xlsx/.csv.
 */
export async function parseExcelWorkbook(file: File): Promise<ExcelWorkbookInfo> {
  const lower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  const sheets: Record<string, ParsedSheet> = Object.create(null) as Record<string, ParsedSheet>;
  const sheetNames: string[] = [];

  if (lower.endsWith('.csv')) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    const name = file.name.replace(/\.csv$/i, '').slice(0, 31) || 'Sheet1';
    sheetNames.push(name);
    sheets[name] = { name, rows: parseCsvRows(text) };
    return { sheetNames, workbook: { sheetNames, sheets } };
  }

  if (lower.endsWith('.xlsx')) {
    const excelJsMod = await import('exceljs');
    const ExcelJS = (excelJsMod.default ?? excelJsMod) as typeof import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    for (const ws of wb.worksheets) {
      const safeName = String(ws.name || `Sheet${sheetNames.length + 1}`).slice(0, 64);
      if (safeName === '__proto__' || safeName === 'constructor' || safeName === 'prototype') continue;
      const rows: string[][] = [];
      const rowLimit = Math.min(ws.rowCount || 0, MAX_PARSED_ROWS_PER_SHEET);
      for (let r = 1; r <= rowLimit; r++) {
        const wsRow = ws.getRow(r);
        const colLimit = Math.min(ws.columnCount || wsRow.cellCount || 0, MAX_PARSED_COLS_PER_ROW);
        const rowArr: string[] = [];
        let hasAnyValue = false;
        for (let c = 1; c <= colLimit; c++) {
          const val = formatExcelJsCellValue(wsRow.getCell(c).value);
          if (val !== '') hasAnyValue = true;
          rowArr.push(val);
        }
        if (hasAnyValue || rows.length > 0) {
          rows.push(rowArr);
        }
      }
      sheetNames.push(safeName);
      sheets[safeName] = { name: safeName, rows };
    }

    return { sheetNames, workbook: { sheetNames, sheets } };
  }

  // Legacy binary .xls fallback only: strictly bounded to reduce DoS / ReDoS / prototype-pollution exposure
  if (buffer.byteLength > MAX_LEGACY_XLS_BYTES) {
    throw new Error('Legacy .xls file exceeds the 25 MB client safety limit. Please save as .xlsx first.');
  }
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, {
    type: 'array',
    cellDates: true,
    bookVBA: false,
    sheetRows: MAX_PARSED_ROWS_PER_SHEET,
  });

  for (const rawName of wb.SheetNames) {
    if (rawName === '__proto__' || rawName === 'constructor' || rawName === 'prototype') continue;
    const sheet = wb.Sheets[rawName];
    if (!sheet) continue;
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    const rows = rawMatrix.slice(0, MAX_PARSED_ROWS_PER_SHEET).map((row) =>
      Array.isArray(row)
        ? row.slice(0, MAX_PARSED_COLS_PER_ROW).map((cell) => formatExcelJsCellValue(cell))
        : []
    );
    sheetNames.push(rawName);
    sheets[rawName] = { name: rawName, rows };
  }

  return { sheetNames, workbook: { sheetNames, sheets } };
}

/**
 * Extracts a stylized, XSS-sanitized HTML table for a given sheet name.
 */
export function getSheetHtmlTable(
  workbook: ParsedWorkbook,
  sheetName: string,
  fitToWidth: boolean = true
): string {
  const sheet = Object.prototype.hasOwnProperty.call(workbook.sheets, sheetName)
    ? workbook.sheets[sheetName]
    : undefined;
  if (!sheet || sheet.rows.length === 0) return '<p>No data found in worksheet.</p>';

  const tableRowsHtml = sheet.rows
    .map((row, rIdx) => {
      const tag = rIdx === 0 ? 'th' : 'td';
      const cells = row
        .map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`)
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const safeTableHtml = sanitizeHtmlStrict(`<table><tbody>${tableRowsHtml}</tbody></table>`);
  const safeSheetTitle = escapeHtml(sheetName);

  // Inject responsive, professional table styling
  const styledHtml = `
    <div class="excel-sheet-render" style="width: ${fitToWidth ? '100%' : 'auto'}; box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <h3 style="font-size: 16px; font-weight: 600; color: #1a73e8; margin-bottom: 12px; padding-bottom: 6px; border-bottom: 2px solid #e8eaed;">
        ${safeSheetTitle}
      </h3>
      <div style="width: 100%; overflow-x: auto;">
        ${safeTableHtml}
      </div>
    </div>
  `;

  return styledHtml;
}

/**
 * Converts selected Excel worksheets into a multi-page PDF document client-side.
 */
export async function convertExcelToPdf(
  file: File,
  options: ExcelToPdfOptions = {}
): Promise<Blob> {
  const orientation = options.orientation ?? 'landscape';
  const pageSize = options.pageSize ?? 'a4';
  const fitToWidth = options.fitToWidth ?? true;

  const { workbook, sheetNames } = await parseExcelWorkbook(file);
  const targetSheets = options.sheetNames && options.sheetNames.length > 0
    ? options.sheetNames
    : sheetNames;

  if (targetSheets.length === 0) {
    throw new Error('No worksheets selected for conversion.');
  }

  // Base dimensions
  const dims = pageSize === 'letter' ? PageSizes.Letter : PageSizes.A4;
  const pageWidth = orientation === 'portrait' ? dims[0] : dims[1];
  const pageHeight = orientation === 'portrait' ? dims[1] : dims[0];
  const margin = 20;

  const pdfDoc = await PDFDocument.create();

  for (let sIdx = 0; sIdx < targetSheets.length; sIdx++) {
    if (options.signal?.aborted) throw new Error('Conversion cancelled by user.');
    const sheetName = targetSheets[sIdx]!;
    options.onProgress?.(sIdx + 1, targetSheets.length);

    const sheetHtml = getSheetHtmlTable(workbook, sheetName, fitToWidth);
    const canvas = await captureOffscreenDom(
      {
        widthPx: orientation === 'portrait' ? 794 : 1123,
        padding: '24px',
        scale: 1.8,
      },
      (container) => {
        container.innerHTML = sheetHtml;

        const table = container.querySelector('table');
        if (table) {
          table.style.width = fitToWidth ? '100%' : 'auto';
          table.style.borderCollapse = 'collapse';
          table.style.fontSize = '12px';
          table.style.color = '#202124';

          const cells = table.querySelectorAll<HTMLElement>('td, th');
          cells.forEach((cell) => {
            cell.style.border = '1px solid #dadce0';
            cell.style.padding = '6px 8px';
            cell.style.textAlign = 'left';
            cell.style.wordBreak = 'break-word';
          });

          const headerRow = table.querySelector('tr');
          if (headerRow) {
            headerRow.style.backgroundColor = '#f1f3f4';
            headerRow.style.fontWeight = '600';
          }
        }
      }
    );

    await appendCanvasSlicesToPdf(pdfDoc, canvas, {
      pageWidth,
      pageHeight,
      margin,
      jpegQuality: 0.95,
      signal: options.signal,
    });
  }

  const pdfBytes = await pdfDoc.save();
  return toBlob(pdfBytes, 'application/pdf');
}
