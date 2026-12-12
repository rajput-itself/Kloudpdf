/**
 * KloudPDF Proprietary Engine — Canonical Document Intelligence Types
 * 100% Backendless Client-Side Processing Architecture
 */

export type DocumentClassification = 'digital' | 'scanned' | 'mixed';

export type CanonicalDataType =
  | 'text'
  | 'number'
  | 'currency'
  | 'percentage'
  | 'date'
  | 'identifier'
  | 'formula-escaped'
  | 'empty';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VerticalRule {
  x: number;
  top: number;
  bottom: number;
}

export interface HorizontalRule {
  y: number;
  left: number;
  right: number;
}

export interface FilledRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  fillHex?: string;
}

export interface PageVectorGeometry {
  verticalRules: VerticalRule[];
  horizontalRules: HorizontalRule[];
  filledRects: FilledRect[];
  imageBoxes: Array<{ left: number; top: number; right: number; bottom: number }>;
}

export interface RawTextSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  bold?: boolean;
  italic?: boolean;
  colorHex?: string;
  confidence?: number;
}

export interface CellFormatting {
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  bgColorHex?: string;
  numFmt?: string;
}

export interface CanonicalCell {
  rowIndex: number;
  colIndex: number;
  rowSpan: number;
  colSpan: number;
  bbox: BoundingBox;
  rawText: string;
  typedValue: string | number | Date | null;
  dataType: CanonicalDataType;
  confidence: number;
  source: 'pdf-grid' | 'pdf-text' | 'ocr';
  formatting?: CellFormatting;
}

export interface MergeRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface CanonicalTable {
  id: string;
  pageNumber: number;
  title: string;
  bbox: BoundingBox;
  rowCount: number;
  colCount: number;
  headerRowCount: number;
  columnBoundaries: number[];
  rows: string[][];
  cells: CanonicalCell[];
  merges: MergeRange[];
  lowConfidenceRows: number[];
  confidence: number;
  strategy: 'vector-grid' | 'borderless-projection' | 'hybrid-rules' | 'ocr-table';
  source: 'vector-text' | 'ocr';
  geometry: {
    lines: RawTextSpan[][];
    boundaries: number[];
    pageWidth: number;
    rotation: number;
  };
}

export interface EngineMetrics {
  engineVersion: 'kloudpdf-v3';
  executedInWorker: boolean;
  classification: DocumentClassification;
  totalPages: number;
  digitalPages: number;
  scannedPages: number;
  mixedPages: number;
  tablesDetected: number;
  averageConfidence: number;
  elapsedMs: number;
  usedFallback: boolean;
  fallbackReason?: string;
  peakHeapMb?: number;
}

export type ExcelConversionMode = 'auto' | 'no-ocr' | 'ocr';
export type ExcelWorksheetLayout = 'multiple-sheets' | 'one-sheet';

export interface KloudPdfExcelOptions {
  conversionMode?: ExcelConversionMode;
  enableOcrFallback?: boolean;
  ocrLanguage?: 'eng' | 'hin' | 'spa' | 'fra' | 'deu';
  worksheetLayout?: ExcelWorksheetLayout;
  pageNumbers?: number[];
  useWorker?: boolean;
  onProgress?: (current: number, total: number, status?: string) => void;
  signal?: AbortSignal;
}

export interface KloudPdfExtractionResult {
  tables: CanonicalTable[];
  warnings: string[];
  totalPagesScanned: number;
  metrics: EngineMetrics;
}
