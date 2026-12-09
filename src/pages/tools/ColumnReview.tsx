import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { ExtractedPdfTable } from '../../services/conversion/pdfToExcel';
import { placeCells } from '../../services/conversion/tableGeometry';

interface Props {
  doc: PDFDocumentProxy;
  table: ExtractedPdfTable;
  onChange: (table: ExtractedPdfTable) => void;
}

export function ColumnReview({ doc, table, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const geometry = table.geometry!;
  const spans = geometry.lines.flat();
  const top = Math.max(0, (spans.length ? Math.min(...spans.map(s => s.y - s.height)) : 0) - 12);
  const bottom = Math.max(top + 1, ...spans.map(s => s.y)) + 12;
  const width = geometry.pageWidth;

  useEffect(() => {
    if (!open) return;
    let live = true;
    let task: RenderTask | undefined;
    setFailed(false);
    void doc.getPage(table.pageNumber).then(async page => {
      const el = canvas.current;
      if (!live || !el) return;
      const scale = Math.min(2, 1600 / width);
      el.width = Math.ceil(width * scale);
      el.height = Math.ceil((bottom - top) * scale);
      const ctx = el.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      task = page.render({ canvasContext: ctx, viewport: page.getViewport({ scale, rotation: geometry.rotation }),
        transform: [1, 0, 0, 1, 0, -top * scale] });
      await task.promise;
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; task?.cancel(); };
  }, [doc, table.pageNumber, open, top, bottom, geometry.rotation, width]);

  function move(index: number, value: number) {
    const boundaries = [...geometry.boundaries];
    boundaries[index] = Math.min((boundaries[index + 1] ?? width) - 1,
      Math.max((boundaries[index - 1] ?? 0) + 1, value));
    const next = { ...geometry, boundaries };
    onChange({ ...table, geometry: next, ...placeCells(next) });
  }

  return <div style={{ marginBottom: 8 }}>
    <button type="button" className="options-pill" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Hide source table' : 'Review source and column boundaries'}
    </button>
    {open && <div>
      <small>Drag a divider or focus it and use the arrow keys to adjust the whole table.</small>
      {failed && <p role="status">Source preview unavailable. You can still edit the extracted cells.</p>}
      <div ref={area} style={{ position: 'relative', width: '100%', margin: '8px 0' }}>
        <canvas ref={canvas} aria-label={table.title + ' in the source PDF'} style={{ display: 'block', width: '100%' }} />
        {geometry.boundaries.map((x, i) => <button key={i} type="button" role="slider"
          aria-label={`Column boundary ${i + 1}`} aria-valuemin={Math.round(geometry.boundaries[i - 1] ?? 0)}
          aria-valuemax={Math.round(geometry.boundaries[i + 1] ?? width)} aria-valuenow={Math.round(x)}
          style={{ position: 'absolute', left: (100*x/width) + '%', top: 0, bottom: 0, transform: 'translateX(-50%)',
            width: 16, padding: 0, border: 0, background: 'linear-gradient(90deg,transparent 43%,#1769aa 43%,#1769aa 57%,transparent 57%)',
            cursor: 'col-resize', touchAction: 'none' }}
          onKeyDown={e => {
            if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
            e.preventDefault();
            move(i, x + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
          }}
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId) || !area.current) return;
            const rect = area.current.getBoundingClientRect();
            move(i, (e.clientX - rect.left) * width / rect.width);
          }} />)}
      </div>
    </div>}
  </div>;
}
