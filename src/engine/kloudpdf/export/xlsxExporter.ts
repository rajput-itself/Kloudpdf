import type ExcelJS from 'exceljs';
import { toBlob } from '../../../utils/file';
import type { CanonicalTable, ExcelWorksheetLayout } from '../types';
import { isIdentifierColumnHeader, parseTypedCellValue, sanitizeFormulaString } from '../types/dataTypeRecognizer';
import { mergeMultiPageTables } from '../layout/tableReconstructor';

function sanitizeSheetName(rawTitle: string, usedNames: Set<string>): string {
  const clean = rawTitle.replace(/[\\/*?:[\]]/g, '').trim().slice(0, 27) || 'Table';
  let candidate = clean;
  let counter = 1;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = `_${counter++}`;
    candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function escapeCsvCell(raw: string): string {
  const parsed = parseTypedCellValue(raw);
  const safeVal =
    parsed.dataType === 'text' || parsed.dataType === 'identifier' || parsed.dataType === 'formula-escaped'
      ? sanitizeFormulaString(raw).value
      : raw;
  if (/[",\n\r]/.test(safeVal)) {
    return `"${safeVal.replace(/"/g, '""')}"`;
  }
  return safeVal;
}

function populateWorksheet(
  ws: ExcelJS.Worksheet,
  tables: CanonicalTable[],
  rowSpacing: number
): void {
  let rowOffset = 0;

  tables.forEach((tbl, tIdx) => {
    if (tIdx > 0) rowOffset += rowSpacing;
    if (tbl.rows.length === 0) return;

    const header = tbl.rows[0] ?? [];
    const idCols = header.map((h) => isIdentifierColumnHeader(h));
    const cellLookup = new Map<string, NonNullable<typeof tbl.cells>[number]>();
    for (const c of tbl.cells ?? []) {
      cellLookup.set(`${c.rowIndex}:${c.colIndex}`, c);
    }

    for (let r = 0; r < tbl.rows.length; r++) {
      const targetRowIdx = rowOffset + r + 1; // ExcelJS 1-based rows
      const rowData = tbl.rows[r]!;
      const excelRow = ws.getRow(targetRowIdx);
      let maxLines = 1;

      for (let c = 0; c < rowData.length; c++) {
        const targetColIdx = c + 1;
        const rawText = rowData[c] ?? '';
        const canonical = cellLookup.get(`${r}:${c}`);
        const isHeader = r < (tbl.headerRowCount ?? 1);
        const isEdited = canonical !== undefined && canonical.rawText !== rawText;
        const parsed =
          canonical && !isEdited
            ? {
                typedValue: canonical.typedValue,
                dataType: canonical.dataType,
                numFmt: canonical.formatting?.numFmt,
              }
            : parseTypedCellValue(rawText, !isHeader && Boolean(idCols[c]));

        const excelCell = excelRow.getCell(targetColIdx);
        excelCell.value = parsed.typedValue === null ? null : parsed.typedValue;

        if (parsed.numFmt) {
          excelCell.numFmt = parsed.numFmt;
        }

        const isBold = Boolean(isHeader || canonical?.formatting?.bold);
        const align =
          canonical?.formatting?.align ??
          (parsed.dataType === 'number' ||
          parsed.dataType === 'currency' ||
          parsed.dataType === 'percentage'
            ? 'right'
            : 'left');

        excelCell.font = {
          name: 'Calibri',
          size: 11,
          bold: isBold,
          color: { argb: isHeader ? 'FF111827' : 'FF1F2937' },
        };

        excelCell.alignment = {
          vertical: 'middle',
          horizontal: align,
          wrapText: rawText.includes('\n'),
        };

        const fillHex = canonical?.formatting?.bgColorHex;
        if (isHeader) {
          excelCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: fillHex && fillHex !== 'FFFFFF' ? `FF${fillHex}` : 'FFF3F4F6' },
          };
        } else if (fillHex && fillHex !== 'FFFFFF') {
          excelCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: `FF${fillHex}` },
          };
        }

        excelCell.border = {
          top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
          left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
          bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
          right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        };

        maxLines = Math.max(maxLines, rawText.split('\n').length);
      }

      excelRow.height = Math.max(19, maxLines * 15);
    }

    // Apply Excel merges
    for (const m of tbl.merges ?? []) {
      if (m.endRow > m.startRow || m.endCol > m.startCol) {
        try {
          ws.mergeCells(
            rowOffset + m.startRow + 1,
            m.startCol + 1,
            rowOffset + m.endRow + 1,
            m.endCol + 1
          );
        } catch {
          // Skip invalid overlapping merge ranges conservatively
        }
      }
    }

    rowOffset += tbl.rows.length;
  });

  // Auto-fit column widths conservatively across all written rows (accounting for bold headers and formatted numbers)
  const colWidths = new Map<number, number>();
  for (const tbl of tables) {
    const hdrRows = tbl.headerRowCount ?? 1;
    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r]!;
      for (let c = 0; c < row.length; c++) {
        const val = row[c] || '';
        const longestLine = val
          .split('\n')
          .reduce((m, part) => Math.max(m, part.length), 0);
        const extraPad = r < hdrRows ? 6 : 5;
        const cur = colWidths.get(c + 1) ?? 10;
        colWidths.set(c + 1, Math.max(cur, Math.min(55, longestLine + extraPad)));
      }
    }
  }
  for (const [colIdx, width] of colWidths.entries()) {
    ws.getColumn(colIdx).width = width;
  }

  // Freeze header row and enable AutoFilter on single-table sheets for better Excel usability
  if (tables.length === 1) {
    const tbl = tables[0]!;
    const hdrRows = Math.max(1, tbl.headerRowCount ?? 1);
    const colCount = tbl.rows[0]?.length ?? 0;
    if (tbl.rows.length > hdrRows && colCount > 0) {
      ws.views = [{ state: 'frozen', ySplit: hdrRows }];
      if ((tbl.merges?.length ?? 0) === 0 && hdrRows === 1) {
        ws.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: tbl.rows.length, column: colCount },
        };
      }
    }
  }
}

/**
 * Exports CanonicalTables to valid styled XLSX (via lazy-loaded ExcelJS) or RFC 4180 CSV.
 */
export async function exportCanonicalWorkbook(
  tables: CanonicalTable[],
  format: 'xlsx' | 'csv',
  baseFilename: string,
  layout: ExcelWorksheetLayout = 'multiple-sheets'
): Promise<{ blob: Blob; filename: string }> {
  const nonEmpty = tables.filter((t) => t.rows.length > 0);
  if (nonEmpty.length === 0) {
    throw new Error('No tables available to export.');
  }

  const mergedGroups = mergeMultiPageTables(nonEmpty);
  const cleanBase = baseFilename.replace(/\.[^/.]+$/, '') || 'document';

  if (format === 'csv') {
    const csvLines: string[] = [];
    mergedGroups.forEach((grp, idx) => {
      if (idx > 0) csvLines.push('');
      for (const row of grp.rows) {
        csvLines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
      }
    });
    // Prepend UTF-8 BOM so Excel opens Unicode currencies and multilingual OCR text without mojibake
    const csvBytes = new TextEncoder().encode('\uFEFF' + csvLines.join('\n'));
    return {
      blob: toBlob(csvBytes, 'text/csv;charset=utf-8'),
      filename: `${cleanBase}_tables.csv`,
    };
  }

  // Lazy-load ExcelJS only on XLSX generation
  const excelMod = await import('exceljs');
  const ExcelJSCtor = ((excelMod as { default?: typeof ExcelJS }).default ?? excelMod) as typeof ExcelJS;
  const workbook = new ExcelJSCtor.Workbook();
  workbook.creator = 'KloudPDF';
  workbook.created = new Date();

  if (layout === 'one-sheet') {
    const ws = workbook.addWorksheet('Combined_Tables');
    populateWorksheet(ws, mergedGroups, 1);
  } else {
    const usedNames = new Set<string>();
    for (const grp of mergedGroups) {
      const sheetName = sanitizeSheetName(grp.title, usedNames);
      const ws = workbook.addWorksheet(sheetName);
      populateWorksheet(ws, [grp], 0);
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    blob: toBlob(
      new Uint8Array(buffer as ArrayBuffer),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ),
    filename: `${cleanBase}_tables.xlsx`,
  };
}
