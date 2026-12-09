/**
 * @module pdfToExcelV2
 * @description Isolated Hybrid Document Intelligence Engine (v2) for PDF to Excel.
 * Separates PDF extraction into a Canonical Table Data Model before XLSX/CSV generation.
 */

import * as pdfjsLib from 'pdfjs-dist';
import * as XLSX from 'xlsx';
import { runOcrOnPdf } from '../pdf/ocr';
import type { ExtractedPdfTable } from './pdfToExcel';

export type CanonicalDataType =
  | 'text'
  | 'number'
  | 'currency'
  | 'percentage'
  | 'date'
  | 'formula-escaped';

export interface CanonicalCell {
  rowIndex: number;
  colIndex: number;
  rowSpan: number;
  colSpan: number;
  bbox: { x: number; y: number; width: number; height: number };
  rawText: string;
  dataType: CanonicalDataType;
  confidence: number;
  provenance: 'pdf-text' | 'pdf-grid' | 'ocr';
}

export interface CanonicalTable {
  id: string;
  pageNumber: number;
  title: string;
  bbox: { x: number; y: number; width: number; height: number };
  rowCount: number;
  colCount: number;
  cells: CanonicalCell[];
  rows: string[][];
  merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>;
  lowConfidenceRows: number[];
  provenance: 'pdf-text' | 'pdf-grid' | 'ocr';
}

export interface CanonicalExtractionResult {
  tables: CanonicalTable[];
  warnings: string[];
  engineVersion: 'v2-hybrid';
}

interface PositionedSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rightX: number;
}

function inferDataType(raw: string): CanonicalDataType {
  const s = raw.trim();
  if (!s) return 'text';
  if (/^[=+\-@\t\r]/.test(s)) return 'formula-escaped';
  if (/^0\d+$/.test(s)) return 'text';
  if (/^\d{15,}$/.test(s)) return 'text';
  if (/^-?\d+(\.\d+)?%$/.test(s)) return 'percentage';
  if (/^[$€£¥₹]|^\(?[$€£¥₹]?\d{1,3}(,\d{3})*(\.\d+)?\)?$/.test(s)) {
    if (/[($€£¥₹]/.test(s)) return 'currency';
    if (/^-?\d+(\.\d+)?$/.test(s.replace(/,/g, ''))) return 'number';
  }
  if (/^-?\d+(\.\d+)?$/.test(s)) return 'number';
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(s)) return 'date';
  return 'text';
}

function toTypedCell(raw: string): XLSX.CellObject {
  const trimmed = raw.trim();
  if (!trimmed) return { t: 's', v: '' };

  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return { t: 's', v: `'${trimmed}` };
  }
  if (/^0\d+$/.test(trimmed) || /^\d{15,}$/.test(trimmed)) {
    return { t: 's', v: trimmed };
  }
  const pctMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)%$/);
  if (pctMatch) {
    const num = Number(pctMatch[1]) / 100;
    if (Number.isFinite(num)) return { t: 'n', v: num, z: '0.00%' };
  }
  const isParenNeg = /^\(.*\)$/.test(trimmed);
  const cleaned = trimmed.replace(/[(),$\s€£¥₹]/g, '');
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
    let num = Number(cleaned);
    if (isParenNeg && num > 0) num = -num;
    if (Number.isFinite(num)) {
      const hasCurrency = /[$€£¥₹]/.test(trimmed);
      return { t: 'n', v: num, z: hasCurrency ? '#,##0.00' : undefined };
    }
  }
  return { t: 's', v: raw };
}

function extractSpansWithOrientation(
  items: any[],
  viewport: pdfjsLib.PageViewport
): { spans: PositionedSpan[]; medianFontSize: number } {
  const rawTransformed: Array<{
    str: string;
    x: number;
    y: number;
    w: number;
    h: number;
    vx: number;
    vy: number;
  }> = [];

  for (const item of items) {
    if (!('str' in item) || !item.str || !item.str.trim()) continue;
    const tx = item.transform as number[];
    const m = pdfjsLib.Util.transform(viewport.transform, tx);
    const h = Math.max(6, Math.hypot(m[2], m[3]) || item.height || 10);
    const w = Math.max(2, (item.width || 0) * viewport.scale);
    rawTransformed.push({
      str: item.str,
      x: m[4],
      y: m[5],
      w,
      h,
      vx: m[0],
      vy: m[1],
    });
  }

  // Detect if text is rotated 90/270 deg relative to viewport
  let verticalCount = 0;
  for (const r of rawTransformed) {
    if (Math.abs(r.vy) > Math.abs(r.vx)) verticalCount++;
  }
  const isRotatedText = verticalCount > rawTransformed.length / 2;

  const spans: PositionedSpan[] = rawTransformed.map((r) => {
    const x = isRotatedText ? r.y : r.x;
    const y = isRotatedText ? r.x : r.y;
    return {
      str: r.str,
      x,
      y,
      width: r.w,
      height: r.h,
      rightX: x + r.w,
    };
  });

  // Deduplicate faux-bold overlapping spans
  const deduped: PositionedSpan[] = [];
  for (const sp of spans) {
    const dup = deduped.some(
      (d) =>
        d.str === sp.str &&
        Math.abs(d.x - sp.x) < 1.5 &&
        Math.abs(d.y - sp.y) < 1.5
    );
    if (!dup) deduped.push(sp);
  }

  const heights = deduped.map((s) => s.height).sort((a, b) => a - b);
  const medianFontSize = heights.length > 0 ? heights[Math.floor(heights.length / 2)]! : 10;
  return { spans: deduped, medianFontSize };
}

export async function extractCanonicalTablesFromPdf(
  file: File,
  options?: {
    conversionMode?: 'auto' | 'no-ocr' | 'ocr';
    enableOcrFallback?: boolean;
    ocrLanguage?: string;
    onProgress?: (current: number, total: number, status?: string) => void;
  }
): Promise<CanonicalExtractionResult> {
  const mode = options?.conversionMode ?? (options?.enableOcrFallback === false ? 'no-ocr' : 'auto');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const totalPages = pdf.numPages;
  const tables: CanonicalTable[] = [];
  const warnings: string[] = [];

  for (let p = 1; p <= totalPages; p++) {
    options?.onProgress?.(p, totalPages, `Extracting page ${p} of ${totalPages}...`);
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const { spans, medianFontSize } = extractSpansWithOrientation(textContent.items as any[], viewport);

    if (spans.length === 0 && mode !== 'no-ocr') {
      // Scanned fallback via OCR
      try {
        const ocrRes = await runOcrOnPdf(file, { language: (options?.ocrLanguage || 'eng') as any });
        const pageText = ocrRes.pages[p - 1]?.text ?? '';
        const lines = pageText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => l.split(/\s{2,}|\t/).map((c) => c.trim()));
        if (lines.length >= 2) {
          const colCount = Math.max(...lines.map((r) => r.length));
          const rows = lines.map((r) => {
            const padded = [...r];
            while (padded.length < colCount) padded.push('');
            return padded;
          });
          tables.push({
            id: `p${p}_ocr`,
            pageNumber: p,
            title: `Page ${p} (OCR)`,
            bbox: { x: 0, y: 0, width: viewport.width, height: viewport.height },
            rowCount: rows.length,
            colCount,
            cells: [],
            rows,
            merges: [],
            lowConfidenceRows: [],
            provenance: 'ocr',
          });
        }
      } catch {
        warnings.push(`Page ${p}: OCR unavailable in current environment.`);
      }
      continue;
    }

    if (spans.length === 0) {
      warnings.push(`Page ${p}: No selectable text found.`);
      continue;
    }

    // Group spans into visual rows using adaptive Y tolerance
    const rowYTol = Math.max(3, medianFontSize * 0.45);
    const sorted = [...spans].sort((a, b) => a.y - b.y || a.x - b.x);
    const rawLines: PositionedSpan[][] = [];
    for (const sp of sorted) {
      const last = rawLines[rawLines.length - 1];
      if (last && Math.abs(sp.y - last[0]!.y) <= rowYTol) {
        last.push(sp);
      } else {
        rawLines.push([sp]);
      }
    }

    // Merge adjacent words within the same cell
    const wordGapTol = Math.max(6, medianFontSize * 0.85);
    const mergedLines: PositionedSpan[][] = rawLines.map((line) => {
      const byX = [...line].sort((a, b) => a.x - b.x);
      const out: PositionedSpan[] = [];
      for (const sp of byX) {
        const prev = out[out.length - 1];
        if (prev && sp.x - prev.rightX <= wordGapTol) {
          prev.str = `${prev.str} ${sp.str}`.replace(/\s+/g, ' ').trim();
          prev.rightX = Math.max(prev.rightX, sp.rightX);
          prev.width = prev.rightX - prev.x;
        } else {
          out.push({ ...sp });
        }
      }
      return out;
    });

    // Segment into table blocks (2+ column lines, or single-line continuation of previous row)
    const maxRowGap = Math.max(24, medianFontSize * 2.8);
    const wrappedGap = Math.max(16, medianFontSize * 1.9);
    const blocks: PositionedSpan[][][] = [];
    let currentBlock: PositionedSpan[][] = [];

    for (const line of mergedLines) {
      if (line.length >= 2) {
        if (
          currentBlock.length > 0 &&
          line[0]!.y - currentBlock[currentBlock.length - 1]![0]!.y > maxRowGap
        ) {
          blocks.push(currentBlock);
          currentBlock = [];
        }
        currentBlock.push(line);
      } else if (
        line.length === 1 &&
        currentBlock.length > 0 &&
        line[0]!.y - currentBlock[currentBlock.length - 1]![0]!.y <= wrappedGap
      ) {
        // Wrapped continuation line
        currentBlock.push(line);
      } else if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
    }
    if (currentBlock.length > 0) blocks.push(currentBlock);

    for (let bi = 0; bi < blocks.length; bi++) {
      const block = blocks[bi]!;
      const multiColLines = block.filter((l) => l.length >= 2);
      if (multiColLines.length < 2) continue;

      // Infer column centers from modal multi-column lines
      const colCounts = multiColLines.map((l) => l.length);
      const maxCols = Math.max(...colCounts);
      const modalLines = multiColLines.filter((l) => l.length === maxCols);
      const refLines = modalLines.length > 0 ? modalLines : multiColLines;

      const colCenters: number[] = [];
      for (let c = 0; c < maxCols; c++) {
        const xs = refLines
          .map((l) => l[c]?.x)
          .filter((v): v is number => v !== undefined)
          .sort((a, b) => a - b);
        if (xs.length > 0) colCenters.push(xs[Math.floor(xs.length / 2)]!);
      }
      if (colCenters.length < 2) continue;

      const gridRows: string[][] = [];
      const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];

      for (const line of block) {
        if (line.length === 1 && gridRows.length > 0) {
          // Attach wrapped continuation to nearest column in previous row
          const item = line[0]!;
          let bestCol = 0;
          let bestDist = Infinity;
          for (let c = 0; c < colCenters.length; c++) {
            const dist = Math.abs(item.x - colCenters[c]!);
            if (dist < bestDist) {
              bestDist = dist;
              bestCol = c;
            }
          }
          const prevRow = gridRows[gridRows.length - 1]!;
          prevRow[bestCol] = prevRow[bestCol]
            ? `${prevRow[bestCol]}\n${item.str}`
            : item.str;
          continue;
        }

        const row = new Array<string>(colCenters.length).fill('');
        for (const item of line) {
          let bestCol = 0;
          let bestDist = Infinity;
          for (let c = 0; c < colCenters.length; c++) {
            const dist = Math.abs(item.x - colCenters[c]!);
            if (dist < bestDist) {
              bestDist = dist;
              bestCol = c;
            }
          }
          row[bestCol] = row[bestCol] ? `${row[bestCol]} ${item.str}` : item.str;
        }
        gridRows.push(row);
      }

      const cells: CanonicalCell[] = [];
      for (let r = 0; r < gridRows.length; r++) {
        for (let c = 0; c < colCenters.length; c++) {
          const rawText = gridRows[r]![c] ?? '';
          cells.push({
            rowIndex: r,
            colIndex: c,
            rowSpan: 1,
            colSpan: 1,
            bbox: { x: colCenters[c]!, y: 0, width: 80, height: medianFontSize },
            rawText,
            dataType: inferDataType(rawText),
            confidence: 0.95,
            provenance: 'pdf-text',
          });
        }
      }

      tables.push({
        id: `p${p}_t${bi + 1}`,
        pageNumber: p,
        title: `Page ${p} Table ${bi + 1}`,
        bbox: { x: 0, y: 0, width: viewport.width, height: viewport.height },
        rowCount: gridRows.length,
        colCount: colCenters.length,
        cells,
        rows: gridRows,
        merges,
        lowConfidenceRows: [],
        provenance: 'pdf-text',
      });
    }
  }

  return { tables, warnings, engineVersion: 'v2-hybrid' };
}

export function exportCanonicalTablesToSpreadsheet(
  tables: CanonicalTable[] | ExtractedPdfTable[],
  format: 'xlsx' | 'csv',
  baseName: string,
  layout: 'multiple-sheets' | 'one-sheet' = 'multiple-sheets'
): { blob: Blob; filename: string } {
  const cleanBase = baseName.replace(/\.pdf$/i, '') || 'document';

  if (format === 'csv') {
    const csvRows = tables.flatMap((t) => t.rows);
    const csv = csvRows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    return {
      blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      filename: `${cleanBase}_tables.csv`,
    };
  }

  const wb = XLSX.utils.book_new();
  if (tables.length === 0) {
    const ws = XLSX.utils.aoa_to_sheet([['No extractable tables found.']]);
    XLSX.utils.book_append_sheet(wb, ws, 'Notice');
  } else if (layout === 'one-sheet') {
    const combined: string[][] = [];
    let lastHeader: string | null = null;
    for (const tbl of tables) {
      if (tbl.rows.length === 0) continue;
      const hdr = tbl.rows[0]!.join('|');
      const startRow = lastHeader && hdr === lastHeader ? 1 : 0;
      lastHeader = hdr;
      for (let r = startRow; r < tbl.rows.length; r++) {
        combined.push(tbl.rows[r]!);
      }
    }
    const ws: XLSX.WorkSheet = {};
    let maxCols = 0;
    for (let r = 0; r < combined.length; r++) {
      maxCols = Math.max(maxCols, combined[r]!.length);
      for (let c = 0; c < combined[r]!.length; c++) {
        ws[XLSX.utils.encode_cell({ r, c })] = toTypedCell(combined[r]![c] ?? '');
      }
    }
    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(0, combined.length - 1), c: Math.max(0, maxCols - 1) },
    });
    XLSX.utils.book_append_sheet(wb, ws, 'Combined');
  } else {
    tables.forEach((tbl, idx) => {
      const ws: XLSX.WorkSheet = {};
      let maxCols = 0;
      for (let r = 0; r < tbl.rows.length; r++) {
        maxCols = Math.max(maxCols, tbl.rows[r]!.length);
        for (let c = 0; c < tbl.rows[r]!.length; c++) {
          ws[XLSX.utils.encode_cell({ r, c })] = toTypedCell(tbl.rows[r]![c] ?? '');
        }
      }
      ws['!ref'] = XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: Math.max(0, tbl.rows.length - 1), c: Math.max(0, maxCols - 1) },
      });
      XLSX.utils.book_append_sheet(wb, ws, `Table_${idx + 1}`.slice(0, 31));
    });
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return {
    blob: new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename: `${cleanBase}_tables.xlsx`,
  };
}
