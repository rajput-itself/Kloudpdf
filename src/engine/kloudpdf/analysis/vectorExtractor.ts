import { OPS, Util, type PageViewport, type PDFPageProxy } from 'pdfjs-dist';
import type { FilledRect, HorizontalRule, PageVectorGeometry, VerticalRule } from '../types';

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * (v <= 1 ? 255 : 1))));
  const hex = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * Extracts vertical rules, horizontal rules, filled background rects, and image bounding boxes
 * in viewport coordinate space using PDF.js operator lists.
 */
export async function extractVectorGeometry(
  page: PDFPageProxy,
  viewport: PageViewport
): Promise<PageVectorGeometry> {
  const list = await page.getOperatorList();
  let matrix = [...viewport.transform];
  const stack: Array<{ matrix: number[]; fillHex: string }> = [];
  let currentFillHex = 'FFFFFF';

  const verticalRules: VerticalRule[] = [];
  const horizontalRules: HorizontalRule[] = [];
  const filledRects: FilledRect[] = [];
  const imageBoxes: Array<{ left: number; top: number; right: number; bottom: number }> = [];

  const pushSegment = (x: number, y: number, u: number, v: number) => {
    const [a, b] = Util.applyTransform([x, y], matrix);
    const [c, d] = Util.applyTransform([u, v], matrix);
    const dx = Math.abs(a! - c!);
    const dy = Math.abs(b! - d!);
    if (dx <= 1.75 && dy >= 8) {
      verticalRules.push({
        x: (a! + c!) / 2,
        top: Math.min(b!, d!),
        bottom: Math.max(b!, d!),
      });
    } else if (dy <= 1.75 && dx >= 12) {
      horizontalRules.push({
        y: (b! + d!) / 2,
        left: Math.min(a!, c!),
        right: Math.max(a!, c!),
      });
    }
  };

  for (let i = 0; i < list.fnArray.length; i++) {
    const op = list.fnArray[i];
    const args = list.argsArray[i];

    if (op === OPS.save) {
      stack.push({ matrix: [...matrix], fillHex: currentFillHex });
      continue;
    }
    if (op === OPS.restore) {
      const prev = stack.pop();
      if (prev) {
        matrix = prev.matrix;
        currentFillHex = prev.fillHex;
      } else {
        matrix = [...viewport.transform];
      }
      continue;
    }
    if (op === OPS.transform && Array.isArray(args)) {
      matrix = Util.transform(matrix, args);
      continue;
    }
    if (op === OPS.setFillRGBColor && Array.isArray(args) && args.length >= 3) {
      currentFillHex = rgbToHex(Number(args[0]), Number(args[1]), Number(args[2]));
      continue;
    }
    if (op === OPS.setFillGray && Array.isArray(args) && args.length >= 1) {
      const g = Number(args[0]);
      currentFillHex = rgbToHex(g, g, g);
      continue;
    }
    if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject) {
      const corners = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].map((pt) => Util.applyTransform(pt, matrix));
      const xs = corners.map((pt) => pt[0]!);
      const ys = corners.map((pt) => pt[1]!);
      imageBoxes.push({
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      });
      continue;
    }
    if (op !== OPS.constructPath || !Array.isArray(args)) continue;

    const commands = args[0] as number[] | undefined;
    const points = args[1] as number[] | undefined;
    if (!commands || !points) continue;

    // Look ahead one op to see if path is filled vs stroked
    const nextOp = list.fnArray[i + 1];
    const isFillOp =
      nextOp === OPS.fill ||
      nextOp === OPS.eoFill ||
      nextOp === OPS.fillStroke ||
      nextOp === OPS.eoFillStroke;

    let j = 0;
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;

    for (const cmd of commands) {
      if (cmd === OPS.rectangle) {
        const a = points[j++]!;
        const b = points[j++]!;
        const w = points[j++]!;
        const h = points[j++]!;
        pushSegment(a, b, a, b + h);
        pushSegment(a + w, b, a + w, b + h);
        pushSegment(a, b, a + w, b);
        pushSegment(a, b + h, a + w, b + h);

        if (isFillOp && currentFillHex !== 'FFFFFF') {
          const [p1x, p1y] = Util.applyTransform([a, b], matrix);
          const [p2x, p2y] = Util.applyTransform([a + w, b + h], matrix);
          const left = Math.min(p1x!, p2x!);
          const right = Math.max(p1x!, p2x!);
          const top = Math.min(p1y!, p2y!);
          const bottom = Math.max(p1y!, p2y!);
          if (right - left >= 24 && bottom - top >= 10) {
            filledRects.push({ left, top, right, bottom, fillHex: currentFillHex });
          }
        }
      } else if (cmd === OPS.moveTo || cmd === OPS.lineTo) {
        const u = points[j++]!;
        const v = points[j++]!;
        if (cmd === OPS.lineTo) {
          pushSegment(x, y, u, v);
        } else {
          startX = u;
          startY = v;
        }
        x = u;
        y = v;
      } else if (cmd === OPS.closePath) {
        pushSegment(x, y, startX, startY);
        x = startX;
        y = startY;
      } else {
        j += cmd === OPS.curveTo ? 6 : 4;
        x = points[j - 2] ?? x;
        y = points[j - 1] ?? y;
      }
    }
  }

  return { verticalRules, horizontalRules, filledRects, imageBoxes };
}
