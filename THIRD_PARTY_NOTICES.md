# Third-Party Notices & Open-Source Licences

KloudPDF Engine (`src/engine/kloudpdf/`) is original proprietary TypeScript software developed for KloudPDF (a product by Aaprin Technologies and Solution LLP).

KloudPDF operates 100% locally in the user's browser and bundles the following open-source libraries under permissive licences:

| Package | Version | Licence | Role in KloudPDF |
| --- | --- | --- | --- |
| `exceljs` | ^4.4.0 | MIT | Lazy-loaded XLSX generation and `.xlsx` reading |
| `pdfjs-dist` | ^4.10.38 | Apache-2.0 | PDF parsing, text glyph coordinates, vector operators & rendering |
| `pdf-lib` | ^1.17.1 | MIT | Client-side PDF creation, merging, splitting & editing |
| `tesseract.js` | ^7.0.0 | Apache-2.0 | Lazy-loaded local WebAssembly OCR for scanned PDFs |
| `docx` | ^9.16.0 | MIT | DOCX generation (`pdf-to-word`) |
| `docx-preview` | ^0.4.1 | MIT | DOCX visual preview (`word-to-pdf`) |
| `pptxgenjs` | ^4.0.1 | MIT | PPTX slide generation (`pdf-to-pptx`) |
| `dompurify` | ^3.4.18 | Apache-2.0 / MPL-2.0 | HTML sanitization for rich conversions |
| `html2canvas` | ^1.4.1 | MIT | Client-side DOM rasterization for document capture |
| `jszip` | ^3.10.2 | MIT / GPLv3-or-MIT (used under MIT) | ZIP packaging for Batch PDF & archive workflows |
| `lucide-react` | ^0.475.0 | ISC | Interface icons |
| `@pdfsmaller/pdf-encrypt` | ^1.2.0 | MIT | Client-side PDF encryption/protection |
| `react` / `react-dom` | ^18.3.1 | MIT | Application UI runtime |
| `xlsx` | 0.18.5 | Apache-2.0 | Legacy `.xls` binary fallback & legacy `pdfToExcel.ts` fallback |

## Security Note Regarding `xlsx@0.18.5` (SheetJS CE)

`xlsx@0.18.5` carries known upstream advisories (`CVE-2023-30533` Prototype Pollution, `CVE-2024-22363` ReDoS). KloudPDF mitigates exposure as follows:

1. **PDF-to-Excel v3 (`KloudPDF Engine`)** generates `.xlsx` output strictly through lazy-loaded `exceljs` (`MIT`) and never calls `xlsx` for generation or parsing.
2. **Excel-to-PDF (`src/services/conversion/excelToPdf.ts`)** parses `.xlsx` via lazy-loaded `exceljs` and `.csv` via a bounded RFC 4180 parser.
3. **`xlsx`** is lazily imported *only* when opening legacy binary `.xls` files (capped at 25 MB / 10,000 rows per sheet with `__proto__` / `constructor` / `prototype` sheet names filtered and `bookVBA: false`) or if the KloudPDF Engine feature flag is explicitly switched back to the legacy `pdfToExcel.ts` fallback.
