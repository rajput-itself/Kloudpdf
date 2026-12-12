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

By default, KloudPDF Engine v3 is enabled (`isKloudPdfEngineEnabled() === true`) and automatically falls back safely to legacy `src/services/conversion/pdfToExcel.ts` if an unexpected non-abort worker/runtime failure occurs (re-reading the `File` if the transferable `ArrayBuffer` was already detached). Explicit cancellation (`CANCELLED`), corrupted PDFs (`INVALID_INPUT`), and encrypted PDFs (`PASSWORD_PROTECTED`) fail cleanly without triggering fallback.

Static-hosting & runtime rollback mechanisms:
1. **Static Host Global Kill Switch**: Set `"engineV3Enabled": false` in deployed `/version.json` (fetched with `cache: 'no-store'` by `syncStaticEngineRollbackFlag()`).
2. **URL Query Override**: Append `?kloudpdfEngine=legacy` (or `?kloudpdfEngine=v3`).
3. **Runtime / LocalStorage Toggle**:
```ts
import { setKloudPdfEngineEnabled } from './src/engine/kloudpdf';
setKloudPdfEngineEnabled(false); // or localStorage.setItem('kloudpdf_engine_v3_enabled', 'false')
```

## Measured Build & Benchmarks (`feature/kloudpdf-engine`)

### Production Bundle & Lazy Chunk Sizes (`npm run build`)
- Main entry (`dist/assets/index-*.js`): `53.24 kB` (`15.93 kB` gzip)
- Engine runtime (`dist/assets/kloudpdf-*.js`): `30.77 kB` (`12.33 kB` gzip)
- Dedicated Web Worker (`dist/assets/kloudPdfWorker-*.js`): `357.77 kB`
- Lazy XLSX writer/reader (`dist/assets/office-exceljs-*.js`): `939.47 kB` (`269.57 kB` gzip) — loaded only when `.xlsx` export/import runs
- Removed SheetJS `xlsx@0.18.5` chunk (`office-excel`): `-429.48 kB` (`0` bytes shipped)

### 105-Document Core Benchmark (`src/tests/kloudpdfBenchmark100.ts`, isolated timings)
- **KloudPDF Engine v3**: `1428/1428` cells (`100.0%`), `105/105` exact structures (`100%`), `105/105` valid ExcelJS `.xlsx` workbooks (`total=395ms`: extract `162ms`, export `233ms`, cold `64.3ms`, warm avg `3.18ms/doc`, heap `45.7 MB`)
- **Large 25-Page Stress PDF (`500` body rows + repeated headers)**: `1` merged table (`501` worksheet rows), `extract=57ms`, `export=21ms`, `endToEnd=78ms`
- **Legacy `pdfToExcel.ts` v1**: `1220/1428` cells (`85.4%`), `65/105` exact structures (`61.9%`), `105/105` valid OOXML workbooks (`total=114ms`: extract `106ms`, export `9ms`, cold `4.5ms`, warm avg `1.05ms/doc`)

### 100-Document Independent Validation (`src/tests/kloudpdfIndependent100.ts`)
- Digital/Mixed cells: `1730/1730` (`100.0%`), Scanned classification: `10/10`, Mixed classification: `10/10`, Valid ExcelJS workbooks: `90/90`, Formula-injection protections: `10/10`, Devanagari Unicode XLSX: `PASS` (`cold=44.9ms`, `warmAvg=1.47ms/doc`, `totalExport=209ms`, heap `43.1 MB`)

## Known Limitations

1. Scanned-PDF table reconstruction relies on Tesseract.js line/word bounding boxes without a standalone neural table-former ONNX model.
2. `npm run test:pdf-excel-ocr` requires `TEST_OCR_MODELS` pointing to a local directory containing `eng.traineddata` (not bundled in git).
3. Local Playwright headless browser verification executed on Desktop Chrome (`1280x800`) and Mobile Pixel 7 Chromium; Safari/WebKit, Firefox, Edge, and physical iOS/Android hardware require CI/device-farm runners.
