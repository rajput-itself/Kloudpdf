export interface TableSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  confidence?: number;
}

export interface TableGeometry {
  lines: TableSpan[][];
  boundaries: number[];
  pageWidth: number;
  rotation: number;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)]!;
}

export function inferBoundaries(lines: TableSpan[][]): number[] {
  const count = Math.max(...lines.map(line => line.length));
  const dense = lines.filter(line => line.length === count);
  return Array.from({ length: count - 1 }, (_, c) =>
    median(dense.map(line => (line[c]!.x + line[c]!.width + line[c + 1]!.x) / 2))
  );
}

function spanColumn(span: TableSpan, boundaries: number[], count: number) {
  const crosses = boundaries.some(x => span.x < x && x < span.x + span.width);
  const x = crosses && count < boundaries.length + 1 ? span.x : span.x + span.width / 2;
  const index = boundaries.findIndex(boundary => x < boundary);
  return index < 0 ? boundaries.length : index;
}

export function placeCells(geometry: TableGeometry) {
  const { lines, boundaries } = geometry;
  const lowConfidenceRows: number[] = [];
  const rows = lines.map((line, index) => {
    const row = Array<string>(boundaries.length + 1).fill('');
    let uncertain = false;
    for (const span of line) {
      const col = spanColumn(span, boundaries, line.length);
      if (row[col] || boundaries.some(x => span.x < x && x < span.x + span.width) ||
          (span.confidence !== undefined && span.confidence < 75)) uncertain = true;
      row[col] = row[col] ? row[col] + ' ' + span.str : span.str;
    }
    if (uncertain) lowConfidenceRows.push(index);
    return row;
  });
  return { rows, lowConfidenceRows };
}

// Attach a manual edit to its position so later divider moves carry the edit
// with the source cell. A value entered into an empty cell gets a local anchor.
export function editGeometryCell(geometry: TableGeometry, row: number, column: number, text: string) {
  const line = geometry.lines[row]!;
  const inCell = (span: TableSpan) => spanColumn(span, geometry.boundaries, line.length) === column;
  const old = line.filter(inCell);
  const left = geometry.boundaries[column - 1] ?? 0;
  const right = geometry.boundaries[column] ?? geometry.pageWidth;
  const template = old[0] ?? line[0];
  const anchor = old.length ? old[0]!.x + old[0]!.width / 2 : (left + right) / 2;
  const remaining = line.filter(span => !inCell(span));
  if (text) remaining.push({ str: text, x: Math.max(left, Math.min(right - 1, anchor)), y: template?.y ?? 0,
    width: 0, height: template?.height ?? 10, fontSize: template?.fontSize ?? 10 });
  remaining.sort((a,b) => a.x-b.x);
  return { ...geometry, lines: geometry.lines.map((original, i) => i === row ? remaining : original) };
}
