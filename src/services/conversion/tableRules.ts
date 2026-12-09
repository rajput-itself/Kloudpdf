import { OPS, Util, type PageViewport, type PDFPageProxy } from 'pdfjs-dist';

interface VerticalRule { x: number; top: number; bottom: number }

// PDF.js batches line and rectangle segments in constructPath and applies the
// graphics-state transform separately from the page viewport.
export async function readRules(page: PDFPageProxy, viewport: PageViewport) {
  const list = await page.getOperatorList();
  let matrix = viewport.transform;
  const stack: number[][] = [];
  const rules: VerticalRule[] = [];
  const images: Array<{ left: number; top: number; right: number; bottom: number }> = [];
  function segment(x: number, y: number, u: number, v: number) {
    const [a, b] = Util.applyTransform([x, y], matrix);
    const [c, d] = Util.applyTransform([u, v], matrix);
    if (Math.abs(a! - c!) < 1.5 && Math.abs(b! - d!) > 10)
      rules.push({ x: a!, top: Math.min(b!, d!), bottom: Math.max(b!, d!) });
  }
  list.fnArray.forEach((op, i) => {
    const args = list.argsArray[i];
    if (op === OPS.save) stack.push(matrix);
    if (op === OPS.restore) matrix = stack.pop() ?? viewport.transform;
    if (op === OPS.transform) matrix = Util.transform(matrix, args);
    if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject) {
      const corners = [[0,0], [1,0], [0,1], [1,1]].map(point => Util.applyTransform(point, matrix));
      const xs = corners.map(point => point[0]!);
      const ys = corners.map(point => point[1]!);
      images.push({ left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) });
    }
    if (op !== OPS.constructPath) return;
    const [commands, points] = args;
    let j = 0, x = 0, y = 0, startX = 0, startY = 0;
    for (const command of commands) {
      if (command === OPS.rectangle) {
        const [a, b, w, h] = points.slice(j, j + 4);
        j += 4;
        segment(a, b, a, b + h);
        segment(a + w, b, a + w, b + h);
        segment(a, b, a + w, b);
        segment(a, b + h, a + w, b + h);
      } else if (command === OPS.moveTo || command === OPS.lineTo) {
        const u = points[j++], v = points[j++];
        if (command === OPS.lineTo) segment(x, y, u, v);
        else { startX = u; startY = v; }
        x = u; y = v;
      } else if (command === OPS.closePath) {
        segment(x, y, startX, startY);
        x = startX; y = startY;
      } else {
        j += command === OPS.curveTo ? 6 : 4;
        x = points[j - 2]; y = points[j - 1];
      }
    }
  });
  return { rules, images };
}

export function columnRules(rules: VerticalRule[], firstY: number, lastY: number, left: number, right: number) {
  const xs = rules.filter(r => r.top <= firstY + 2 && r.bottom >= lastY - 2)
    .map(r => r.x).sort((a, b) => a - b);
  const edges = xs.filter((x, i) => !i || x - xs[i - 1]! > 2);
  if (!edges.some(x => x <= left + 1) || !edges.some(x => x >= right - 1)) return [];
  return edges.filter(x => x > left + 1 && x < right - 1);
}
