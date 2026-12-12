/**
 * KloudPDF — Client-Side PDF Table Extractor (PDF to Excel XLSX & CSV)
 * Uses PDF.js viewport-transformed coordinate clustering + graphical grid-line detection
 * + Tesseract.js OCR fallback for scanned tables + pure-TS synchronous OOXML output.
 */

import * as pdfjsLib from 'pdfjs-dist';
import { loadPdfDocument } from '../pdf/render';
import { runOcrOnPdf } from '../pdf/ocr';
import { inferBoundaries, placeCells, type TableGeometry, type TableSpan } from './tableGeometry';
import { readRules, columnRules } from './tableRules';
import { toBlob } from '../../utils/file';
import { writeSyncXlsxWorkbook, type SyncXlsxCell, type SyncXlsxSheet } from './ooxmlSyncWriter';

export type ExcelConversionMode = 'auto' | 'no-ocr' | 'ocr';
export type ExcelWorksheetLayout = 'multiple-sheets' | 'one-sheet';

export interface ExtractedPdfTable {
  id: string;
  pageNumber: number;
  title: string;
  rows: string[][];
  lowConfidenceRows: number[];
  source: 'vector-text' | 'ocr';
  geometry?: TableGeometry;
}

export interface PdfToExcelOptions {
  enableOcrFallback?: boolean;
  conversionMode?: ExcelConversionMode;
  worksheetLayout?: ExcelWorksheetLayout;
  ocrLanguage?: 'eng' | 'hin' | 'spa' | 'fra' | 'deu';
  pageNumbers?: number[];
  onProgress?: (current: number, total: number, status?: string) => void;
  signal?: AbortSignal;
}

export interface PdfToExcelExtractionResult {
  tables: ExtractedPdfTable[];
  warnings: string[];
  totalPagesScanned: number;
}

/**
 * Extracts tabular structures from PDF pages for preview and manual editing prior to XLSX/CSV export.
 */
export async function extractTablesFromPdf(
  file: File,
  options: PdfToExcelOptions = {}
): Promise<PdfToExcelExtractionResult> {
  const mode: ExcelConversionMode =
    options.conversionMode ?? (options.enableOcrFallback === false ? 'no-ocr' : 'auto');
  if (options.signal?.aborted) throw new Error('Extraction cancelled by user.');

  const buffer = await file.arrayBuffer();
  const pdfDoc = await loadPdfDocument(buffer);
  const totalPages = pdfDoc.numPages;

  const targetPages =
    options.pageNumbers && options.pageNumbers.length > 0
      ? options.pageNumbers.filter((p) => p >= 1 && p <= totalPages)
      : Array.from({ length: totalPages }, (_, i) => i + 1);

  const tables: ExtractedPdfTable[] = [];
  const warnings: string[] = [];

  try {
    for (let i = 0; i < targetPages.length; i++) {
      if (options.signal?.aborted) throw new Error('Extraction cancelled by user.');
      const pageNum = targetPages[i]!;
      options.onProgress?.(i + 1, targetPages.length, `Detecting tables on page ${pageNum}...`);

      const page = await pdfDoc.getPage(pageNum);
      const content = await page.getTextContent();
      const angles = [0, 0, 0, 0];
      for (const item of content.items) {
        if ('str' in item && item.str.trim()) {
          const direction = Math.round(Math.atan2(item.transform[1], item.transform[0]) / (Math.PI / 2));
          angles[(direction + 4) % 4]! += item.str.length;
        }
      }
      const rotation = mode === 'ocr' || !angles.some(Boolean) ? page.rotate
        : 90 * angles.indexOf(Math.max(...angles));
      const viewport = page.getViewport({ scale: 1, rotation });
      const { rules, images } = await readRules(page, viewport);

      const rawSpans: TableSpan[] = [];
      const previousCopies = new Map<string, TableSpan[]>();
      if (mode !== 'ocr') {
        for (const item of content.items as Array<{
          str?: string;
          transform?: number[];
          width?: number;
          height?: number;
        }>) {
          if (item && typeof item.str === 'string' && item.str.trim()) {
            const tx = item.transform || [1, 0, 0, 11, 0, 0];
            const vpTx = pdfjsLib.Util.transform(viewport.transform, tx);
            const fontSize = Math.max(
              6,
              Math.round(Math.hypot(vpTx[2] || 0, vpTx[3] || 0) || Math.hypot(vpTx[0] || 11, vpTx[1] || 0))
            );
            const x = vpTx[4] ?? 0;
            const y = vpTx[5] ?? 0;
            const width = Math.max(4, item.width || item.str.trim().length * fontSize * 0.52);
            const height = item.height && item.height > 0 ? item.height : fontSize;

            // Deduplicate faux-bold double-printed identical text at the same coordinates
            const text = item.str.trim();
            const copies = previousCopies.get(text) ?? [];
            if (!copies.some(prev => Math.abs(prev.x-x) <= 1.5 && Math.abs(prev.y-y) <= 1.5)) {
              const span = {
                str: text,
                x,
                y,
                width,
                height,
                fontSize,
              };
              copies.push(span);
              previousCopies.set(text, copies);
              rawSpans.push(span);
            }
          }
        }
      }

      const scannedAreas = images.filter(box => box.right - box.left > viewport.width * 0.2 &&
        box.bottom - box.top > 40 && !rawSpans.some(span => span.x > box.left && span.x < box.right &&
          span.y > box.top && span.y < box.bottom));
      const needsOcr = mode === 'ocr' || (mode === 'auto' && (!rawSpans.length || scannedAreas.length > 0));
      if (needsOcr) {
        options.onProgress?.(i + 1, targetPages.length, `Reading scanned content on page ${pageNum}…`);
        try {
          const result = await runOcrOnPdf(file, { language: options.ocrLanguage, pageNumbers: [pageNum],
            generateSearchablePdf: false, tableLayout: true, signal: options.signal });
          const hasNative = rawSpans.length > 0;
          const ocrViewport = page.getViewport({ scale: 1 });
          for (const word of result.pages[0]?.words ?? []) {
            const b = word.bbox;
            const points = [[b.x0,b.y0], [b.x1,b.y0], [b.x0,b.y1], [b.x1,b.y1]].map(([x,y]) => {
              const pdfPoint = ocrViewport.convertToPdfPoint(x!, y!);
              return viewport.convertToViewportPoint(pdfPoint[0]!, pdfPoint[1]!);
            });
            const xs = points.map(pt => pt[0]!), ys = points.map(pt => pt[1]!);
            const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
            if (hasNative && !scannedAreas.some(area => (left + right)/2 >= area.left &&
              (left + right)/2 <= area.right && (top + bottom)/2 >= area.top && (top + bottom)/2 <= area.bottom)) continue;
            if (word.text.trim()) rawSpans.push({ str: word.text.trim(), x: left, y: bottom,
              width: right-left, height: bottom-top, fontSize: bottom-top, confidence: word.confidence });
          }
        } catch {
          options.signal?.throwIfAborted();
          warnings.push(`Page ${pageNum}: OCR could not read the scanned content.`);
        }
      }

      if (!rawSpans.length) {
        warnings.push(mode === 'no-ocr' ? `Page ${pageNum}: no selectable text. Try OCR for scans.`
          : `Page ${pageNum}: no readable table detected.`);
        continue;
      }

      // Compute adaptive thresholds from font metrics
      const sortedFonts = rawSpans.map((s) => s.fontSize).sort((a, b) => a - b);
      const medianFont = sortedFonts[Math.floor(sortedFonts.length / 2)] || 10;
      const rowYTol = Math.max(2.5, medianFont * 0.42);
      const wordGapTol = Math.max(3, medianFont * 0.48);

      // Sort top-to-bottom, left-to-right
      rawSpans.sort((a, b) => a.y - b.y || a.x - b.x);

      const lines: TableSpan[][] = [];
      for (const s of rawSpans) {
        const last = lines[lines.length - 1];
        if (last && Math.abs(last[0]!.y - s.y) <= rowYTol) {
          last.push(s);
        } else {
          lines.push([s]);
        }
      }


      const maxRowGap = Math.max(24, medianFont * 3.8);

      let currentBlock: TableSpan[][] = [];
      let tableCounter = 1;

      const commitBlock = () => {
        if (currentBlock.length >= 2) {
          const spans = currentBlock.flat();
          const xs = columnRules(rules, spans[0]!.y, spans[spans.length-1]!.y,
            Math.min(...spans.map(s => s.x)), Math.max(...spans.map(s => s.x + s.width)));
          const geometry = { lines: currentBlock, boundaries: xs.length ? xs : inferBoundaries(currentBlock),
            pageWidth: viewport.width, rotation };
          const { rows, lowConfidenceRows } = placeCells(geometry);
          tables.push({
            id: `p${pageNum}_t${tableCounter}`,
            pageNumber: pageNum,
            title: `Page ${pageNum} - Table ${tableCounter}`,
            rows,
            lowConfidenceRows,
            geometry,
            source: spans.some(s => s.confidence !== undefined) ? 'ocr' : 'vector-text',
          });
          tableCounter++;
        }
        currentBlock = [];
      };

      for (let l = 0; l < lines.length; l++) {
        const line = lines[l]!.sort((a, b) => a.x - b.x);
        const mergedLine: TableSpan[] = [];
        for (const item of line) {
          const prev = mergedLine[mergedLine.length - 1];
          const gap = prev ? item.x - (prev.x + prev.width) : 0;
          if (prev && gap < Math.max(wordGapTol, item.fontSize * 0.48)) {
            if (item.confidence !== undefined) prev.confidence = Math.min(prev.confidence ?? 100, item.confidence);
            prev.str = `${prev.str} ${item.str}`;
            prev.width = Math.max(prev.width, item.x + item.width - prev.x);
          } else {
            mergedLine.push({ ...item });
          }
        }

        if (mergedLine.length >= 2) {
          if (currentBlock.length > 0) {
            const prevY = Math.max(...currentBlock[currentBlock.length - 1]!.map(s => s.y));
            if (Math.abs(mergedLine[0]!.y - prevY) > maxRowGap) {
              commitBlock();
            }
          }
          currentBlock.push(mergedLine);
        } else if (currentBlock.length > 0 && mergedLine.length === 1) {
          // Wrapped single-column continuation line inside an active table
          const prevRow = currentBlock[currentBlock.length - 1]!;
          const yDiff = Math.abs(mergedLine[0]!.y - Math.max(...prevRow.map(s => s.y)));
          if (yDiff <= medianFont * 1.8) {
            const contSpan = mergedLine[0]!;
            let bestIdx = 0;
            let bestDist = Infinity;
            for (let idx = 0; idx < prevRow.length; idx++) {
              const dist = Math.abs(prevRow[idx]!.x - contSpan.x);
              if (dist < bestDist) {
                bestDist = dist;
                bestIdx = idx;
              }
            }
            if (bestDist <= medianFont * 2.5) {
              prevRow[bestIdx] = {
                ...prevRow[bestIdx]!,
                y: contSpan.y,
                str: `${prevRow[bestIdx]!.str}\n${contSpan.str}`,
                width: Math.max(prevRow[bestIdx]!.width, contSpan.width),
              };
              continue;
            }
          }
          commitBlock();
        } else {
          commitBlock();
        }
      }
      commitBlock();

      if (tableCounter === 1) warnings.push(`Page ${pageNum}: no structured table detected.`);
      page.cleanup();
    }
  } finally {
    await pdfDoc.destroy();
  }

  return {
    tables,
    warnings,
    totalPagesScanned: targetPages.length,
  };
}

/**
 * Converts a raw cell string into a typed SheetJS cell (preserving leading zeros,
 * large IDs, financial precision, currency, percentages, and preventing formula injection).
 */
function toTypedExcelCell(raw: string): SyncXlsxCell {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { type: 's', value: '' };

  // Preserve leading zeros (e.g., "00123") and large account/ID numbers (>15 digits) as text
  if (/^0\d+$/.test(trimmed) || /^\d{15,}$/.test(trimmed)) {
    return { type: 's', value: trimmed, numFmt: '@' };
  }

  // Percentage (e.g., "18.5%", "-4.2%")
  const pctMatch = trimmed.match(/^([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?)%$/);
  if (pctMatch) {
    const num = Number(pctMatch[1]!.replace(/,/g, ''));
    if (Number.isFinite(num)) {
      return { type: 'n', value: num / 100, numFmt: '0.00%' };
    }
  }

  // Currency or accounting negative (e.g., "$1,250.50", "(250.00)", "₹45,000")
  const accounting = /^\(.*\)$/.test(trimmed);
  const amount = accounting ? trimmed.slice(1, -1).trim() : trimmed;
  const match = amount.match(/^([+-]?)\s*([$€£¥₹]?)\s*(\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?)$/);
  if (match) {
    const numeric = Number(match[3]!.replace(/,/g, ''));
    if (Number.isFinite(numeric)) {
      const symbol = match[2];
      const signed = accounting || match[1] === '-' ? -numeric : numeric;
      const numFmt = symbol ? `"${symbol}"#,##0.00` : /[.,]/.test(amount) ? '#,##0.00' : undefined;
      return { type: 'n', value: signed, numFmt };
    }
  }

  // Prevent spreadsheet formula injection on non-numeric strings
  const safeStr = /^[=+\-@]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return { type: 's', value: safeStr };
}

function buildTypedWorksheet(name: string, groups: string[][][]): SyncXlsxSheet {
  const rows = groups.flatMap((group, i) => (i ? [[], ...group] : group));
  const typedRows: (SyncXlsxCell | undefined)[][] = groups.flatMap((group, i) => {
    const identifiers = (group[0] ?? []).map((label) =>
      /^(?:roll(?:\s*(?:no\.?|number))?|ref(?:erence)?(?:\s*(?:no\.?|number))?|acct no|account (?:no|number)|hsn|gstin|sku|id)$/i.test(
        label.trim()
      )
    );
    const data = group.map((row) =>
      row.map((cell, c): SyncXlsxCell | undefined => {
        if (!cell.trim()) return undefined;
        if (identifiers[c] && /^\d+$/.test(cell.trim())) {
          return { type: 's', value: cell.trim(), numFmt: '@' };
        }
        return toTypedExcelCell(cell);
      })
    );
    return i ? [[], ...data] : data;
  });

  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const colWidths: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    let maxLen = 10;
    for (const r of rows) {
      const val = r[c] || '';
      const longestLine = val.split('\n').reduce((lm, line) => Math.max(lm, line.length), 0);
      maxLen = Math.max(maxLen, Math.min(48, longestLine + 3));
    }
    colWidths.push(maxLen);
  }

  return { name, rows: typedRows, colWidths };
}

function escapeCsvCellValue(val: string): string {
  const isNumeric = toTypedExcelCell(val).type === 'n';
  const safe = !isNumeric && /^[=+@\-\t\r]/.test(val.trimStart()) ? `'${val}` : val;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Exports inspected/edited tables to an Excel (.xlsx) or CSV (.csv) Blob synchronously (zero SheetJS).
 */
export function exportTablesToSpreadsheet(
  tables: ExtractedPdfTable[],
  format: 'xlsx' | 'csv',
  baseFilename: string,
  layout: ExcelWorksheetLayout = 'multiple-sheets'
): { blob: Blob; filename: string } {
  if (tables.length === 0) {
    throw new Error('No tables available to export.');
  }

  const cleanBase = baseFilename.replace(/\.[^/.]+$/, '');

  const groups: Array<{ title: string; rows: string[][] }> = [];
  let previous: ExtractedPdfTable | undefined;
  for (const table of tables) {
    if (!table.rows.length) continue;
    const header = table.rows[0]!;
    const oldHeader = previous?.rows[0];
    const positions = table.geometry,
      oldPositions = previous?.geometry;
    const headerSpans = positions?.lines[0] ?? [];
    const oldSpans = oldPositions?.lines[0] ?? [];
    const aligned =
      !positions ||
      !oldPositions ||
      (headerSpans.length === oldSpans.length &&
        headerSpans.every(
          (span, c) =>
            Math.abs(span.x / positions.pageWidth - oldSpans[c]!.x / oldPositions.pageWidth) < 0.025
        ));
    const continues =
      previous &&
      table.pageNumber === previous.pageNumber + 1 &&
      aligned &&
      header.some((value) => /\p{L}/u.test(value)) &&
      oldHeader?.length === header.length &&
      header.every((value, c) => value.trim().toLowerCase() === oldHeader[c]!.trim().toLowerCase());
    if (continues) groups[groups.length - 1]!.rows.push(...table.rows.slice(1));
    else groups.push({ title: table.title, rows: [...table.rows] });
    previous = table;
  }
  if (!groups.length) throw new Error('No tables available to export.');
  const combined = () => groups.flatMap((group, i) => (i ? [[], ...group.rows] : group.rows));
  if (format === 'csv') {
    const csv = combined()
      .map((row) => row.map((v) => escapeCsvCellValue(v)).join(','))
      .join('\r\n');
    return {
      blob: toBlob(new TextEncoder().encode(csv), 'text/csv;charset=utf-8'),
      filename: `${cleanBase}_tables.csv`,
    };
  }

  const sheets: SyncXlsxSheet[] = [];
  if (layout === 'one-sheet') {
    sheets.push(buildTypedWorksheet('Combined_Tables', groups.map((group) => group.rows)));
  } else {
    const used = new Set<string>();
    for (const group of groups) {
      const base = group.title.replace(/[\\/*?:[\]]/g, '').slice(0, 27) || 'Table';
      let name = base,
        n = 1;
      while (used.has(name.toLowerCase())) name = base.slice(0, 31 - String(n).length - 1) + '_' + n++;
      used.add(name.toLowerCase());
      sheets.push(buildTypedWorksheet(name, [group.rows]));
    }
  }

  const outBytes = writeSyncXlsxWorkbook(sheets);
  return {
    blob: toBlob(
      outBytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ),
    filename: `${cleanBase}_tables.xlsx`,
  };
}
