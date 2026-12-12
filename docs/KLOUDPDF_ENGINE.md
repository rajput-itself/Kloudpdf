# KloudPDF Engine v3 Architecture & Operations Guide

## Overview

`KloudPDF Engine v3` (`src/engine/kloudpdf/`) is a modular, 100% browser-local PDF processing engine built with strict TypeScript, Web Workers, and lazy-loaded `exceljs` (`MIT`). All user documents remain exclusively on the user's device.

```text
PDF ArrayBuffer (transferable)
  └─▶ KloudPdfWorker (or main-thread OCR coordinator when scanned/mixed)
        ├─ analysis/vectorExtractor.ts   (horizontal/vertical rules, fill rects, image boxes)
        ├─ analysis/textExtractor.ts     (dominant rotation resolution, NFC text, bold/italic, faux-bold dedup)
        ├─ analysis/classifier.ts        (digital vs scanned vs mixed classification)
        ├─ ocr/ocrTableAdapter.ts        (lazy Tesseract.js OCR only on scanned/mixed regions)
        ├─ layout/tableDetector.ts       (bordered grid components, wide-gutter split guards, wrapped cells)
        ├─ layout/tableReconstructor.ts  (MergeRange detection, zero-occupancy valleys, multi-page merge)
        ├─ types/dataTypeRecognizer.ts   (currencies, accounting negatives, leading zeros, 15+ digit IDs, formula guard)
        └─ export/xlsxExporter.ts        (lazy-loaded ExcelJS styled XLSX / RFC 4180 CSV + manual edits sync)
```

## Rollback & Feature Flag

By default, KloudPDF Engine v3 is enabled (`isKloudPdfEngineEnabled() === true`) and automatically falls back safely to legacy `src/services/conversion/pdfToExcel.ts` if an unexpected non-abort failure occurs or if zero tables are detected in digital/auto mode where legacy extracts rows.

To force immediate rollback to legacy `pdfToExcel.ts` at runtime without redeploying:

```ts
import { setKloudPdfEngineEnabled } from './src/engine/kloudpdf';
setKloudPdfEngineEnabled(false);
```

Or in browser DevTools console:

```js
localStorage.setItem('kloudpdf_engine_v3_enabled', 'false');
```

To restore v3:

```js
localStorage.setItem('kloudpdf_engine_v3_enabled', 'true');
```

## Measured Build & 105-Document Benchmark (`feature/kloudpdf-engine`)

### Production Bundle & Lazy Chunk Sizes (`npm run build`)
- Main entry (`dist/assets/index-*.js`): `53.22 kB` (`15.92 kB` gzip)
- Engine runtime (`dist/assets/kloudpdf-*.js`): `30.31 kB` (`12.15 kB` gzip)
- Dedicated Web Worker (`dist/assets/kloudPdfWorker-*.js`): `357.73 kB`
- Lazy XLSX writer/reader (`dist/assets/office-exceljs-*.js`): `939.47 kB` (`269.57 kB` gzip) — loaded only when `.xlsx` export/import runs

### 105-Document Benchmark (`src/tests/kloudpdfBenchmark100.ts`)
- **KloudPDF Engine v3**: `1424/1428` cells (`99.7%`), `105/105` exact structures (`100%`), `105/105` valid ExcelJS `.xlsx` workbooks (`850ms` total)
- **Legacy `pdfToExcel.ts` v1**: `1220/1428` cells (`85.4%`), `65/105` exact structures (`61.9%`), `105/105` valid SheetJS workbooks (`850ms` total)

## Known Limitations

1. Scanned-PDF table reconstruction relies on Tesseract.js line/word bounding boxes without a standalone neural table-former ONNX model (kept compact and zero-model-download by default).
2. `npm run test:pdf-excel-ocr` requires `TEST_OCR_MODELS` pointing to a local directory with `eng.traineddata`.
3. Binary legacy `.xls` parsing in `excelToPdf.ts` still uses lazy-loaded `xlsx@0.18.5` with a 25 MB / 10,000-row cap until replaced by a dedicated BIFF8 parser.
