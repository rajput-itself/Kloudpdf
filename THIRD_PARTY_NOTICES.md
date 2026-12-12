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

## Security Note Regarding `xlsx` (SheetJS CE)

`xlsx@0.18.5` (which carried `CVE-2023-30533` Prototype Pollution and `CVE-2024-22363` ReDoS) has been **completely removed** from `package.json` and `package-lock.json`:

1. **PDF-to-Excel v3 (`KloudPDF Engine`)** generates `.xlsx` output strictly through lazy-loaded `exceljs` (`MIT`) and handles CSV via RFC 4180 serialization.
2. **Excel-to-PDF (`src/services/conversion/excelToPdf.ts`)** parses `.xlsx` via lazy-loaded `exceljs`, `.csv` via a bounded RFC 4180 parser, and legacy binary `.xls` (BIFF8 OLE2) via a bounded, prototype-safe pure-TypeScript parser ([xlsBinaryParser.ts](file:///Users/mpa/Desktop/Kloudpdf/src/services/conversion/xlsBinaryParser.ts)).
3. **Legacy Fallback (`src/services/conversion/pdfToExcel.ts`)** writes synchronous `.xlsx` workbooks via a pure-TypeScript OOXML writer ([ooxmlSyncWriter.ts](file:///Users/mpa/Desktop/Kloudpdf/src/services/conversion/ooxmlSyncWriter.ts)) with zero SheetJS dependencies.
