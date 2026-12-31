import type { ProcessedResult, PDFPageInfo, ToolId } from '../../types';
import type { PageReorderItem } from '../pdf/organize';
import type { PageNumberPosition } from '../pdf/pageNumbers';
import type { AnnotationItem } from '../pdf/annotations';
import type { HtmlOrientation, HtmlPageSize } from '../conversion/htmlToPdf';
import type { ExtractedPdfTable } from '../conversion/pdfToExcel';
import type { PptxAspectRatio, PptxConversionMode } from '../conversion/pdfToPptx';

export interface ToolWorkspaceOptionsState {
  pages: PDFPageInfo[];
  splitRange: string;
  globalRotation: number;
  jpgOrientation: 'portrait' | 'landscape' | 'fit';
  jpgMargin: number;
  pngScale: number;
  webpQuality: number;
  htmlCode: string;
  htmlPageSize: HtmlPageSize;
  htmlOrientation: HtmlOrientation;
  htmlMargin: number;
  wordOrientation: 'portrait' | 'landscape';
  wordMargin: number;
  selectedSheets: string[];
  excelOrientation: 'portrait' | 'landscape';
  excelPageSize: 'a4' | 'letter';
  excelFitToWidth: boolean;
  selectedPptxSlides: number[];
  pdfToWordOcr: boolean;
  pdfToWordLang: 'eng' | 'hin' | 'spa' | 'fra' | 'deu';
  extractedTables: ExtractedPdfTable[];
  excelExportFormat: 'xlsx' | 'csv';
  excelConversionMode: 'auto' | 'no-ocr' | 'ocr';
  excelWorksheetLayout: 'multiple-sheets' | 'one-sheet';
  ocrSearchablePdf: boolean;
  ocrLanguage: 'eng' | 'hin' | 'spa' | 'fra' | 'deu';
  pdfToPptxMode: PptxConversionMode;
  pdfToPptxAspect: PptxAspectRatio;
  plainOrMdText: string;
  textPageSize: 'a4' | 'letter';
  textFontSize: number;
  grayscaleMode: 'standard' | 'high-contrast';
  annotations: AnnotationItem[];
  formFieldValues: Record<string, string | boolean>;
  flattenOnSave: boolean;
  deskewManualAngle: number;
  watermarkMode?: 'text' | 'image';
  watermarkText: string;
  watermarkImageFile?: File | null;
  watermarkImageScale?: number;
  watermarkColor: 'gray' | 'red' | 'blue' | 'black';
  watermarkPosition: 'center' | 'top' | 'bottom';
  watermarkOpacity: number;
  watermarkSize: number;
  watermarkRotation?: number;
  pageNumberPosition: PageNumberPosition;
  pageNumberFormat: 'Page {n} of {total}' | 'Page {n}' | '{n}' | '{n} of {total}';
  protectPassword: string;
  protectConfirm: string;
  bookletPaper: 'a4' | 'a3';
  bookletMargin: number;
  bookletGutter: number;
  alternateReverseSecond?: boolean;
  splitHalfDirection?: 'vertical' | 'horizontal';
  splitMaxSizeMb?: number;
  splitTextQuery?: string;
  splitTextMode?: 'contains' | 'changes';
  unlockPassword?: string;
  batesPrefix?: string;
  batesStart?: number;
  batesDigits?: number;
  batesPosition?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
  bookmarksText?: string;
  headerText?: string;
  footerText?: string;
  headerFooterAlign?: 'left' | 'center' | 'right';
  nupPagesPerSheet?: 2 | 4 | 6 | 9;
  nupPaperSize?: 'a4' | 'letter';
  renameTargetName?: string;
  resizeTargetSize?: 'a4' | 'letter' | 'legal' | 'a3';
  resizeMarginPt?: number;
}

export interface ToolExecutionContext {
  toolId: ToolId;
  files: File[];
  primaryFile: File;
  baseName: string;
  options: ToolWorkspaceOptionsState;
  setStatusText: (text: string) => void;
  setProgressDetail: (detail: string) => void;
}

export type ToolHandler = (ctx: ToolExecutionContext) => Promise<ProcessedResult>;

const singlePdf = (blob: Blob, filename: string): ProcessedResult => ({
  blob,
  filename,
  downloadUrl: '',
});

/**
 * Lazy Tool Handler Registry: dynamically loads only the engine needed for the invoked tool.
 */
export const TOOL_HANDLERS: Partial<Record<ToolId, ToolHandler>> = {
  merge: async ({ files, baseName, setStatusText, setProgressDetail }) => {
    if (files.length < 2) throw new Error('Please add at least 2 PDF files to merge.');
    setStatusText('Merging PDF documents...');
    const { mergePdfFiles } = await import('../pdf/merge');
    const blob = await mergePdfFiles(files, {
      onProgress: (cur, tot) => setProgressDetail(`Processing document ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_merged.pdf`);
  },

  split: async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Splitting PDF document...');
    const { splitPdfFile } = await import('../pdf/split');
    let blob: Blob;
    if (options.splitRange.trim()) {
      blob = await splitPdfFile(primaryFile, {
        pageRangeString: options.splitRange,
        onProgress: (cur, tot) => setProgressDetail(`Exporting page ${cur} of ${tot}`),
      });
    } else {
      const selectedIndices = options.pages.filter((p) => p.selected).map((p) => p.pageNumber - 1);
      if (selectedIndices.length === 0) throw new Error('Please specify a page range or select pages.');
      blob = await splitPdfFile(primaryFile, {
        pageIndices: selectedIndices,
        onProgress: (cur, tot) => setProgressDetail(`Exporting page ${cur} of ${tot}`),
      });
    }
    return singlePdf(blob, `${baseName}_split.pdf`);
  },

  organize: async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Saving organized PDF...');
    const { organizePdfFile } = await import('../pdf/organize');
    const pages: PageReorderItem[] = options.pages.map((p) => ({
      originalIndex: p.pageNumber - 1,
      rotation: p.rotation,
    }));
    const blob = await organizePdfFile(primaryFile, {
      pages,
      onProgress: (cur, tot) => setProgressDetail(`Rebuilding page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_organized.pdf`);
  },

  rotate: async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Rotating PDF pages...');
    const { rotatePdfFile } = await import('../pdf/rotate');
    const blob = await rotatePdfFile(primaryFile, {
      angle: options.globalRotation,
      onProgress: (cur, tot) => setProgressDetail(`Rotating page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_rotated.pdf`);
  },

  'remove-pages': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Removing pages from PDF...');
    const keepIndices = options.pages.filter((p) => p.selected).map((p) => p.pageNumber - 1);
    if (keepIndices.length === 0) {
      throw new Error('You cannot remove all pages. Please keep at least one page.');
    }
    const { splitPdfFile } = await import('../pdf/split');
    const blob = await splitPdfFile(primaryFile, {
      pageIndices: keepIndices,
      onProgress: (cur, tot) => setProgressDetail(`Copying page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_removed_pages.pdf`);
  },

  'extract-pages': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Extracting chosen pages...');
    const extractIndices = options.pages.filter((p) => p.selected).map((p) => p.pageNumber - 1);
    if (extractIndices.length === 0 && !options.splitRange.trim()) {
      throw new Error('Please select at least one page to extract.');
    }
    const { splitPdfFile } = await import('../pdf/split');
    const blob = await splitPdfFile(primaryFile, {
      pageIndices: extractIndices.length > 0 ? extractIndices : undefined,
      pageRangeString: extractIndices.length === 0 ? options.splitRange : undefined,
      onProgress: (cur, tot) => setProgressDetail(`Extracting page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_extracted.pdf`);
  },

  'remove-blank-pages': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Removing blank pages...');
    const pagesToRemove = options.pages.filter((p) => p.selected).map((p) => p.pageNumber);
    if (pagesToRemove.length === 0) throw new Error('No blank pages selected for removal.');
    const { removeBlankPagesFromPdf } = await import('../pdf/blankPageDetection');
    const blob = await removeBlankPagesFromPdf(primaryFile, pagesToRemove, (cur, tot) => {
      setProgressDetail(`Processing page removal ${cur} of ${tot}`);
    });
    return singlePdf(blob, `${baseName}_no_blanks.pdf`);
  },

  'booklet-maker': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Generating booklet imposition...');
    const { createBookletPdf } = await import('../pdf/booklet');
    const blob = await createBookletPdf(primaryFile, {
      paperSize: options.bookletPaper,
      margin: options.bookletMargin,
      gutter: options.bookletGutter,
      onProgress: (cur, tot) => setProgressDetail(`Arranging sheet ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_booklet.pdf`);
  },

  'jpg-to-pdf': async ({ files, options, setStatusText, setProgressDetail }) => {
    setStatusText('Converting images to PDF...');
    const { convertJpgToPdf } = await import('../pdf/convert');
    const blob = await convertJpgToPdf(files, {
      orientation: options.jpgOrientation,
      margin: options.jpgMargin,
      onProgress: (cur, tot) => setProgressDetail(`Converting image ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${files[0]?.name.replace(/\.[^/.]+$/, '') || 'document'}_converted.pdf`);
  },

  'webp-to-pdf': async (ctx) => TOOL_HANDLERS['jpg-to-pdf']!(ctx),

  'pdf-to-jpg': async ({ primaryFile, setStatusText, setProgressDetail }) => {
    setStatusText('Rendering PDF pages to JPG...');
    const { convertPdfToJpg } = await import('../pdf/convert');
    const { blob, filename } = await convertPdfToJpg(primaryFile, (cur, tot) => {
      setProgressDetail(`Rendering page ${cur} of ${tot}`);
    });
    return singlePdf(blob, filename);
  },

  'pdf-to-png': async ({ primaryFile, options, setStatusText, setProgressDetail }) => {
    setStatusText('Rendering PDF pages to PNG...');
    const { convertPdfToImages } = await import('../conversion/pdfToImages');
    const selectedPageNums = options.pages.filter((p) => p.selected).map((p) => p.pageNumber);
    const res = await convertPdfToImages(primaryFile, {
      format: 'png',
      scale: options.pngScale,
      pageNumbers: selectedPageNums.length > 0 ? selectedPageNums : undefined,
      onProgress: (cur, tot) => setProgressDetail(`Converting page ${cur} of ${tot} to PNG`),
    });
    return {
      blob: res.zipBlob || res.items[0]!.blob,
      filename: res.zipFilename || res.items[0]!.filename,
      downloadUrl: '',
      imageItems: res.items,
    };
  },

  'pdf-to-webp': async ({ primaryFile, options, setStatusText, setProgressDetail }) => {
    setStatusText('Compressing PDF pages to WebP...');
    const { convertPdfToImages } = await import('../conversion/pdfToImages');
    const selectedPageNums = options.pages.filter((p) => p.selected).map((p) => p.pageNumber);
    const res = await convertPdfToImages(primaryFile, {
      format: 'webp',
      quality: options.webpQuality,
      pageNumbers: selectedPageNums.length > 0 ? selectedPageNums : undefined,
      onProgress: (cur, tot) => setProgressDetail(`Compressing page ${cur} of ${tot} to WebP`),
    });
    return {
      blob: res.zipBlob || res.items[0]!.blob,
      filename: res.zipFilename || res.items[0]!.filename,
      downloadUrl: '',
      imageItems: res.items,
    };
  },

  'html-to-pdf': async ({ baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Rendering HTML to PDF...');
    const { convertHtmlToPdf } = await import('../conversion/htmlToPdf');
    const blob = await convertHtmlToPdf(options.htmlCode, {
      pageSize: options.htmlPageSize,
      orientation: options.htmlOrientation,
      margin: options.htmlMargin,
      onProgress: (cur, tot) => setProgressDetail(`Rendering document slice ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName || 'document'}.pdf`);
  },

  'word-to-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Converting Word document to PDF...');
    const { convertWordToPdf } = await import('../conversion/wordToPdf');
    const blob = await convertWordToPdf(primaryFile, {
      orientation: options.wordOrientation,
      margin: options.wordMargin,
      onProgress: (cur, tot) => setProgressDetail(`Rendering Word page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}.pdf`);
  },

  'excel-to-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Converting Excel spreadsheet to PDF...');
    const { convertExcelToPdf } = await import('../conversion/excelToPdf');
    const blob = await convertExcelToPdf(primaryFile, {
      sheetNames: options.selectedSheets.length > 0 ? options.selectedSheets : undefined,
      orientation: options.excelOrientation,
      pageSize: options.excelPageSize,
      fitToWidth: options.excelFitToWidth,
      onProgress: (cur, tot) => setProgressDetail(`Rendering worksheet ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}.pdf`);
  },

  'powerpoint-to-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Extracting and rendering PowerPoint slides...');
    const { convertPowerPointToPdf } = await import('../conversion/powerpointToPdf');
    const blob = await convertPowerPointToPdf(primaryFile, {
      slideNumbers: options.selectedPptxSlides.length > 0 ? options.selectedPptxSlides : undefined,
      onProgress: (cur, tot) => setProgressDetail(`Rendering slide ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}.pdf`);
  },

  'pdf-to-word': async ({ primaryFile, options, setStatusText, setProgressDetail }) => {
    setStatusText('Reconstructing DOCX document...');
    const { convertPdfToWord } = await import('../conversion/pdfToWord');
    const selectedPageNums = options.pages.filter((p) => p.selected).map((p) => p.pageNumber);
    const wordRes = await convertPdfToWord(primaryFile, {
      enableOcrFallback: options.pdfToWordOcr,
      ocrLanguage: options.pdfToWordLang,
      pageNumbers: selectedPageNums.length > 0 ? selectedPageNums : undefined,
      onProgress: (cur, tot, status) => setProgressDetail(status || `Processing page ${cur} of ${tot}`),
    });
    return singlePdf(wordRes.blob, wordRes.filename);
  },

  'pdf-to-excel': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText(`Generating ${options.excelExportFormat.toUpperCase()} spreadsheet...`);
    const {
      extractTablesWithKloudPdfEngine,
      exportSpreadsheetWithKloudPdfEngine,
    } = await import('../../engine/kloudpdf');
    let tablesToExport = options.extractedTables;
    if (tablesToExport.length === 0) {
      const extRes = await extractTablesWithKloudPdfEngine(primaryFile, {
        conversionMode: options.excelConversionMode,
        enableOcrFallback: options.excelConversionMode !== 'no-ocr' && options.ocrSearchablePdf,
        ocrLanguage: options.ocrLanguage,
        onProgress: (cur, tot, st) => setProgressDetail(st || `Scanning page ${cur} of ${tot}`),
      });
      tablesToExport = extRes.tables;
    }
    const canonicalTables = tablesToExport.map((t) => {
      const existing = t as Partial<import('../../engine/kloudpdf').CanonicalTable>;
      return {
        id: t.id,
        pageNumber: t.pageNumber,
        title: t.title,
        bbox: existing.bbox ?? { x: 0, y: 0, width: t.geometry?.pageWidth ?? 595, height: 842 },
        rowCount: t.rows.length,
        colCount: t.rows[0]?.length ?? 0,
        headerRowCount: existing.headerRowCount ?? 1,
        columnBoundaries: existing.columnBoundaries ?? t.geometry?.boundaries ?? [],
        rows: t.rows,
        cells: existing.cells ?? [],
        merges: existing.merges ?? [],
        lowConfidenceRows: t.lowConfidenceRows,
        confidence: existing.confidence ?? (t.lowConfidenceRows.length > 0 ? 0.72 : 0.92),
        strategy: existing.strategy ?? (t.source === 'ocr' ? 'ocr-table' : 'borderless-projection'),
        source: t.source,
        geometry: t.geometry ?? { lines: [], boundaries: [], pageWidth: 595, rotation: 0 },
      };
    });
    const exported = await exportSpreadsheetWithKloudPdfEngine(
      canonicalTables,
      options.excelExportFormat,
      baseName,
      options.excelWorksheetLayout
    );
    return singlePdf(exported.blob, exported.filename);
  },

  'pdf-to-pptx': async ({ primaryFile, options, setStatusText, setProgressDetail }) => {
    setStatusText('Converting PDF pages to PowerPoint slides...');
    const { convertPdfToPptx } = await import('../conversion/pdfToPptx');
    const selectedPageNums = options.pages.filter((p) => p.selected).map((p) => p.pageNumber);
    const pptxRes = await convertPdfToPptx(primaryFile, {
      mode: options.pdfToPptxMode,
      aspectRatio: options.pdfToPptxAspect,
      pageNumbers: selectedPageNums.length > 0 ? selectedPageNums : undefined,
      onProgress: (cur, tot, st) => setProgressDetail(st || `Building slide ${cur} of ${tot}`),
    });
    return singlePdf(pptxRes.blob, pptxRes.filename);
  },

  'text-to-pdf': async ({ toolId, baseName, options, setStatusText }) => {
    setStatusText('Generating crisp vector PDF...');
    const { convertTextOrMarkdownToPdf } = await import('../conversion/textAndMarkdownToPdf');
    const blob = await convertTextOrMarkdownToPdf(options.plainOrMdText, {
      pageSize: options.textPageSize,
      fontSize: options.textFontSize,
      isMarkdown: toolId === 'markdown-to-pdf',
    });
    return singlePdf(blob, `${baseName || 'document'}.pdf`);
  },

  'markdown-to-pdf': async (ctx) => TOOL_HANDLERS['text-to-pdf']!(ctx),

  'pdf-to-text': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Extracting text content...');
    const { extractTextFromPdf } = await import('../pdf/textExtraction');
    const selectedPageNums = options.pages.filter((p) => p.selected).map((p) => p.pageNumber);
    const textResult = await extractTextFromPdf(primaryFile, {
      pageNumbers: selectedPageNums.length > 0 ? selectedPageNums : undefined,
      onProgress: (cur, tot) => setProgressDetail(`Extracting text from page ${cur} of ${tot}`),
    });
    return {
      blob: new Blob([textResult.fullText], { type: 'text/plain;charset=utf-8' }),
      filename: `${baseName}_text.txt`,
      downloadUrl: '',
      textOutput: textResult.fullText,
    };
  },

  'grayscale-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Converting document to grayscale...');
    const { convertPdfToGrayscale } = await import('../pdf/grayscale');
    const blob = await convertPdfToGrayscale(primaryFile, {
      mode: options.grayscaleMode,
      onProgress: (cur, tot) => setProgressDetail(`Converting page ${cur} of ${tot} to grayscale`),
    });
    return singlePdf(blob, `${baseName}_grayscale.pdf`);
  },

  'annotate-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    if (options.annotations.length === 0) {
      throw new Error('Please add at least one annotation or drawing to the document.');
    }
    setStatusText('Applying annotations to PDF...');
    const { applyAnnotationsToPdf } = await import('../pdf/annotations');
    const blob = await applyAnnotationsToPdf(primaryFile, options.annotations, (cur, tot) => {
      setProgressDetail(`Saving annotations on page ${cur} of ${tot}`);
    });
    return singlePdf(blob, `${baseName}_annotated.pdf`);
  },

  'fill-forms': async ({ primaryFile, baseName, options, setStatusText }) => {
    setStatusText('Saving filled form values...');
    const { saveFilledPdfForm } = await import('../pdf/forms');
    const blob = await saveFilledPdfForm(primaryFile, options.formFieldValues, {
      flatten: options.flattenOnSave,
    });
    return singlePdf(blob, `${baseName}_filled.pdf`);
  },

  'flatten-pdf': async ({ primaryFile, baseName, setStatusText }) => {
    setStatusText('Flattening PDF form fields and annotations...');
    const { flattenPdfDocument } = await import('../pdf/flatten');
    const blob = await flattenPdfDocument(primaryFile);
    return singlePdf(blob, `${baseName}_flattened.pdf`);
  },

  'deskew-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Deskewing pages...');
    const { deskewPdfDocument } = await import('../pdf/deskew');
    const blob = await deskewPdfDocument(primaryFile, {
      manualAngle: options.deskewManualAngle,
      onProgress: (cur, tot) => setProgressDetail(`Deskewing page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_deskewed.pdf`);
  },

  watermark: async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    const mode = options.watermarkMode ?? 'text';
    if (mode === 'text' && !options.watermarkText.trim()) {
      throw new Error('Please enter watermark text.');
    }
    if (mode === 'image' && !options.watermarkImageFile) {
      throw new Error('Please select a watermark image file (PNG, JPG, or WebP).');
    }
    setStatusText('Applying watermark...');
    const { addWatermarkToPdf } = await import('../pdf/watermark');
    const blob = await addWatermarkToPdf(primaryFile, {
      mode,
      text: options.watermarkText,
      imageFile: options.watermarkImageFile || undefined,
      imageScale: options.watermarkImageScale,
      fontSize: options.watermarkSize,
      color: options.watermarkColor,
      position: options.watermarkPosition,
      opacity: options.watermarkOpacity,
      rotation: options.watermarkRotation,
      onProgress: (cur, tot) => setProgressDetail(`Watermarking page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_watermarked.pdf`);
  },

  'page-numbers': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Inserting page numbers...');
    const { addPageNumbersToPdf } = await import('../pdf/pageNumbers');
    const blob = await addPageNumbersToPdf(primaryFile, {
      position: options.pageNumberPosition,
      format: options.pageNumberFormat,
      onProgress: (cur, tot) => setProgressDetail(`Numbering page ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_numbered.pdf`);
  },

  protect: async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    if (!options.protectPassword) throw new Error('Please enter a password.');
    if (options.protectPassword !== options.protectConfirm) {
      throw new Error('Passwords do not match. Please verify your password.');
    }
    if (options.protectPassword.length < 4) {
      throw new Error('Password must be at least 4 characters.');
    }
    setStatusText('Encrypting PDF document...');
    const { protectPdfFile } = await import('../pdf/protect');
    const blob = await protectPdfFile(primaryFile, {
      password: options.protectPassword,
      onProgress: (cur, tot) => setProgressDetail(`Encrypting block ${cur} of ${tot}`),
    });
    return singlePdf(blob, `${baseName}_protected.pdf`);
  },

  'alternate-mix': async ({ files, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Alternating and mixing PDF pages...');
    const { alternateAndMixPdfs } = await import('../pdf/advancedSplitAndMix');
    const blob = await alternateAndMixPdfs(files, {
      reverseSecond: options.alternateReverseSecond,
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_mixed.pdf`);
  },

  'split-by-bookmarks': async ({ primaryFile, baseName, setStatusText, setProgressDetail }) => {
    setStatusText('Splitting PDF by outline bookmarks...');
    const { splitPdfByBookmarks } = await import('../pdf/advancedSplitAndMix');
    const res = await splitPdfByBookmarks(primaryFile, {
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(res.blob, `${baseName}_chapters.zip`);
  },

  'split-in-half': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Splitting PDF pages in half...');
    const { splitPdfInHalf } = await import('../pdf/advancedSplitAndMix');
    const blob = await splitPdfInHalf(primaryFile, {
      direction: options.splitHalfDirection ?? 'vertical',
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_split_half.pdf`);
  },

  'split-by-size': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Splitting PDF by target file size...');
    const { splitPdfBySize } = await import('../pdf/advancedSplitAndMix');
    const res = await splitPdfBySize(primaryFile, {
      maxSizeMb: options.splitMaxSizeMb ?? 2,
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(res.blob, `${baseName}_parts.zip`);
  },

  'split-by-text': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Scanning text and splitting PDF...');
    const { splitPdfByText } = await import('../pdf/advancedSplitAndMix');
    const res = await splitPdfByText(primaryFile, {
      query: options.splitTextQuery ?? '',
      mode: options.splitTextMode ?? 'contains',
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(res.blob, `${baseName}_split_text.zip`);
  },

  'unlock-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Unlocking PDF document...');
    const { unlockPdfFile } = await import('../pdf/advancedOrganizeAndResize');
    const blob = await unlockPdfFile(primaryFile, {
      password: options.unlockPassword,
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_unlocked.pdf`);
  },

  'bates-numbering': async ({ files, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Applying Bates numbering...');
    const { applyBatesNumbering } = await import('../pdf/advancedEditAndStamp');
    const res = await applyBatesNumbering(files, {
      prefix: options.batesPrefix ?? 'DOC-',
      startNumber: options.batesStart ?? 1,
      digits: options.batesDigits ?? 6,
      position: options.batesPosition ?? 'bottom-right',
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(res.blob, res.isZip ? `${baseName}_bates.zip` : `${baseName}_bates.pdf`);
  },

  'create-bookmarks': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Creating PDF outline bookmarks...');
    const { createPdfBookmarks } = await import('../pdf/advancedEditAndStamp');
    const lines = (options.bookmarksText ?? '').split(/\r?\n/);
    const parsed = lines
      .map((line) => {
        const match = line.match(/^\s*(\d+)\s*[:|-]\s*(.+)$/);
        if (!match) return null;
        return { pageNumber: parseInt(match[1]!, 10), title: match[2]!.trim() };
      })
      .filter((x): x is { pageNumber: number; title: string } => x !== null);
    const blob = await createPdfBookmarks(primaryFile, parsed, {
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_bookmarked.pdf`);
  },

  'extract-images': async ({ primaryFile, baseName, setStatusText, setProgressDetail }) => {
    setStatusText('Extracting embedded images from PDF...');
    const { extractImagesFromPdf } = await import('../pdf/advancedOrganizeAndResize');
    const res = await extractImagesFromPdf(primaryFile, {
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(res.blob, `${baseName}_images.zip`);
  },

  'header-footer': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Applying headers and footers...');
    const { applyHeaderFooter } = await import('../pdf/advancedEditAndStamp');
    const blob = await applyHeaderFooter(primaryFile, {
      headerText: options.headerText,
      footerText: options.footerText,
      align: options.headerFooterAlign ?? 'center',
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_header_footer.pdf`);
  },

  'nup-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Creating N-up PDF layout...');
    const { createNupPdf } = await import('../pdf/advancedOrganizeAndResize');
    const blob = await createNupPdf(primaryFile, {
      pagesPerSheet: options.nupPagesPerSheet ?? 4,
      paperSize: options.nupPaperSize ?? 'a4',
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_${options.nupPagesPerSheet ?? 4}up.pdf`);
  },

  'rename-pdf': async ({ primaryFile, baseName, options, setStatusText }) => {
    setStatusText('Preparing renamed PDF...');
    const { renamePdfFile } = await import('../pdf/advancedEditAndStamp');
    const res = await renamePdfFile(primaryFile, options.renameTargetName || baseName);
    return singlePdf(res.blob, res.filename);
  },

  'repair-pdf': async ({ primaryFile, baseName, setStatusText, setProgressDetail }) => {
    setStatusText('Repairing PDF structure...');
    const { repairPdfFile } = await import('../pdf/advancedOrganizeAndResize');
    const blob = await repairPdfFile(primaryFile, {
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_repaired.pdf`);
  },

  'resize-pdf': async ({ primaryFile, baseName, options, setStatusText, setProgressDetail }) => {
    setStatusText('Resizing PDF pages...');
    const { resizePdfPages } = await import('../pdf/advancedOrganizeAndResize');
    const blob = await resizePdfPages(primaryFile, {
      targetSize: options.resizeTargetSize ?? 'a4',
      marginPt: options.resizeMarginPt ?? 18,
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(blob, `${baseName}_resized.pdf`);
  },

  'remove-annotations': async ({ primaryFile, baseName, setStatusText, setProgressDetail }) => {
    setStatusText('Removing PDF annotations...');
    const { removePdfAnnotations } = await import('../pdf/advancedEditAndStamp');
    const res = await removePdfAnnotations(primaryFile, {
      onProgress: (_cur, _tot, st) => st && setProgressDetail(st),
    });
    return singlePdf(res.blob, `${baseName}_clean.pdf`);
  },
};
