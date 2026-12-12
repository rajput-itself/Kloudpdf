import type { HorizontalRule, PageVectorGeometry, RawTextSpan, VerticalRule } from '../types';

export interface BorderedGridCandidate {
  left: number;
  right: number;
  top: number;
  bottom: number;
  colXs: number[];
  rowYs: number[];
  verticalRules: VerticalRule[];
  horizontalRules: HorizontalRule[];
  spans: RawTextSpan[];
}

export interface DetectedTableCandidate {
  kind: 'vector-grid' | 'borderless';
  spans: RawTextSpan[];
  lines: RawTextSpan[][];
  left: number;
  right: number;
  top: number;
  bottom: number;
  verticalRules: VerticalRule[];
  horizontalRules: HorizontalRule[];
  grid?: BorderedGridCandidate;
}

function clusterValues(vals: number[], tol: number): number[] {
  if (vals.length === 0) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]!]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = clusters[clusters.length - 1]!;
    if (cur - last[last.length - 1]! <= tol) {
      last.push(cur);
    } else {
      clusters.push([cur]);
    }
  }
  return clusters.map((c) => c.reduce((a, b) => a + b, 0) / c.length);
}

function mergeLineWords(line: RawTextSpan[], wordGapTol: number): RawTextSpan[] {
  const sorted = [...line].sort((a, b) => a.x - b.x);
  const merged: RawTextSpan[] = [];
  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    const gap = prev ? item.x - (prev.x + prev.width) : Infinity;
    const adaptiveGap = Math.max(wordGapTol, item.fontSize * 0.48);
    if (prev && gap >= -2 && gap < adaptiveGap) {
      prev.str = `${prev.str} ${item.str}`;
      const nextRight = Math.max(prev.x + prev.width, item.x + item.width);
      prev.width = nextRight - prev.x;
      prev.height = Math.max(prev.height, item.height);
      prev.bold = prev.bold || item.bold;
      if (item.confidence !== undefined) {
        prev.confidence = Math.min(prev.confidence ?? 100, item.confidence);
      }
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

/**
 * Splits a block of text spans horizontally when sustained column gutters exist
 * (supports side-by-side independent tables on the same page).
 */
function splitSideBySideRegions(
  spans: RawTextSpan[],
  pageWidth: number,
  medianFont: number
): RawTextSpan[][] {
  if (spans.length < 4) return [spans];

  const minX = Math.floor(Math.max(0, Math.min(...spans.map((s) => s.x))));
  const maxX = Math.ceil(Math.min(pageWidth, Math.max(...spans.map((s) => s.x + s.width))));
  if (maxX - minX < medianFont * 12) return [spans];

  // Build 1pt horizontal occupancy histogram
  const len = maxX - minX + 1;
  const occ = new Uint16Array(len);
  for (const s of spans) {
    const sStart = Math.max(0, Math.floor(s.x) - minX);
    const sEnd = Math.min(len - 1, Math.ceil(s.x + s.width) - minX);
    for (let i = sStart; i <= sEnd; i++) occ[i] = (occ[i] ?? 0) + 1;
  }

  // Only split on wide multi-table page gutters (>= 15% page width / 100pt)
  // AND verify right-hand buckets represent independent tables rather than right-aligned numeric columns.
  const wideGutterThreshold = Math.max(100, pageWidth * 0.15, medianFont * 11);
  const splitXs: number[] = [];
  let zeroRunStart = -1;
  for (let i = 0; i < len; i++) {
    if (occ[i] === 0) {
      if (zeroRunStart < 0) zeroRunStart = i;
    } else {
      if (zeroRunStart >= 0 && i - zeroRunStart >= wideGutterThreshold) {
        splitXs.push(minX + (zeroRunStart + i) / 2);
      }
      zeroRunStart = -1;
    }
  }

  if (splitXs.length === 0) return [spans];

  // Verify each partition looks like an independent multi-column table (>= 2 spans on >= 2 distinct Y lines)
  const buckets: RawTextSpan[][] = Array.from({ length: splitXs.length + 1 }, () => []);
  for (const s of spans) {
    const cx = s.x + s.width / 2;
    const idx = splitXs.findIndex((gx) => cx < gx);
    buckets[idx < 0 ? splitXs.length : idx]!.push(s);
  }

  const validBuckets = buckets.filter((b) => b.length >= 4);
  if (validBuckets.length <= 1) return [spans];

  const isNumericOrCurrency = (text: string) =>
    /^[+-]?[$€£¥₹(]?\s*\d[\d,.\s)]*%?$/.test(text.trim());

  const lineTol = Math.max(2.5, medianFont * 0.45);
  for (let bIdx = 0; bIdx < validBuckets.length; bIdx++) {
    const b = validBuckets[bIdx]!;
    const sortedY = [...b].sort((a, b2) => a.y - b2.y || a.x - b2.x);
    const lines: RawTextSpan[][] = [];
    for (const s of sortedY) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last[0]!.y - s.y) <= lineTol) last.push(s);
      else lines.push([s]);
    }
    const multiItemLines = lines.filter((l) => l.length >= 2).length;
    if (multiItemLines < 2) {
      return [spans];
    }

    // Reject splitting if right-hand bucket shares exact Y baselines with bucket 0 AND starts with pure numeric columns
    if (bIdx > 0 && lines.length >= 2) {
      const bodyLines = lines.slice(1);
      const leftmostTexts = bodyLines.map((l) => l.sort((a, x) => a.x - x.x)[0]?.str ?? '');
      const hasAlphabeticKeyColumn = leftmostTexts.some((t) => /[A-Za-z\p{L}]/u.test(t) && !isNumericOrCurrency(t));
      if (!hasAlphabeticKeyColumn) {
        return [spans];
      }
    }
  }

  return validBuckets;
}

/**
 * Groups vector vertical + horizontal rules into disjoint bordered table regions.
 */
function findBorderedGrids(
  geometry: PageVectorGeometry,
  spans: RawTextSpan[]
): BorderedGridCandidate[] {
  const { verticalRules, horizontalRules } = geometry;
  if (verticalRules.length < 2 || horizontalRules.length < 2) return [];

  // Cluster horizontal rules to find vertical table bands, then vertical rules per band
  const usedSpanIds = new Set<RawTextSpan>();
  const grids: BorderedGridCandidate[] = [];

  // Connected components via rule intersection (tolerance 3pt)
  const vVisited = new Uint8Array(verticalRules.length);
  const intersects = (v: VerticalRule, h: HorizontalRule) =>
    v.x >= h.left - 3 && v.x <= h.right + 3 && h.y >= v.top - 3 && h.y <= v.bottom + 3;

  for (let vi = 0; vi < verticalRules.length; vi++) {
    if (vVisited[vi]) continue;
    const compV: VerticalRule[] = [];
    const compH: HorizontalRule[] = [];
    const hSeen = new Set<number>();
    const queue: number[] = [vi];
    vVisited[vi] = 1;

    while (queue.length > 0) {
      const curVi = queue.shift()!;
      const v = verticalRules[curVi]!;
      compV.push(v);

      for (let hi = 0; hi < horizontalRules.length; hi++) {
        if (hSeen.has(hi)) continue;
        const h = horizontalRules[hi]!;
        if (intersects(v, h)) {
          hSeen.add(hi);
          compH.push(h);
          for (let nvi = 0; nvi < verticalRules.length; nvi++) {
            if (!vVisited[nvi] && intersects(verticalRules[nvi]!, h)) {
              vVisited[nvi] = 1;
              queue.push(nvi);
            }
          }
        }
      }
    }

    const colXs = clusterValues(
      compV.map((r) => r.x),
      2.5
    );
    const rowYs = clusterValues(
      compH.map((r) => r.y),
      2.5
    );

    if (colXs.length >= 3 && rowYs.length >= 3) {
      const left = colXs[0]!;
      const right = colXs[colXs.length - 1]!;
      const top = rowYs[0]!;
      const bottom = rowYs[rowYs.length - 1]!;

      const insideSpans = spans.filter((sp) => {
        if (usedSpanIds.has(sp)) return false;
        const cx = sp.x + sp.width / 2;
        const cy = sp.y - sp.height * 0.3;
        return cx >= left - 3 && cx <= right + 3 && cy >= top - 4 && cy <= bottom + 4;
      });

      if (insideSpans.length >= 2) {
        insideSpans.forEach((s) => usedSpanIds.add(s));
        grids.push({
          left,
          right,
          top,
          bottom,
          colXs,
          rowYs,
          verticalRules: compV,
          horizontalRules: compH,
          spans: insideSpans,
        });
      }
    }
  }

  return grids.sort((a, b) => a.top - b.top || a.left - b.left);
}

/**
 * Detects bordered, semi-bordered, and borderless table regions across a single PDF page.
 */
export function detectTablesOnPage(
  spans: RawTextSpan[],
  geometry: PageVectorGeometry,
  pageWidth: number,
  medianFont: number
): DetectedTableCandidate[] {
  if (spans.length === 0) return [];

  const rowYTol = Math.max(2.5, medianFont * 0.42);
  const wordGapTol = Math.max(3, medianFont * 0.48);
  const candidates: DetectedTableCandidate[] = [];

  // 1. Bordered grids first (highest structural confidence)
  const borderedGrids = findBorderedGrids(geometry, spans);
  const claimedByGrid = new Set<RawTextSpan>();
  for (const grid of borderedGrids) {
    grid.spans.forEach((s) => claimedByGrid.add(s));
    const sorted = [...grid.spans].sort((a, b) => a.y - b.y || a.x - b.x);
    const lines: RawTextSpan[][] = [];
    for (const s of sorted) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last[0]!.y - s.y) <= rowYTol) last.push(s);
      else lines.push([s]);
    }
    candidates.push({
      kind: 'vector-grid',
      spans: grid.spans,
      lines: lines.map((l) => mergeLineWords(l, wordGapTol)),
      left: grid.left,
      right: grid.right,
      top: grid.top,
      bottom: grid.bottom,
      verticalRules: grid.verticalRules,
      horizontalRules: grid.horizontalRules,
      grid,
    });
  }

  // 2. Remaining spans -> side-by-side split + vertical block segmentation
  const remaining = spans.filter((s) => !claimedByGrid.has(s));
  if (remaining.length === 0) return candidates;

  const xRegions = splitSideBySideRegions(remaining, pageWidth, medianFont);
  const maxRowGap = Math.max(24, medianFont * 3.8);

  for (const regionSpans of xRegions) {
    const sorted = [...regionSpans].sort((a, b) => a.y - b.y || a.x - b.x);
    const rawLines: RawTextSpan[][] = [];
    for (const s of sorted) {
      const last = rawLines[rawLines.length - 1];
      if (last && Math.abs(last[0]!.y - s.y) <= rowYTol) {
        last.push(s);
      } else {
        rawLines.push([s]);
      }
    }

    const mergedLines = rawLines.map((l) => mergeLineWords(l, wordGapTol));
    let currentBlock: RawTextSpan[][] = [];

    const flushBlock = () => {
      if (currentBlock.length < 2) {
        currentBlock = [];
        return;
      }
      const multiColLines = currentBlock.filter((l) => l.length >= 2);
      if (multiColLines.length < 2) {
        currentBlock = [];
        return;
      }
      const flat = currentBlock.flat();
      const top = Math.min(...flat.map((s) => s.y - s.height));
      const bottom = Math.max(...flat.map((s) => s.y));
      const left = Math.min(...flat.map((s) => s.x));
      const right = Math.max(...flat.map((s) => s.x + s.width));

      candidates.push({
        kind: 'borderless',
        spans: flat,
        lines: currentBlock,
        left,
        right,
        top,
        bottom,
        verticalRules: geometry.verticalRules.filter(
          (r) => r.x >= left - 4 && r.x <= right + 4 && r.bottom >= top - 4 && r.top <= bottom + 4
        ),
        horizontalRules: geometry.horizontalRules.filter(
          (r) => r.y >= top - 4 && r.y <= bottom + 4 && r.right >= left - 4 && r.left <= right + 4
        ),
      });
      currentBlock = [];
    };

    for (let li = 0; li < mergedLines.length; li++) {
      const line = mergedLines[li]!;
      const lineY = line[0]!.y;

      if (line.length >= 2) {
        if (currentBlock.length > 0) {
          const prevY = Math.max(...currentBlock[currentBlock.length - 1]!.map((s) => s.y));
          if (Math.abs(lineY - prevY) > maxRowGap) {
            flushBlock();
          }
        }
        currentBlock.push(line);
      } else if (currentBlock.length > 0 && line.length === 1) {
        // Check if single span is a wrapped cell line (below previous row) or merged table title above/inside table
        const prevRow = currentBlock[currentBlock.length - 1]!;
        const prevY = Math.max(...prevRow.map((s) => s.y));
        const yDiff = Math.abs(lineY - prevY);
        const cont = line[0]!;

        if (yDiff <= medianFont * 1.8) {
          const nearest = prevRow.reduce((best, cur, idx) => {
            const dist = Math.abs(cur.x - cont.x);
            return dist < best.dist ? { idx, dist } : best;
          }, { idx: 0, dist: Infinity });
          if (nearest.dist <= medianFont * 3.0) {
            prevRow[nearest.idx] = {
              ...prevRow[nearest.idx]!,
              y: cont.y,
              str: `${prevRow[nearest.idx]!.str}\n${cont.str}`,
              width: Math.max(prevRow[nearest.idx]!.width, cont.width),
            };
            continue;
          }
        }

        // Check if it is a spanning super-header row right above a >=2-col line
        const nextLine = mergedLines[li + 1];
        if (nextLine && nextLine.length >= 2 && Math.abs(nextLine[0]!.y - lineY) <= maxRowGap * 0.7) {
          currentBlock.push(line);
          continue;
        }

        flushBlock();
      } else if (line.length === 1) {
        // Potential merged section/header row right before a multi-column table
        const nextLine = mergedLines[li + 1];
        const nextNextLine = mergedLines[li + 2];
        if (
          nextLine &&
          nextNextLine &&
          nextLine.length >= 2 &&
          nextNextLine.length >= 2 &&
          Math.abs(nextLine[0]!.y - lineY) <= maxRowGap * 0.7 &&
          line[0]!.str.split(/\s+/).length <= 8
        ) {
          currentBlock.push(line);
        } else {
          flushBlock();
        }
      }
    }
    flushBlock();
  }

  return candidates.sort((a, b) => a.top - b.top || a.left - b.left);
}
