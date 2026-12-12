import type {
  CanonicalCell,
  CanonicalTable,
  FilledRect,
  HorizontalRule,
  MergeRange,
  RawTextSpan,
  VerticalRule,
} from '../types';
import { isIdentifierColumnHeader, parseTypedCellValue } from '../types/dataTypeRecognizer';
import type { DetectedTableCandidate } from './tableDetector';

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function inferBorderlessBoundaries(lines: RawTextSpan[][]): number[] {
  const multi = lines.filter((l) => l.length >= 2);
  if (multi.length === 0) return [];
  const maxCols = Math.max(...multi.map((l) => l.length));
  const dense = multi.filter((l) => l.length === maxCols);
  const ref = dense.length >= 1 ? dense : multi;
  const colCount = ref[0]!.length;
  if (colCount < 2) return [];

  const allSpans = lines.flat();
  const minX = Math.floor(Math.min(...allSpans.map((s) => s.x)));
  const maxX = Math.ceil(Math.max(...allSpans.map((s) => s.x + s.width)));
  const occ = new Uint16Array(Math.max(1, maxX - minX + 1));
  for (const s of allSpans) {
    const start = Math.max(0, Math.floor(s.x) - minX);
    const end = Math.min(occ.length - 1, Math.ceil(s.x + s.width) - minX);
    for (let i = start; i <= end; i++) occ[i] = (occ[i] ?? 0) + 1;
  }

  // Extract maximal zero-occupancy valleys across all rows
  const valleys: Array<{ center: number; width: number }> = [];
  let gapStart = -1;
  for (let i = 0; i < occ.length; i++) {
    if (occ[i] === 0) {
      if (gapStart < 0) gapStart = i;
    } else if (gapStart >= 0) {
      const width = i - gapStart;
      if (width >= 4) valleys.push({ center: minX + (gapStart + i) / 2, width });
      gapStart = -1;
    }
  }

  // Compute strict linear separator between adjacent columns across all rows in ref when disjoint,
  // otherwise select the zero-occupancy valley minimizing column-assignment crossings.
  const boundaries: number[] = [];
  for (let c = 0; c < colCount - 1; c++) {
    const pairs = ref.filter((line) => line[c] && line[c + 1]);
    if (pairs.length === 0) continue;

    const leftMaxRight = Math.max(...pairs.map((line) => line[c]!.x + line[c]!.width));
    const rightMinLeft = Math.min(...pairs.map((line) => line[c + 1]!.x));
    if (leftMaxRight <= rightMinLeft) {
      boundaries.push((leftMaxRight + rightMinLeft) / 2);
      continue;
    }

    const rawMid = median(pairs.map((line) => (line[c]!.x + line[c]!.width + line[c + 1]!.x) / 2));
    const countCrossings = (bound: number) =>
      pairs.reduce(
        (acc, line) =>
          acc +
          (line[c]!.x + line[c]!.width > bound ? 1 : 0) +
          (line[c + 1]!.x < bound ? 1 : 0),
        0
      );

    const bestValley = valleys
      .filter((v) => Math.abs(v.center - rawMid) <= 45 && !boundaries.some((b) => Math.abs(b - v.center) < 8))
      .sort(
        (a, b) =>
          countCrossings(a.center) - countCrossings(b.center) ||
          Math.abs(a.center - rawMid) - Math.abs(b.center - rawMid) ||
          b.width - a.width
      )[0];
    boundaries.push(bestValley && countCrossings(bestValley.center) <= countCrossings(rawMid) ? bestValley.center : rawMid);
  }
  return boundaries.sort((a, b) => a - b);
}

function resolveVerticalColumnBoundaries(
  rules: VerticalRule[],
  firstY: number,
  lastY: number,
  left: number,
  right: number
): number[] {
  const xs = rules
    .filter((r) => r.top <= firstY + 4 && r.bottom >= lastY - 4)
    .map((r) => r.x)
    .sort((a, b) => a - b);
  const edges = xs.filter((x, i) => i === 0 || x - xs[i - 1]! > 2.5);
  if (edges.length < 3) return [];
  return edges.filter((x) => x > left + 2 && x < right - 2);
}

function hasRuleBetweenCols(
  hRules: HorizontalRule[],
  y: number,
  x1: number,
  x2: number
): boolean {
  return hRules.some((r) => Math.abs(r.y - y) <= 3 && r.left <= x1 + 4 && r.right >= x2 - 4);
}

function hasVerticalBarrier(
  vRules: VerticalRule[],
  x: number,
  yTop: number,
  yBottom: number
): boolean {
  return vRules.some((r) => Math.abs(r.x - x) <= 3 && r.top <= yTop + 4 && r.bottom >= yBottom - 4);
}

function findBackgroundFill(
  filledRects: FilledRect[],
  cx: number,
  cy: number
): string | undefined {
  for (let i = filledRects.length - 1; i >= 0; i--) {
    const rect = filledRects[i]!;
    if (cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom) {
      return rect.fillHex;
    }
  }
  return undefined;
}

function spanColIndex(span: RawTextSpan, boundaries: number[], lineLength: number): number {
  const crosses = boundaries.some((x) => span.x < x && x < span.x + span.width);
  const sampleX = crosses && lineLength < boundaries.length + 1 ? span.x : span.x + span.width / 2;
  const idx = boundaries.findIndex((b) => sampleX < b);
  return idx < 0 ? boundaries.length : idx;
}

/**
 * Reconstructs a full CanonicalTable (rows, typed cells, merges, confidence scores, styling)
 * from a detected table region (bordered grid or borderless layout).
 */
export function reconstructTable(
  candidate: DetectedTableCandidate,
  pageNumber: number,
  tableIndex: number,
  pageWidth: number,
  rotation: number,
  filledRects: FilledRect[]
): CanonicalTable {
  const isBordered = candidate.kind === 'vector-grid' && candidate.grid !== undefined;

  let colBoundaries: number[];
  let rawLines = candidate.lines;
  const merges: MergeRange[] = [];

  if (isBordered && candidate.grid) {
    const grid = candidate.grid;
    colBoundaries = grid.colXs.slice(1, -1);
    const colEdges = grid.colXs;
    const rowEdges = grid.rowYs;
    const numRows = rowEdges.length - 1;
    const numCols = colEdges.length - 1;

    const matrix: RawTextSpan[][][] = Array.from({ length: numRows }, () =>
      Array.from({ length: numCols }, () => [])
    );

    for (const sp of grid.spans) {
      const cx = sp.x + sp.width / 2;
      const cy = sp.y - sp.height * 0.35;
      let rIdx = rowEdges.findIndex((ry, idx) => idx < numRows && cy >= ry - 3 && cy <= rowEdges[idx + 1]! + 3);
      if (rIdx < 0) rIdx = cy < rowEdges[0]! ? 0 : numRows - 1;
      let cIdx = colEdges.findIndex((cxEdge, idx) => idx < numCols && cx >= cxEdge - 3 && cx <= colEdges[idx + 1]! + 3);
      if (cIdx < 0) cIdx = cx < colEdges[0]! ? 0 : numCols - 1;
      matrix[rIdx]![cIdx]!.push(sp);
    }

    // Reconstruct merged cells by checking missing internal rules on bordered grid
    const covered = Array.from({ length: numRows }, () => new Uint8Array(numCols));
    for (let r = 0; r < numRows; r++) {
      for (let c = 0; c < numCols; c++) {
        if (covered[r]![c]) continue;
        let colSpan = 1;
        while (
          c + colSpan < numCols &&
          !hasVerticalBarrier(
            grid.verticalRules,
            colEdges[c + colSpan]!,
            rowEdges[r]!,
            rowEdges[r + 1]!
          )
        ) {
          colSpan++;
        }
        let rowSpan = 1;
        while (
          r + rowSpan < numRows &&
          !hasRuleBetweenCols(
            grid.horizontalRules,
            rowEdges[r + rowSpan]!,
            colEdges[c]!,
            colEdges[c + colSpan]!
          )
        ) {
          rowSpan++;
        }

        if (colSpan > 1 || rowSpan > 1) {
          merges.push({
            startRow: r,
            startCol: c,
            endRow: r + rowSpan - 1,
            endCol: c + colSpan - 1,
          });
          // Pull spans from covered cells into top-left origin cell
          for (let rr = r; rr < r + rowSpan; rr++) {
            for (let cc = c; cc < c + colSpan; cc++) {
              covered[rr]![cc] = 1;
              if (rr !== r || cc !== c) {
                matrix[r]![c]!.push(...matrix[rr]![cc]!);
                matrix[rr]![cc] = [];
              }
            }
          }
        } else {
          covered[r]![c] = 1;
        }
      }
    }

    // Drop completely empty trailing grid bands if pdf drew extra borders
    const nonEmptyRows = matrix
      .map((rowCols, rIdx) => ({ rowCols, rIdx }))
      .filter((entry) => entry.rowCols.some((cellSpans) => cellSpans.length > 0));

    // Remap merge row indices after filtering out empty grid bands
    const rowRemap = new Map<number, number>();
    nonEmptyRows.forEach((entry, newIdx) => rowRemap.set(entry.rIdx, newIdx));
    for (let m = merges.length - 1; m >= 0; m--) {
      const mg = merges[m]!;
      const mappedStart = rowRemap.get(mg.startRow);
      if (mappedStart === undefined) {
        merges.splice(m, 1);
        continue;
      }
      let mappedEnd = mappedStart;
      for (let rr = mg.startRow; rr <= mg.endRow; rr++) {
        const mapped = rowRemap.get(rr);
        if (mapped !== undefined && mapped > mappedEnd) mappedEnd = mapped;
      }
      mg.startRow = mappedStart;
      mg.endRow = mappedEnd;
    }

    rawLines = nonEmptyRows.map((entry) =>
      entry.rowCols
        .map((cellSpans, cIdx) => {
          if (cellSpans.length === 0) return null;
          const byY = [...cellSpans].sort((a, b) => a.y - b.y || a.x - b.x);
          const joined: string[] = [];
          let curLine = [byY[0]!];
          for (let k = 1; k < byY.length; k++) {
            const s = byY[k]!;
            if (Math.abs(s.y - curLine[0]!.y) <= Math.max(2.5, s.fontSize * 0.45)) {
              curLine.push(s);
            } else {
              joined.push(curLine.sort((a, b) => a.x - b.x).map((x) => x.str).join(' '));
              curLine = [s];
            }
          }
          joined.push(curLine.sort((a, b) => a.x - b.x).map((x) => x.str).join(' '));
          const minSpan = byY[0]!;
          return {
            ...minSpan,
            str: joined.join('\n'),
            x: (colEdges[cIdx]! + colEdges[cIdx + 1]!) / 2 - minSpan.width / 2,
          };
        })
        .filter((x): x is RawTextSpan => x !== null)
    );
  } else {
    const firstY = candidate.top;
    const lastY = candidate.bottom;
    const ruleBounds = resolveVerticalColumnBoundaries(
      candidate.verticalRules,
      firstY,
      lastY,
      candidate.left,
      candidate.right
    );
    colBoundaries = ruleBounds.length > 0 ? ruleBounds : inferBorderlessBoundaries(rawLines);
  }

  const colCount = Math.max(1, colBoundaries.length + 1);
  const rows: string[][] = [];
  const lowConfidenceRows: number[] = [];
  const cells: CanonicalCell[] = [];

  for (let r = 0; r < rawLines.length; r++) {
    const line = rawLines[r]!;
    const row = Array<string>(colCount).fill('');
    const rowSpansPerCol: RawTextSpan[][] = Array.from({ length: colCount }, () => []);
    let uncertain = false;

    // Detect merged spanning row (e.g., nested super-header) in borderless mode
    if (!isBordered && line.length === 1 && colCount >= 2) {
      const only = line[0]!;
      const startCol = Math.max(0, colBoundaries.findIndex((b) => only.x < b));
      const cStart = only.x > (colBoundaries[colBoundaries.length - 1] ?? Infinity) ? colCount - 1 : startCol;
      const rightEdge = only.x + only.width;
      let cEnd = colBoundaries.findIndex((b) => rightEdge <= b);
      if (cEnd < 0) cEnd = colCount - 1;
      if (cEnd > cStart) {
        merges.push({ startRow: r, startCol: cStart, endRow: r, endCol: cEnd });
      }
      row[cStart] = only.str;
      rowSpansPerCol[cStart]!.push(only);
    } else {
      for (const sp of line) {
        const col = isBordered
          ? Math.max(0, Math.min(colCount - 1, colBoundaries.findIndex((b) => sp.x + sp.width / 2 < b) < 0 ? colCount - 1 : colBoundaries.findIndex((b) => sp.x + sp.width / 2 < b)))
          : spanColIndex(sp, colBoundaries, line.length);

        if (
          row[col] ||
          (!isBordered && colBoundaries.some((b) => sp.x < b && b < sp.x + sp.width)) ||
          (sp.confidence !== undefined && sp.confidence < 75)
        ) {
          uncertain = true;
        }
        row[col] = row[col] ? `${row[col]} ${sp.str}` : sp.str;
        rowSpansPerCol[col]!.push(sp);
      }
    }

    if (uncertain) lowConfidenceRows.push(r);
    rows.push(row);
  }

  const headerRow = rows[0] ?? [];
  const idFlags = headerRow.map((h) => isIdentifierColumnHeader(h));
  const mergeMap = new Map<string, MergeRange>();
  for (const m of merges) mergeMap.set(`${m.startRow}:${m.startCol}`, m);

  let confSum = 0;
  let confCount = 0;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const isHeaderRow = r === 0;
    for (let c = 0; c < colCount; c++) {
      const rawText = row[c] ?? '';
      const parsed = parseTypedCellValue(rawText, !isHeaderRow && Boolean(idFlags[c]));
      const m = mergeMap.get(`${r}:${c}`);
      const cLeft = c === 0 ? candidate.left : colBoundaries[c - 1]!;
      const cRight = c >= colBoundaries.length ? candidate.right : colBoundaries[c]!;
      const yAnchor = rawLines[r]?.[0]?.y ?? candidate.top;
      const bgFill = findBackgroundFill(filledRects, (cLeft + cRight) / 2, yAnchor - 4);
      const isRightAlign =
        parsed.dataType === 'number' ||
        parsed.dataType === 'currency' ||
        parsed.dataType === 'percentage';

      const baseConf = lowConfidenceRows.includes(r) ? 0.72 : 0.96;
      confSum += baseConf;
      confCount++;

      cells.push({
        rowIndex: r,
        colIndex: c,
        rowSpan: m ? m.endRow - m.startRow + 1 : 1,
        colSpan: m ? m.endCol - m.startCol + 1 : 1,
        bbox: {
          x: cLeft,
          y: yAnchor,
          width: Math.max(10, cRight - cLeft),
          height: rawLines[r]?.[0]?.height ?? 12,
        },
        rawText,
        typedValue: parsed.typedValue,
        dataType: parsed.dataType,
        confidence: baseConf,
        source: candidate.spans.some((s) => s.confidence !== undefined)
          ? 'ocr'
          : isBordered
            ? 'pdf-grid'
            : 'pdf-text',
        formatting: {
          bold: isHeaderRow || Boolean(rawLines[r]?.some((s) => s.bold)),
          align: m && m.endCol > m.startCol ? 'center' : isRightAlign ? 'right' : 'left',
          bgColorHex: bgFill,
          numFmt: parsed.numFmt,
        },
      });
    }
  }

  return {
    id: `p${pageNumber}_t${tableIndex}`,
    pageNumber,
    title: `Page ${pageNumber} - Table ${tableIndex}`,
    bbox: {
      x: candidate.left,
      y: candidate.top,
      width: Math.max(1, candidate.right - candidate.left),
      height: Math.max(1, candidate.bottom - candidate.top),
    },
    rowCount: rows.length,
    colCount,
    headerRowCount: 1,
    columnBoundaries: colBoundaries,
    rows,
    cells,
    merges,
    lowConfidenceRows,
    confidence: confCount > 0 ? Number((confSum / confCount).toFixed(3)) : 0,
    strategy: candidate.spans.some((s) => s.confidence !== undefined)
      ? 'ocr-table'
      : isBordered
        ? 'vector-grid'
        : candidate.verticalRules.length > 0
          ? 'hybrid-rules'
          : 'borderless-projection',
    source: candidate.spans.some((s) => s.confidence !== undefined) ? 'ocr' : 'vector-text',
    geometry: {
      lines: rawLines,
      boundaries: colBoundaries,
      pageWidth,
      rotation,
    },
  };
}

/**
 * Merges multi-page tables across sequential pages when column counts, alignments,
 * and headers indicate continuation of a single logical table.
 */
export function mergeMultiPageTables(tables: CanonicalTable[]): CanonicalTable[] {
  if (tables.length <= 1) return tables;
  const groups: CanonicalTable[] = [];
  const lastPageMap = new Map<CanonicalTable, number>();

  for (const table of tables) {
    if (table.rows.length === 0) continue;
    const prev = groups[groups.length - 1];
    const header = table.rows[0]!;
    const prevHeader = prev?.rows[0];

    const normalizedBoundsMatch =
      prev &&
      prev.colCount === table.colCount &&
      prev.columnBoundaries.length === table.columnBoundaries.length &&
      prev.columnBoundaries.every((b, idx) => {
        const aNorm = b / Math.max(1, prev.geometry.pageWidth);
        const bNorm = table.columnBoundaries[idx]! / Math.max(1, table.geometry.pageWidth);
        return Math.abs(aNorm - bNorm) < 0.035;
      });

    const headerRepeats =
      prevHeader &&
      prevHeader.length === header.length &&
      header.some((v) => /\p{L}/u.test(v)) &&
      header.every((v, idx) => v.trim().toLowerCase() === prevHeader[idx]!.trim().toLowerCase());

    const prevLastPage = prev ? (lastPageMap.get(prev) ?? prev.pageNumber) : -1;
    const isSequentialPage = prev && table.pageNumber === prevLastPage + 1;
    const continuesWithoutHeader =
      !headerRepeats &&
      Boolean(prevHeader) &&
      prevHeader!.length === header.length &&
      prevHeader!.every((v) => !/\d/.test(v)) &&
      header.some((v) => /\d/.test(v));

    if (prev && isSequentialPage && normalizedBoundsMatch && (headerRepeats || continuesWithoutHeader)) {
      const skipHeaderCount = headerRepeats ? 1 : 0;
      const appendedRows = table.rows.slice(skipHeaderCount);
      const rowOffset = prev.rows.length;
      const appendedCells = table.cells
        .filter((c) => c.rowIndex >= skipHeaderCount)
        .map((c) => ({ ...c, rowIndex: c.rowIndex - skipHeaderCount + rowOffset }));
      const appendedMerges = table.merges
        .filter((m) => m.startRow >= skipHeaderCount)
        .map((m) => ({
          ...m,
          startRow: m.startRow - skipHeaderCount + rowOffset,
          endRow: m.endRow - skipHeaderCount + rowOffset,
        }));
      const appendedLow = table.lowConfidenceRows
        .filter((r) => r >= skipHeaderCount)
        .map((r) => r - skipHeaderCount + rowOffset);

      prev.rows = [...prev.rows, ...appendedRows];
      prev.rowCount = prev.rows.length;
      prev.cells = [...prev.cells, ...appendedCells];
      prev.merges = [...prev.merges, ...appendedMerges];
      prev.lowConfidenceRows = [...prev.lowConfidenceRows, ...appendedLow];
      prev.geometry = {
        ...prev.geometry,
        lines: [...prev.geometry.lines, ...table.geometry.lines.slice(skipHeaderCount)],
      };
      lastPageMap.set(prev, table.pageNumber);
    } else {
      const clone = { ...table };
      groups.push(clone);
      lastPageMap.set(clone, table.pageNumber);
    }
  }

  return groups;
}
