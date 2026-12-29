import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, degrees } from 'pdf-lib';
import { ToolDefinition, ToolId } from '../../types';
import {
  EditorObject,
  EditorToolMode,
  PageDimension,
  ExistingTextItem,
  ExistingImageItem,
  ContentEditState,
  StandardFontFamily,
} from '../../types/editor';
import { EditorTopBar } from './EditorTopBar';
import { EditorSidebar } from './EditorSidebar';
import { EditorToolbar } from './EditorToolbar';
import { EditorContextBar } from './EditorContextBar';
import { EditorCanvas } from './EditorCanvas';
import { SignatureModal } from './SignatureModal';
import { FindReplaceModal } from './FindReplaceModal';
import { BeforeAfterModal } from './BeforeAfterModal';
import { OcrCorrectionModal } from './OcrCorrectionModal';
import { FormFillModal } from './FormFillModal';
import { MetadataModal } from './MetadataModal';
import { ValidationModal } from './ValidationModal';
import { CropModal, CropInsets } from './CropModal';
import { ImageCropModal } from './ImageCropModal';
import { FileUpload } from '../FileUpload/FileUpload';
import { ToolPageLayout } from '../tools/ToolPageLayout';
import { loadPdfDocument, renderPageToDataUrl } from '../../services/pdf/render';
import { exportEditedPdf } from '../../services/pdf/editorExport';
import {
  extractPageExistingContent,
  findTextOccurrences,
  applyFindAndReplace,
} from '../../services/pdf/contentEditorEngine';
import { inspectPdfForm } from '../../services/pdf/forms';
import { flattenPdfDocument } from '../../services/pdf/flatten';
import { detectScannedPage, OcrLineItem } from '../../services/pdf/ocr';
import { downloadBlob } from '../../utils/file';
import {
  saveSessionState,
  loadSessionState,
  clearSessionState,
  saveWorkspaceFiles,
  loadWorkspaceFiles,
  clearWorkspaceFiles,
} from '../../utils/sessionState';
import {
  EditorDeltaCommand,
  applyDeltaCommand,
  createDeltaCommand,
} from '../../utils/historyStack';
import { AlertCircle, ScanText } from 'lucide-react';
import { SkeletonPDFPreview } from '../common/Skeleton/Skeleton';
import { setWorkspaceBusy } from '../../services/updates/updateCoordinator';
import './PDFEditorWorkspace.css';

interface PDFEditorWorkspaceProps {
  tool: ToolDefinition;
  onBack: () => void;
  onSelectTool?: (toolId: ToolId) => void;
  initialFile?: File;
}

const MAX_HISTORY_LENGTH = 30;

export const PDFEditorWorkspace: React.FC<PDFEditorWorkspaceProps> = ({
  tool,
  onBack,
  onSelectTool,
  initialFile,
}) => {
  // Document state
  const [file, setFile] = useState<File | null>(initialFile || null);
  const [originalBuffer, setOriginalBuffer] = useState<ArrayBuffer | null>(null);
  const [originalPdfBytes, setOriginalPdfBytes] = useState<Uint8Array | null>(null);
  const originalBytesRef = useRef<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageDimensions, setPageDimensions] = useState<PageDimension[]>([]);
  const [pageThumbnails, setPageThumbnails] = useState<Record<number, string>>({});
  const [currentPage, setCurrentPage] = useState<number>(() =>
    loadSessionState<number>('editor_currentPage', 1)
  );
  const [zoom, setZoom] = useState<number>(() => {
    const defaultZoom = typeof window !== 'undefined' && window.innerWidth < 768 ? 0.6 : 1.0;
    return loadSessionState<number>('editor_zoom', defaultZoom);
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    const defaultCollapsed = typeof window !== 'undefined' ? window.innerWidth < 900 : false;
    return loadSessionState<boolean>('editor_sidebarCollapsed', defaultCollapsed);
  });

  // Phase 4: Form, Metadata, Validation, Crop, Toast state
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [isMetadataModalOpen, setIsMetadataModalOpen] = useState(false);
  const [isValidationModalOpen, setIsValidationModalOpen] = useState(false);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [hasAcroForm, setHasAcroForm] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(() => !initialFile);
  const clipboardObjectRef = useRef<EditorObject | null>(null);

  // Editing state (Phase 1)
  const [activeMode, setActiveMode] = useState<EditorToolMode>(() =>
    loadSessionState<EditorToolMode>('editor_activeMode', 'select')
  );
  const [objects, setObjects] = useState<EditorObject[]>(() =>
    loadSessionState<EditorObject[]>('editor_objects', [])
  );
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  // Editing state (Phase 2: True Content Editing)
  const [existingTexts, setExistingTexts] = useState<Record<number, ExistingTextItem[]>>({});
  const [existingImages, setExistingImages] = useState<Record<number, ExistingImageItem[]>>({});
  const [contentEdits, setContentEdits] = useState<ContentEditState>(() =>
    loadSessionState<ContentEditState>('editor_contentEdits', {
      modifiedTexts: {},
      modifiedImages: {},
    })
  );
  const [selectedExistingTextId, setSelectedExistingTextId] = useState<string | null>(null);
  const [selectedExistingImageId, setSelectedExistingImageId] = useState<string | null>(null);

  // Find & Replace state
  const [isFindReplaceOpen, setIsFindReplaceOpen] = useState(false);
  const [findMatches, setFindMatches] = useState<ExistingTextItem[]>([]);
  const [currentMatchIdx, setCurrentMatchIdx] = useState(0);

  // Before & After state
  const [isBeforeAfterOpen, setIsBeforeAfterOpen] = useState(false);
  const [editedPreviewUrl, setEditedPreviewUrl] = useState<string | undefined>(undefined);

  // OCR Scanned Text Modal state (Phase 3)
  const [isOcrModalOpen, setIsOcrModalOpen] = useState(false);
  const [isScannedPageDetected, setIsScannedPageDetected] = useState(false);

  // Undo / Redo History (compact delta commands across overlay objects and content edits)
  const [past, setPast] = useState<EditorDeltaCommand[]>([]);
  const [future, setFuture] = useState<EditorDeltaCommand[]>([]);

  // Pending image crop modal state (on upload or re-cropping selected image)
  const [pendingCropImage, setPendingCropImage] = useState<{
    dataUrl: string;
    mimeType: 'image/png' | 'image/jpeg';
    width: number;
    height: number;
    editingObjectId?: string;
  } | null>(null);
  const interactionStartObjectsRef = useRef<EditorObject[] | null>(null);
  const interactionStartContentRef = useRef<ContentEditState | null>(null);
  const objectsRef = useRef<EditorObject[]>(objects);
  objectsRef.current = objects;
  const contentEditsRef = useRef<ContentEditState>(contentEdits);
  contentEditsRef.current = contentEdits;

  // Modals & UI feedback
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgressMsg, setExportProgressMsg] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // File loading lock & session hydration flag
  const isLoadingRef = useRef(false);
  const hasRestoredSessionRef = useRef(false);

  useEffect(() => {
    saveSessionState('editor_currentPage', currentPage);
  }, [currentPage]);

  useEffect(() => {
    saveSessionState('editor_zoom', zoom);
  }, [zoom]);

  useEffect(() => {
    saveSessionState('editor_sidebarCollapsed', isSidebarCollapsed);
  }, [isSidebarCollapsed]);

  useEffect(() => {
    saveSessionState('editor_activeMode', activeMode);
  }, [activeMode]);

  useEffect(() => {
    saveSessionState('editor_objects', objects);
  }, [objects]);

  useEffect(() => {
    saveSessionState('editor_contentEdits', contentEdits);
  }, [contentEdits]);

  // Protect active editing/export sessions from silent auto-reload
  useEffect(() => {
    const busy =
      Boolean(file || pdfDoc || isExporting || objects.length > 0) ||
      Object.keys(contentEdits.modifiedTexts).length > 0 ||
      Object.keys(contentEdits.modifiedImages).length > 0;
    setWorkspaceBusy('editor', busy);
    return () => setWorkspaceBusy('editor', false);
  }, [file, pdfDoc, isExporting, objects.length, contentEdits]);

  // Load and parse PDF document from in-memory byte buffer
  const loadDocumentFromBytes = useCallback(
    async (
      bytesData: Uint8Array,
      filename?: string,
      options?: { preserveSession?: boolean }
    ) => {
      isLoadingRef.current = true;
      setErrorMessage(null);

      try {
        const cleanBytes = new Uint8Array(bytesData.slice());
        setOriginalPdfBytes(cleanBytes);
        originalBytesRef.current = cleanBytes;
        setOriginalBuffer(cleanBytes.buffer.slice(0));

        const loadedPdf = await loadPdfDocument(cleanBytes.slice());
        setPdfDoc(loadedPdf);

        const numPages = loadedPdf.numPages;
        const dims: PageDimension[] = [];

        for (let i = 1; i <= numPages; i++) {
          const page = await loadedPdf.getPage(i);
          const viewport = page.getViewport({ scale: 1 });
          dims.push({
            pageNumber: i,
            width: viewport.width,
            height: viewport.height,
            rotation: (page.rotate || 0) % 360,
          });
        }

        setPageDimensions(dims);
        const resolvedName = filename || 'document.pdf';
        const nextFile = new File([cleanBytes.slice()], resolvedName, { type: 'application/pdf' });
        void saveWorkspaceFiles('editor', [nextFile]);
        if (filename) {
          setFile(nextFile);
        }
        if (options?.preserveSession) {
          setCurrentPage((prev) => Math.max(1, Math.min(prev, numPages)));
        } else {
          setObjects([]);
          setContentEdits({ modifiedTexts: {}, modifiedImages: {} });
          setPast([]);
          setFuture([]);
          setSelectedObjectId(null);
          setSelectedExistingTextId(null);
          setSelectedExistingImageId(null);
          clearSessionState('editor_scrollTop');
        }

        // Inspect AcroForms presence
        try {
          const formCheck = await inspectPdfForm(cleanBytes.slice());
          setHasAcroForm(formCheck.fields.length > 0);
        } catch {
          setHasAcroForm(false);
        }

        // Auto-fit initial zoom on mobile screens
        if (!options?.preserveSession && typeof window !== 'undefined' && window.innerWidth < 768 && dims[0]) {
          const availWidth = window.innerWidth - 32;
          const initialFitZoom = Math.max(0.4, Math.min(1.0, availWidth / dims[0].width));
          setZoom(Number(initialFitZoom.toFixed(2)));
        }

      // Render initial thumbnails immediately; remaining pages render lazily on navigation
      setPageThumbnails({});
      for (let i = 1; i <= Math.min(numPages, 10); i++) {
        try {
          const thumbUrl = await renderPageToDataUrl(loadedPdf, i, 0.25);
          setPageThumbnails((prev) => ({ ...prev, [i]: thumbUrl }));
        } catch (thumbErr) {
          console.warn(`Thumbnail generation failed for page ${i}:`, thumbErr);
        }
      }

      // Extract existing content for each page (Phase 2)
      const textsMap: Record<number, ExistingTextItem[]> = {};
      const imagesMap: Record<number, ExistingImageItem[]> = {};

      for (let i = 1; i <= numPages; i++) {
        const dim = dims[i - 1]!;
        try {
          const content = await extractPageExistingContent(
            loadedPdf,
            i,
            dim.height,
            dim.width,
            dim.rotation
          );
          textsMap[i] = content.texts;
          imagesMap[i] = content.images;
        } catch (extErr) {
          console.warn(`Content extraction failed for page ${i}:`, extErr);
          textsMap[i] = [];
          imagesMap[i] = [];
        }
      }

      setExistingTexts(textsMap);
      setExistingImages(imagesMap);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load PDF document';
      setErrorMessage(`Could not open document: ${msg}`);
      setPdfDoc(null);
    } finally {
      isLoadingRef.current = false;
    }
  }, []);

  // Load and parse PDF document from selected File
  const loadDocument = useCallback(
    async (selectedFile: File, options?: { preserveSession?: boolean }) => {
      if (isLoadingRef.current) return;
      try {
        const buffer = await selectedFile.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        await loadDocumentFromBytes(bytes, selectedFile.name, options);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to read file';
        setErrorMessage(`Could not read file: ${msg}`);
      }
    },
    [loadDocumentFromBytes]
  );

  // Handle initialFile prop or restore persisted editor session
  useEffect(() => {
    if (initialFile && !pdfDoc) {
      hasRestoredSessionRef.current = true;
      setIsRestoringSession(false);
      loadDocument(initialFile);
      return;
    }
    if (!hasRestoredSessionRef.current && !pdfDoc) {
      hasRestoredSessionRef.current = true;
      loadWorkspaceFiles('editor').then((saved) => {
        if (saved[0]) {
          loadDocument(saved[0], { preserveSession: true });
        }
        setIsRestoringSession(false);
      });
    }
  }, [initialFile, pdfDoc, loadDocument]);

  const handleBackToTools = onBack;

  // Persist and restore .editor-canvas-viewport scroll position
  useEffect(() => {
    if (!pdfDoc) return;
    const viewport = document.querySelector<HTMLElement>('.editor-canvas-viewport');
    if (!viewport) return;

    const savedScroll = loadSessionState<number>('editor_scrollTop', 0);
    let rafId = 0;
    if (savedScroll > 0) {
      rafId = window.requestAnimationFrame(() => {
        viewport.scrollTop = savedScroll;
      });
    }

    let timer: number | undefined;
    const handleScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        saveSessionState('editor_scrollTop', Math.round(viewport.scrollTop));
      }, 100);
    };
    const saveNow = () => {
      saveSessionState('editor_scrollTop', Math.round(viewport.scrollTop));
    };

    viewport.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', saveNow);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      viewport.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', saveNow);
    };
  }, [pdfDoc, pageDimensions.length]);

  // Clean up PDF resources on unmount
  useEffect(() => {
    return () => {
      if (pdfDoc) {
        pdfDoc.destroy();
      }
    };
  }, [pdfDoc]);

  // Unsaved changes warning
  const hasContentEdits =
    Object.keys(contentEdits.modifiedTexts).length > 0 ||
    Object.keys(contentEdits.modifiedImages).length > 0;
  const hasEdits = objects.length > 0 || hasContentEdits;

  // History Helper: Commit compact delta command to Undo stack
  const commitToHistory = useCallback(
    (newObjects: EditorObject[] = objects, newContentEdits: ContentEditState = contentEdits) => {
      const cmd = createDeltaCommand({ objects, contentEdits }, { objects: newObjects, contentEdits: newContentEdits });
      if (!cmd) return;
      setPast((prevPast) => {
        const updated = [...prevPast, cmd];
        return updated.length > MAX_HISTORY_LENGTH
          ? updated.slice(updated.length - MAX_HISTORY_LENGTH)
          : updated;
      });
      setFuture([]);
      setObjects(newObjects);
      setContentEdits(newContentEdits);
    },
    [objects, contentEdits]
  );

  // Undo Action
  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const cmd = past[past.length - 1]!;
    const reverted = applyDeltaCommand({ objects, contentEdits }, cmd, 'undo');

    setFuture((prevFuture) => [cmd, ...prevFuture]);
    setPast(past.slice(0, past.length - 1));
    setObjects(reverted.objects);
    setContentEdits(reverted.contentEdits);

    if (selectedObjectId && !reverted.objects.some((o) => o.id === selectedObjectId)) {
      setSelectedObjectId(null);
    }
  }, [past, objects, contentEdits, selectedObjectId]);

  // Redo Action
  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const cmd = future[0]!;
    const reapplied = applyDeltaCommand({ objects, contentEdits }, cmd, 'redo');

    setPast((prevPast) => [...prevPast, cmd]);
    setFuture(future.slice(1));
    setObjects(reapplied.objects);
    setContentEdits(reapplied.contentEdits);
  }, [future, objects, contentEdits]);

  // Phase 2: Update existing text (optionally defer history commit during typing until blur)
  const handleUpdateExistingText = useCallback(
    (updated: ExistingTextItem, commit: boolean = true) => {
      if (!commit && !interactionStartContentRef.current) {
        interactionStartContentRef.current = contentEditsRef.current;
      }
      const nextEdits: ContentEditState = {
        ...contentEditsRef.current,
        modifiedTexts: {
          ...contentEditsRef.current.modifiedTexts,
          [updated.id]: updated,
        },
      };
      if (commit) {
        interactionStartContentRef.current = null;
        commitToHistory(objectsRef.current, nextEdits);
      } else {
        setContentEdits(nextEdits);
      }
    },
    [commitToHistory]
  );

  const handleFlushExistingTextHistory = useCallback(() => {
    const startContent = interactionStartContentRef.current;
    if (!startContent) return;
    interactionStartContentRef.current = null;
    const cmd = createDeltaCommand(
      { objects: objectsRef.current, contentEdits: startContent },
      { objects: objectsRef.current, contentEdits: contentEditsRef.current }
    );
    if (!cmd) return;
    setPast((prevPast) => {
      const updated = [...prevPast, cmd];
      return updated.length > MAX_HISTORY_LENGTH
        ? updated.slice(updated.length - MAX_HISTORY_LENGTH)
        : updated;
    });
    setFuture([]);
  }, []);

  // Phase 2: Delete existing text
  const handleDeleteExistingText = useCallback(
    (id: string) => {
      let item: ExistingTextItem | undefined = contentEdits.modifiedTexts[id];
      if (!item) {
        for (const list of Object.values(existingTexts)) {
          const found = list.find((t) => t.id === id);
          if (found) {
            item = found;
            break;
          }
        }
      }
      if (!item) return;

      const deletedItem: ExistingTextItem = {
        ...item,
        isDeleted: true,
        isModified: true,
      };

      const nextEdits: ContentEditState = {
        ...contentEdits,
        modifiedTexts: {
          ...contentEdits.modifiedTexts,
          [id]: deletedItem,
        },
      };
      commitToHistory(objects, nextEdits);
      setSelectedExistingTextId(null);
    },
    [commitToHistory, contentEdits, existingTexts, objects]
  );

  // Phase 2: Replace existing image
  const handleReplaceExistingImage = useCallback(
    (id: string, newImageFile: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        let img: ExistingImageItem | undefined = contentEdits.modifiedImages[id];
        if (!img) {
          for (const list of Object.values(existingImages)) {
            const found = list.find((i) => i.id === id);
            if (found) {
              img = found;
              break;
            }
          }
        }
        if (!img) return;

        const updatedImg: ExistingImageItem = {
          ...img,
          isModified: true,
          isDeleted: false,
          replacementDataUrl: dataUrl,
          replacementMimeType: newImageFile.type as 'image/jpeg' | 'image/png',
        };

        const nextEdits: ContentEditState = {
          ...contentEdits,
          modifiedImages: {
            ...contentEdits.modifiedImages,
            [id]: updatedImg,
          },
        };
        commitToHistory(objects, nextEdits);
      };
      reader.readAsDataURL(newImageFile);
    },
    [commitToHistory, contentEdits, existingImages, objects]
  );

  // Phase 2: Delete existing image
  const handleDeleteExistingImage = useCallback(
    (id: string) => {
      let img: ExistingImageItem | undefined = contentEdits.modifiedImages[id];
      if (!img) {
        for (const list of Object.values(existingImages)) {
          const found = list.find((i) => i.id === id);
          if (found) {
            img = found;
            break;
          }
        }
      }
      if (!img) return;

      const deletedImg: ExistingImageItem = {
        ...img,
        isDeleted: true,
        isModified: true,
      };

      const nextEdits: ContentEditState = {
        ...contentEdits,
        modifiedImages: {
          ...contentEdits.modifiedImages,
          [id]: deletedImg,
        },
      };
      commitToHistory(objects, nextEdits);
      setSelectedExistingImageId(null);
    },
    [commitToHistory, contentEdits, existingImages, objects]
  );

  // Revert a single modified/deleted existing text item back to original PDF stream
  const handleRevertExistingText = useCallback(
    (id: string) => {
      if (!contentEdits.modifiedTexts[id]) return;
      const nextTexts = { ...contentEdits.modifiedTexts };
      delete nextTexts[id];
      commitToHistory(objects, { ...contentEdits, modifiedTexts: nextTexts });
    },
    [commitToHistory, contentEdits, objects]
  );

  // Revert a single modified/deleted existing image back to original PDF stream
  const handleRevertExistingImage = useCallback(
    (id: string) => {
      if (!contentEdits.modifiedImages[id]) return;
      const nextImages = { ...contentEdits.modifiedImages };
      delete nextImages[id];
      commitToHistory(objects, { ...contentEdits, modifiedImages: nextImages });
    },
    [commitToHistory, contentEdits, objects]
  );

  // Find & Replace (optionally against a fresh ContentEditState override to avoid stale closure)
  const runFindWithState = useCallback(
    (query: string, caseSensitive: boolean, stateOverride?: ContentEditState): number => {
      const editsState = stateOverride || contentEditsRef.current;
      const allTexts: ExistingTextItem[] = [];
      Object.values(existingTexts).forEach((list) => {
        list.forEach((t) => {
          const live = editsState.modifiedTexts[t.id] || t;
          allTexts.push(live);
        });
      });

      const matches = findTextOccurrences(allTexts, query, caseSensitive);
      setFindMatches(matches);
      setCurrentMatchIdx(0);
      if (matches.length > 0 && matches[0]) {
        setSelectedExistingTextId(matches[0].id);
        setCurrentPage(matches[0].pageNumber);
      }
      return matches.length;
    },
    [existingTexts]
  );

  const handleFind = useCallback(
    (query: string, caseSensitive: boolean): number => {
      return runFindWithState(query, caseSensitive);
    },
    [runFindWithState]
  );

  const handleNextMatch = () => {
    if (findMatches.length === 0) return;
    const nextIdx = (currentMatchIdx + 1) % findMatches.length;
    setCurrentMatchIdx(nextIdx);
    const match = findMatches[nextIdx]!;
    setSelectedExistingTextId(match.id);
    setCurrentPage(match.pageNumber);
  };

  const handlePrevMatch = () => {
    if (findMatches.length === 0) return;
    const prevIdx = (currentMatchIdx - 1 + findMatches.length) % findMatches.length;
    setCurrentMatchIdx(prevIdx);
    const match = findMatches[prevIdx]!;
    setSelectedExistingTextId(match.id);
    setCurrentPage(match.pageNumber);
  };

  const handleReplaceNext = (query: string, replacement: string, caseSensitive: boolean) => {
    if (findMatches.length === 0) return;
    const current = findMatches[currentMatchIdx];
    if (!current) return;

    const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? '' : 'i');
    const newText = current.text.replace(regex, replacement);

    const updatedItem: ExistingTextItem = {
      ...current,
      text: newText,
      isModified: true,
    };

    const nextEdits: ContentEditState = {
      ...contentEditsRef.current,
      modifiedTexts: {
        ...contentEditsRef.current.modifiedTexts,
        [updatedItem.id]: updatedItem,
      },
    };
    commitToHistory(objectsRef.current, nextEdits);
    runFindWithState(query, caseSensitive, nextEdits);
  };

  const handleReplaceAll = (query: string, replacement: string, caseSensitive: boolean): number => {
    const allTexts: ExistingTextItem[] = [];
    Object.values(existingTexts).forEach((list) => {
      list.forEach((t) => {
        const live = contentEdits.modifiedTexts[t.id] || t;
        allTexts.push(live);
      });
    });

    const { updatedTexts, replacedCount } = applyFindAndReplace(
      allTexts,
      query,
      replacement,
      caseSensitive,
      true
    );

    const updatedMap = { ...contentEdits.modifiedTexts };
    updatedTexts.forEach((t) => {
      if (t.isModified) {
        updatedMap[t.id] = t;
      }
    });

    const nextEdits: ContentEditState = {
      ...contentEdits,
      modifiedTexts: updatedMap,
    };

    commitToHistory(objects, nextEdits);
    setFindMatches([]);
    return replacedCount;
  };

  // Add Object
  const handleAddObject = useCallback((newObj: EditorObject) => {
    commitToHistory([...objects, newObj]);
    setSelectedObjectId(newObj.id);
    setActiveMode('select');
  }, [commitToHistory, objects]);

  // Begin interactive object mutation (drag, resize, inline typing)
  const handleBeginObjectInteraction = useCallback(() => {
    if (!interactionStartObjectsRef.current) {
      interactionStartObjectsRef.current = objectsRef.current;
    }
  }, []);

  // Commit buffered object interaction to Undo history
  const handleEndObjectInteraction = useCallback(() => {
    const startObjs = interactionStartObjectsRef.current;
    if (!startObjs) return;
    interactionStartObjectsRef.current = null;
    const cmd = createDeltaCommand(
      { objects: startObjs, contentEdits: contentEditsRef.current },
      { objects: objectsRef.current, contentEdits: contentEditsRef.current }
    );
    if (!cmd) return;
    setPast((prevPast) => {
      const updated = [...prevPast, cmd];
      return updated.length > MAX_HISTORY_LENGTH
        ? updated.slice(updated.length - MAX_HISTORY_LENGTH)
        : updated;
    });
    setFuture([]);
  }, []);

  // Update Object (commit = true for immediate discrete toolbar actions, false during live drag/typing)
  const handleUpdateObject = useCallback(
    (updated: EditorObject, commit: boolean = false) => {
      const updatedList = objectsRef.current.map((o) => (o.id === updated.id ? updated : o));
      if (commit) {
        interactionStartObjectsRef.current = null;
        commitToHistory(updatedList);
      } else {
        if (!interactionStartObjectsRef.current) {
          interactionStartObjectsRef.current = objectsRef.current;
        }
        setObjects(updatedList);
      }
    },
    [commitToHistory]
  );

  // Delete Object
  const handleDeleteObject = useCallback((id: string) => {
    const filtered = objects.filter((o) => o.id !== id);
    commitToHistory(filtered);
    if (selectedObjectId === id) {
      setSelectedObjectId(null);
    }
  }, [commitToHistory, objects, selectedObjectId]);

  // Duplicate Object
  const handleDuplicateObject = useCallback((id: string) => {
    const target = objects.find((o) => o.id === id);
    if (!target) return;

    const cloned: EditorObject = {
      ...target,
      id: `${target.type}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      x: target.x + 16,
      y: target.y + 16,
    };

    commitToHistory([...objects, cloned]);
    setSelectedObjectId(cloned.id);
  }, [commitToHistory, objects]);

  // Reorder Object Layer (Bring to Front / Send to Back)
  const handleReorderObject = useCallback((id: string, position: 'front' | 'back') => {
    const target = objects.find((o) => o.id === id);
    if (!target) return;
    const remaining = objects.filter((o) => o.id !== id);
    const reordered = position === 'front' ? [...remaining, target] : [target, ...remaining];
    commitToHistory(reordered);
  }, [commitToHistory, objects]);

  // Center Object Horizontally on Page
  const handleCenterObject = useCallback((id: string) => {
    const target = objects.find((o) => o.id === id);
    if (!target) return;
    const dim = pageDimensions.find((d) => d.pageNumber === target.pageNumber);
    if (!dim) return;
    const nextX = Math.max(0, Math.round((dim.width - target.width) / 2));
    commitToHistory(objects.map((o) => (o.id === id ? { ...o, x: nextX } : o)));
  }, [commitToHistory, objects, pageDimensions]);

  // Insert Image (opens crop dialog first with option to insert full image or cropped area)
  const handleInsertImage = useCallback((imageFile: File) => {
    const reader = new FileReader();
    reader.onload = (loadEvt) => {
      const dataUrl = loadEvt.target?.result as string;
      const img = new Image();
      img.onload = () => {
        setPendingCropImage({
          dataUrl,
          mimeType: imageFile.type === 'image/png' ? 'image/png' : 'image/jpeg',
          width: img.width,
          height: img.height,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(imageFile);
  }, []);

  const handleOpenCropSelectedImage = useCallback((id: string) => {
    const target = objects.find((o) => o.id === id);
    if (!target || target.type !== 'image') return;
    const imgObj = target as import('../../types/editor').ImageEditorObject;
    const img = new Image();
    img.onload = () => {
      setPendingCropImage({
        dataUrl: imgObj.dataUrl,
        mimeType: imgObj.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
        width: img.width,
        height: img.height,
        editingObjectId: imgObj.id,
      });
    };
    img.src = imgObj.dataUrl;
  }, [objects]);

  const handleConfirmImageCrop = useCallback(
    (croppedDataUrl: string, natWidth: number, natHeight: number) => {
      if (!pendingCropImage) return;
      const aspect = natWidth / Math.max(1, natHeight);
      if (pendingCropImage.editingObjectId) {
        const target = objects.find((o) => o.id === pendingCropImage.editingObjectId);
        if (target && target.type === 'image') {
          const imgObj = target as import('../../types/editor').ImageEditorObject;
          handleUpdateObject(
            {
              ...imgObj,
              dataUrl: croppedDataUrl,
              height: Math.max(20, Math.round(imgObj.width / aspect)),
              aspectRatio: aspect,
            },
            true
          );
        }
      } else {
        const targetW = 200;
        const targetH = targetW / aspect;
        const newId = `image_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const newImgObj: EditorObject = {
          id: newId,
          pageNumber: currentPage,
          type: 'image',
          x: 50,
          y: 80,
          width: targetW,
          height: targetH,
          dataUrl: croppedDataUrl,
          mimeType: pendingCropImage.mimeType,
          aspectRatio: aspect,
          rotation: 0,
          opacity: 1,
        };
        handleAddObject(newImgObj);
      }
      setPendingCropImage(null);
    },
    [pendingCropImage, objects, currentPage, handleAddObject, handleUpdateObject]
  );

  // Insert Signature
  const handleInsertSignature = useCallback((dataUrl: string, width: number, height: number) => {
    const newId = `sig_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newSigObj: EditorObject = {
      id: newId,
      pageNumber: currentPage,
      type: 'signature',
      x: 60,
      y: 100,
      width,
      height,
      dataUrl,
      strokeColor: '#1a73e8',
      opacity: 1,
    };
    handleAddObject(newSigObj);
  }, [currentPage, handleAddObject]);

  // Reset all edits
  const handleResetEdits = () => {
    if (window.confirm('Are you sure you want to discard all additions and modifications on this document?')) {
      commitToHistory([], { modifiedTexts: {}, modifiedImages: {} });
      setSelectedObjectId(null);
      setSelectedExistingTextId(null);
      setSelectedExistingImageId(null);
    }
  };

  // Lazy-render missing sidebar thumbnails around currentPage for documents > 10 pages
  useEffect(() => {
    if (!pdfDoc || pageDimensions.length === 0) return;
    let cancelled = false;
    const startPage = Math.max(1, currentPage - 2);
    const endPage = Math.min(pageDimensions.length, currentPage + 6);
    const missing: number[] = [];
    for (let p = startPage; p <= endPage; p++) {
      if (!pageThumbnails[p]) missing.push(p);
    }
    if (missing.length === 0) return;

    (async () => {
      for (const p of missing) {
        if (cancelled) break;
        try {
          const url = await renderPageToDataUrl(pdfDoc, p, 0.25);
          if (!cancelled) {
            setPageThumbnails((prev) => (prev[p] ? prev : { ...prev, [p]: url }));
          }
        } catch {
          // Ignore thumbnail race error
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, pageDimensions.length, pageThumbnails]);

  // Build live edited thumbnail preview for Before/After comparison when modal opens
  useEffect(() => {
    if (!isBeforeAfterOpen || !pdfDoc) {
      setEditedPreviewUrl(undefined);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const previewScale = 0.75;
        const tempCanvas = document.createElement('canvas');
        const page = await pdfDoc.getPage(currentPage);
        const vp = page.getViewport({ scale: previewScale });
        tempCanvas.width = Math.max(1, Math.floor(vp.width));
        tempCanvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = tempCanvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport: vp }).promise;

        // Overlay modified/deleted existing text previews
        for (const t of existingTexts[currentPage] || []) {
          const live = contentEdits.modifiedTexts[t.id];
          if (!live) continue;
          ctx.save();
          if (live.isDeleted) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(t.x * previewScale, t.y * previewScale, t.width * previewScale, t.height * previewScale);
          } else if (live.isModified) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(t.x * previewScale, t.y * previewScale, t.width * previewScale, t.height * previewScale);
            ctx.fillStyle = live.color || '#000000';
            ctx.font = `${live.isItalic ? 'italic ' : ''}${live.isBold ? 'bold ' : ''}${(live.fontSize || 12) * previewScale}px sans-serif`;
            ctx.textBaseline = 'top';
            ctx.fillText(live.text, t.x * previewScale, t.y * previewScale);
          }
          ctx.restore();
        }

        // Overlay modified/deleted existing image previews
        for (const imgItem of existingImages[currentPage] || []) {
          const liveImg = contentEdits.modifiedImages[imgItem.id];
          if (!liveImg) continue;
          ctx.save();
          if (liveImg.isDeleted) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(
              imgItem.x * previewScale,
              imgItem.y * previewScale,
              imgItem.width * previewScale,
              imgItem.height * previewScale
            );
          } else if (liveImg.replacementDataUrl) {
            const replImg = new Image();
            await new Promise<void>((resolve) => {
              replImg.onload = () => resolve();
              replImg.onerror = () => resolve();
              replImg.src = liveImg.replacementDataUrl!;
            });
            ctx.drawImage(
              replImg,
              imgItem.x * previewScale,
              imgItem.y * previewScale,
              imgItem.width * previewScale,
              imgItem.height * previewScale
            );
          }
          ctx.restore();
        }

        // Overlay canvas objects on currentPage
        for (const obj of objects) {
          if (obj.pageNumber !== currentPage) continue;
          ctx.save();
          ctx.globalAlpha = obj.opacity ?? 1;
          const ox = obj.x * previewScale;
          const oy = obj.y * previewScale;
          const ow = obj.width * previewScale;
          const oh = obj.height * previewScale;

          if (obj.type === 'highlight') {
            ctx.fillStyle = obj.color || '#ffeb3b';
            ctx.fillRect(ox, oy, ow, oh);
          } else if (obj.type === 'redaction') {
            ctx.fillStyle = '#000000';
            ctx.fillRect(ox, oy, ow, oh);
          } else if (obj.type === 'rectangle') {
            if (obj.fillColor && obj.fillColor !== 'transparent') {
              ctx.fillStyle = obj.fillColor;
              ctx.fillRect(ox, oy, ow, oh);
            }
            ctx.strokeStyle = obj.strokeColor;
            ctx.lineWidth = Math.max(1, obj.strokeWidth * previewScale);
            ctx.strokeRect(ox, oy, ow, oh);
          } else if (obj.type === 'circle') {
            ctx.beginPath();
            ctx.ellipse(ox + ow / 2, oy + oh / 2, ow / 2, oh / 2, 0, 0, Math.PI * 2);
            if (obj.fillColor && obj.fillColor !== 'transparent') {
              ctx.fillStyle = obj.fillColor;
              ctx.fill();
            }
            ctx.strokeStyle = obj.strokeColor;
            ctx.lineWidth = Math.max(1, obj.strokeWidth * previewScale);
            ctx.stroke();
          } else if (obj.type === 'line' || obj.type === 'arrow') {
            ctx.strokeStyle = obj.strokeColor;
            ctx.lineWidth = Math.max(1, obj.strokeWidth * previewScale);
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.lineTo(ox + ow, oy + oh);
            ctx.stroke();
          } else if (obj.type === 'whiteout') {
            ctx.fillStyle = obj.color || '#ffffff';
            ctx.fillRect(ox, oy, ow, oh);
          } else if (obj.type === 'underline') {
            ctx.strokeStyle = obj.strokeColor;
            ctx.lineWidth = Math.max(1, obj.strokeWidth * previewScale);
            ctx.beginPath();
            ctx.moveTo(ox, oy + oh - 1);
            ctx.lineTo(ox + ow, oy + oh - 1);
            ctx.stroke();
          } else if (obj.type === 'strikethrough') {
            ctx.strokeStyle = obj.strokeColor;
            ctx.lineWidth = Math.max(1, obj.strokeWidth * previewScale);
            ctx.beginPath();
            ctx.moveTo(ox, oy + oh / 2);
            ctx.lineTo(ox + ow, oy + oh / 2);
            ctx.stroke();
          } else if (obj.type === 'symbol') {
            ctx.strokeStyle = obj.color;
            ctx.fillStyle = obj.color;
            ctx.lineWidth = Math.max(1.5, Math.min(ow, oh) * 0.14);
            if (obj.symbol === 'check') {
              ctx.beginPath();
              ctx.moveTo(ox + ow * 0.16, oy + oh * 0.52);
              ctx.lineTo(ox + ow * 0.4, oy + oh * 0.78);
              ctx.lineTo(ox + ow * 0.86, oy + oh * 0.2);
              ctx.stroke();
            } else if (obj.symbol === 'cross') {
              ctx.beginPath();
              ctx.moveTo(ox + ow * 0.2, oy + oh * 0.2);
              ctx.lineTo(ox + ow * 0.8, oy + oh * 0.8);
              ctx.moveTo(ox + ow * 0.2, oy + oh * 0.8);
              ctx.lineTo(ox + ow * 0.8, oy + oh * 0.2);
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.arc(ox + ow / 2, oy + oh / 2, Math.min(ow, oh) * 0.34, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (obj.type === 'link') {
            ctx.strokeStyle = obj.borderColor || '#1a73e8';
            ctx.lineWidth = 1;
            ctx.strokeRect(ox, oy, ow, oh);
          } else if (obj.type === 'form-field') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(ox, oy, ow, oh);
            ctx.strokeStyle = '#52525b';
            ctx.lineWidth = 1;
            ctx.strokeRect(ox, oy, ow, oh);
          } else if (obj.type === 'stamp') {
            ctx.strokeStyle = obj.color || '#137333';
            ctx.lineWidth = 2;
            ctx.strokeRect(ox, oy, ow, oh);
            ctx.fillStyle = obj.color || '#137333';
            ctx.font = `bold ${Math.max(8, Math.round(oh * 0.44))}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText((obj.label || 'APPROVED').toUpperCase(), ox + ow / 2, oy + oh / 2);
          } else if (obj.type === 'drawing' && obj.points.length > 1) {
            ctx.strokeStyle = obj.strokeColor;
            ctx.lineWidth = Math.max(1, obj.strokeWidth * previewScale);
            ctx.beginPath();
            obj.points.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.x * previewScale, pt.y * previewScale);
              else ctx.lineTo(pt.x * previewScale, pt.y * previewScale);
            });
            ctx.stroke();
          } else if (obj.type === 'text') {
            if (obj.backgroundColor && obj.backgroundColor !== 'transparent') {
              ctx.fillStyle = obj.backgroundColor;
              ctx.fillRect(ox, oy, ow, oh);
            }
            ctx.fillStyle = obj.color || '#202124';
            ctx.font = `${obj.isItalic ? 'italic ' : ''}${obj.isBold ? 'bold ' : ''}${obj.fontSize * previewScale}px sans-serif`;
            ctx.textBaseline = 'top';
            obj.text.split('\n').forEach((line, idx) => {
              ctx.fillText(line, ox, oy + idx * obj.fontSize * (obj.lineHeight || 1.25) * previewScale);
            });
          } else if (obj.type === 'note') {
            ctx.fillStyle = obj.bgColor || '#fef3c7';
            ctx.fillRect(ox, oy, ow, oh);
            ctx.fillStyle = '#202124';
            ctx.font = `${10 * previewScale}px sans-serif`;
            ctx.fillText(obj.text || '', ox + 4, oy + 14);
          } else if (obj.type === 'image' || obj.type === 'signature') {
            const imgEl = new Image();
            await new Promise<void>((resolve) => {
              imgEl.onload = () => resolve();
              imgEl.onerror = () => resolve();
              imgEl.src = obj.dataUrl;
            });
            ctx.drawImage(imgEl, ox, oy, ow, oh);
          }
          ctx.restore();
        }

        if (!cancelled) {
          setEditedPreviewUrl(tempCanvas.toDataURL('image/png'));
        }
        tempCanvas.width = 0;
        tempCanvas.height = 0;
      } catch {
        // Ignore preview error
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isBeforeAfterOpen, pdfDoc, currentPage, objects, contentEdits, existingTexts]);

  // Detect if current page is scanned (has low or no embedded text)
  useEffect(() => {
    let isCancelled = false;
    if (pdfDoc) {
      detectScannedPage(pdfDoc, currentPage).then((isScanned) => {
        if (!isCancelled) {
          setIsScannedPageDetected(isScanned);
        }
      });
    } else {
      setIsScannedPageDetected(false);
    }
    return () => {
      isCancelled = true;
    };
  }, [pdfDoc, currentPage]);

  // Apply OCR Text Correction (inpaint background patch + replacement text)
  const handleApplyOcrCorrection = useCallback(
    (params: {
      line: OcrLineItem;
      replacementText: string;
      fontFamily: StandardFontFamily;
      fontSize: number;
      color: string;
      bgColor: string;
    }) => {
      const coords = params.line.pdfCoords || {
        x: 50,
        y: 50,
        width: 150,
        height: 20,
      };

      const inpaintRect: EditorObject = {
        id: `ocr_patch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        pageNumber: currentPage,
        type: 'rectangle',
        x: coords.x - 2,
        y: coords.y - 1,
        width: coords.width + 4,
        height: coords.height + 2,
        fillColor: params.bgColor || '#ffffff',
        strokeColor: params.bgColor || '#ffffff',
        strokeWidth: 0,
        opacity: 1,
      };

      const textBox: EditorObject = {
        id: `ocr_text_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        pageNumber: currentPage,
        type: 'text',
        x: coords.x,
        y: coords.y,
        width: Math.max(80, coords.width),
        height: Math.max(20, coords.height),
        text: params.replacementText,
        fontSize: params.fontSize,
        fontFamily: params.fontFamily,
        color: params.color,
        isBold: false,
        isItalic: false,
        lineHeight: 1.25,
        textAlign: 'left',
        opacity: 1,
      };

      commitToHistory([...objects, inpaintRect, textBox]);
      setSelectedObjectId(textBox.id);
      setActiveMode('select');
    },
    [commitToHistory, currentPage, objects]
  );

  // Convert all OCR lines on page to editable text objects
  const handleConvertAllLinesToObjects = useCallback(
    (
      lines: OcrLineItem[],
      options: { fontFamily: StandardFontFamily; color: string }
    ) => {
      const newItems: EditorObject[] = [...objects];
      lines.forEach((l, idx) => {
        if (!l.text.trim()) return;
        const coords = l.pdfCoords || {
          x: 50,
          y: 50 + idx * 24,
          width: 180,
          height: 18,
        };

        const patch: EditorObject = {
          id: `ocr_patch_all_${Date.now()}_${idx}`,
          pageNumber: currentPage,
          type: 'rectangle',
          x: coords.x - 2,
          y: coords.y - 1,
          width: coords.width + 4,
          height: coords.height + 2,
          fillColor: '#ffffff',
          strokeColor: '#ffffff',
          strokeWidth: 0,
          opacity: 1,
        };

        const txt: EditorObject = {
          id: `ocr_text_all_${Date.now()}_${idx}`,
          pageNumber: currentPage,
          type: 'text',
          x: coords.x,
          y: coords.y,
          width: Math.max(60, coords.width),
          height: Math.max(20, coords.height),
          text: l.text,
          fontSize: Math.max(10, Math.round(coords.height * 0.8)),
          fontFamily: options.fontFamily || 'Helvetica',
          color: options.color || '#000000',
          isBold: false,
          isItalic: false,
          lineHeight: 1.25,
          textAlign: 'left',
          opacity: 1,
        };

        newItems.push(patch, txt);
      });

      commitToHistory(newItems);
      setActiveMode('select');
    },
    [commitToHistory, currentPage, objects]
  );

  // Fit to page width
  const handleFitWidth = () => {
    if (pageDimensions.length === 0) return;
    const viewportWidth = window.innerWidth - (isSidebarCollapsed ? 40 : 200) - 80;
    const firstPageWidth = pageDimensions[0]!.width;
    const computedZoom = Math.max(0.4, Math.min(2.0, viewportWidth / firstPageWidth));
    setZoom(Number(computedZoom.toFixed(2)));
  };

  // Keyboard Shortcuts (Undo, Redo, Delete, Escape, Tools, Find)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger shortcuts if user is typing in textarea or input
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';

      // Undo: Ctrl+Z or Cmd+Z
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Redo: Ctrl+Shift+Z, Cmd+Shift+Z, or Ctrl+Y
      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.shiftKey) ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Find: Ctrl+F or Cmd+F
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsFindReplaceOpen(true);
        return;
      }

      if (isInput) return;

      // Copy selected object: Ctrl+C or Cmd+C
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedObjectId) {
        const targetObj = objectsRef.current.find((o) => o.id === selectedObjectId);
        if (targetObj) {
          e.preventDefault();
          clipboardObjectRef.current = { ...targetObj };
        }
        return;
      }

      // Paste object onto active page: Ctrl+V or Cmd+V
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboardObjectRef.current) {
        e.preventDefault();
        const clip = clipboardObjectRef.current;
        const pasted: EditorObject = {
          ...clip,
          id: `${clip.type}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          pageNumber: currentPage,
          x: clip.pageNumber === currentPage ? clip.x + 14 : clip.x,
          y: clip.pageNumber === currentPage ? clip.y + 14 : clip.y,
        };
        commitToHistory([...objectsRef.current, pasted]);
        setSelectedObjectId(pasted.id);
        return;
      }

      // Arrow-key fine nudging (1pt, or 10pt with Shift)
      if (
        selectedObjectId &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        const targetObj = objectsRef.current.find((o) => o.id === selectedObjectId);
        if (targetObj) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          commitToHistory(
            objectsRef.current.map((o) =>
              o.id === selectedObjectId ? { ...o, x: Math.max(0, o.x + dx), y: Math.max(0, o.y + dy) } : o
            )
          );
        }
        return;
      }

      // Delete selected
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedObjectId) {
          e.preventDefault();
          handleDeleteObject(selectedObjectId);
        } else if (selectedExistingTextId) {
          e.preventDefault();
          handleDeleteExistingText(selectedExistingTextId);
        } else if (selectedExistingImageId) {
          e.preventDefault();
          handleDeleteExistingImage(selectedExistingImageId);
        }
        return;
      }

      // Deselect
      if (e.key === 'Escape') {
        setSelectedObjectId(null);
        setSelectedExistingTextId(null);
        setSelectedExistingImageId(null);
        setActiveMode('select');
        return;
      }

      // Tool shortcuts (V: select, T: text, H: highlight, D: draw, N: note)
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key.toLowerCase() === 'v') setActiveMode('select');
        else if (e.key.toLowerCase() === 't') setActiveMode('text');
        else if (e.key.toLowerCase() === 'h') setActiveMode('highlight');
        else if (e.key.toLowerCase() === 'd') setActiveMode('drawing');
        else if (e.key.toLowerCase() === 'n') setActiveMode('note');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    commitToHistory,
    currentPage,
    handleUndo,
    handleRedo,
    handleDeleteObject,
    handleDeleteExistingText,
    handleDeleteExistingImage,
    selectedObjectId,
    selectedExistingTextId,
    selectedExistingImageId,
  ]);

  // PDF Export
  const handleDownload = async () => {
    if (!file && !originalBuffer && !originalPdfBytes && !originalBytesRef.current) return;
    setIsExporting(true);
    setErrorMessage(null);

    try {
      // Prioritize in-memory clean byte clone first so we NEVER call file.arrayBuffer()
      // on a detached File object in Safari/WebKit
      let bytesToExport: Uint8Array;
      if (originalBytesRef.current && originalBytesRef.current.byteLength > 0) {
        bytesToExport = new Uint8Array(originalBytesRef.current.slice());
      } else if (originalPdfBytes && originalPdfBytes.byteLength > 0) {
        bytesToExport = new Uint8Array(originalPdfBytes.slice());
      } else if (originalBuffer && originalBuffer.byteLength > 0) {
        bytesToExport = new Uint8Array(originalBuffer.slice(0));
      } else if (file) {
        try {
          const freshBuf = await file.arrayBuffer();
          bytesToExport = new Uint8Array(freshBuf);
        } catch {
          throw new Error('Original document buffer is detached or unavailable. Please reload the document.');
        }
      } else {
        throw new Error('Original document buffer is detached or unavailable. Please reload the document.');
      }

      const exportedBlob = await exportEditedPdf(
        bytesToExport,
        objects,
        (_curr, _total, msg) => setExportProgressMsg(msg),
        contentEdits
      );

      const baseName = file?.name ? file.name.replace(/\.pdf$/i, '') : 'document';
      const outputFilename = `${baseName}-edited.pdf`;

      downloadBlob(exportedBlob, outputFilename);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown export error';
      console.error('Export failed:', err);
      setErrorMessage(`Export failed: ${msg}`);
    } finally {
      setIsExporting(false);
      setExportProgressMsg('');
    }
  };

  // Phase 4: Flatten PDF Forms
  const handleFlatten = async () => {
    let bytes: Uint8Array | null = null;
    if (originalBytesRef.current && originalBytesRef.current.byteLength > 0) {
      bytes = new Uint8Array(originalBytesRef.current.slice());
    } else if (originalPdfBytes && originalPdfBytes.byteLength > 0) {
      bytes = new Uint8Array(originalPdfBytes.slice());
    } else if (originalBuffer && originalBuffer.byteLength > 0) {
      bytes = new Uint8Array(originalBuffer.slice(0));
    }
    if (!bytes) {
      setErrorMessage('No active document available to flatten.');
      return;
    }

    try {
      setIsExporting(true);
      setExportProgressMsg('Flattening interactive form fields into static artwork...');
      const flatBlob = await flattenPdfDocument(bytes);
      const newBuf = await flatBlob.arrayBuffer();
      await loadDocumentFromBytes(new Uint8Array(newBuf), file?.name, { preserveSession: true });
      setActionToast('Document forms successfully flattened into permanent artwork!');
      setTimeout(() => setActionToast(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Flattening failed';
      setErrorMessage(`Failed to flatten form: ${msg}`);
    } finally {
      setIsExporting(false);
      setExportProgressMsg('');
    }
  };

  // Phase 4: Save Filled AcroForm
  const handleSaveForm = async (newBuffer: ArrayBuffer, flattened: boolean) => {
    const newBytes = new Uint8Array(newBuffer);
    await loadDocumentFromBytes(newBytes, file?.name, { preserveSession: true });
    setActionToast(flattened ? 'Form flattened into static artwork!' : 'Form values saved!');
    setTimeout(() => setActionToast(null), 4000);
  };

  // Phase 4: Save Modified / Sanitized Metadata
  const handleSaveMetadata = async (newBuffer: ArrayBuffer) => {
    const newBytes = new Uint8Array(newBuffer);
    await loadDocumentFromBytes(newBytes, file?.name, { preserveSession: true });
    setActionToast('Document metadata updated!');
    setTimeout(() => setActionToast(null), 4000);
  };

  // Inline Page Management (Rotate, Duplicate, Insert Blank, Delete)
  const getActivePdfBytes = useCallback((): Uint8Array | null => {
    if (originalBytesRef.current && originalBytesRef.current.byteLength > 0) {
      return new Uint8Array(originalBytesRef.current.slice());
    }
    if (originalPdfBytes && originalPdfBytes.byteLength > 0) {
      return new Uint8Array(originalPdfBytes.slice());
    }
    if (originalBuffer && originalBuffer.byteLength > 0) {
      return new Uint8Array(originalBuffer.slice(0));
    }
    return null;
  }, [originalPdfBytes, originalBuffer]);

  const handleRotatePage = async (pageNum: number) => {
    const bytes = getActivePdfBytes();
    if (!bytes) return;
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pg = doc.getPage(pageNum - 1);
      pg.setRotation(degrees((pg.getRotation().angle + 90) % 360));
      const nextBytes = await doc.save();
      await loadDocumentFromBytes(new Uint8Array(nextBytes), file?.name, { preserveSession: true });
      setActionToast(`Rotated page ${pageNum} by 90°`);
      setTimeout(() => setActionToast(null), 3000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to rotate page');
    }
  };

  const shiftEditsAfterPageInsert = (afterPageNum: number) => {
    setObjects((prev) =>
      prev.map((o) => (o.pageNumber > afterPageNum ? { ...o, pageNumber: o.pageNumber + 1 } : o))
    );
    setContentEdits((prev) => {
      const modifiedTexts: typeof prev.modifiedTexts = {};
      for (const [k, t] of Object.entries(prev.modifiedTexts)) {
        modifiedTexts[k] =
          t.pageNumber > afterPageNum ? { ...t, pageNumber: t.pageNumber + 1 } : t;
      }
      const modifiedImages: typeof prev.modifiedImages = {};
      for (const [k, img] of Object.entries(prev.modifiedImages)) {
        modifiedImages[k] =
          img.pageNumber > afterPageNum ? { ...img, pageNumber: img.pageNumber + 1 } : img;
      }
      return { modifiedTexts, modifiedImages };
    });
  };

  const handleDuplicatePage = async (pageNum: number) => {
    const bytes = getActivePdfBytes();
    if (!bytes) return;
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const [copied] = await doc.copyPages(doc, [pageNum - 1]);
      doc.insertPage(pageNum, copied!);
      shiftEditsAfterPageInsert(pageNum);
      const nextBytes = await doc.save();
      await loadDocumentFromBytes(new Uint8Array(nextBytes), file?.name, { preserveSession: true });
      setCurrentPage(pageNum + 1);
      setActionToast(`Duplicated page ${pageNum}`);
      setTimeout(() => setActionToast(null), 3000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to duplicate page');
    }
  };

  const handleInsertBlankPage = async (afterPageNum: number) => {
    const bytes = getActivePdfBytes();
    if (!bytes) return;
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const refDim = pageDimensions[afterPageNum - 1] || { width: 595, height: 842 };
      doc.insertPage(afterPageNum, [refDim.width, refDim.height]);
      shiftEditsAfterPageInsert(afterPageNum);
      const nextBytes = await doc.save();
      await loadDocumentFromBytes(new Uint8Array(nextBytes), file?.name, { preserveSession: true });
      setCurrentPage(afterPageNum + 1);
      setActionToast(`Inserted blank page after page ${afterPageNum}`);
      setTimeout(() => setActionToast(null), 3000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to insert blank page');
    }
  };

  const handleDeletePageInline = async (pageNum: number) => {
    if (pageDimensions.length <= 1) return;
    const bytes = getActivePdfBytes();
    if (!bytes) return;
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      doc.removePage(pageNum - 1);
      setObjects((prev) =>
        prev
          .filter((o) => o.pageNumber !== pageNum)
          .map((o) => (o.pageNumber > pageNum ? { ...o, pageNumber: o.pageNumber - 1 } : o))
      );
      setContentEdits((prev) => {
        const modifiedTexts: typeof prev.modifiedTexts = {};
        for (const [k, t] of Object.entries(prev.modifiedTexts)) {
          if (t.pageNumber !== pageNum) {
            modifiedTexts[k] = t.pageNumber > pageNum ? { ...t, pageNumber: t.pageNumber - 1 } : t;
          }
        }
        const modifiedImages: typeof prev.modifiedImages = {};
        for (const [k, img] of Object.entries(prev.modifiedImages)) {
          if (img.pageNumber !== pageNum) {
            modifiedImages[k] =
              img.pageNumber > pageNum ? { ...img, pageNumber: img.pageNumber - 1 } : img;
          }
        }
        return { modifiedTexts, modifiedImages };
      });
      setSelectedObjectId(null);
      setSelectedExistingTextId(null);
      setSelectedExistingImageId(null);
      const nextBytes = await doc.save();
      await loadDocumentFromBytes(new Uint8Array(nextBytes), file?.name, { preserveSession: true });
      setCurrentPage(Math.min(pageNum, pageDimensions.length - 1));
      setActionToast(`Deleted page ${pageNum}`);
      setTimeout(() => setActionToast(null), 3000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete page');
    }
  };

  const handleMovePage = async (fromPage: number, toPage: number) => {
    const total = pageDimensions.length;
    if (fromPage === toPage || fromPage < 1 || toPage < 1 || fromPage > total || toPage > total) {
      return;
    }
    const bytes = getActivePdfBytes();
    if (!bytes) return;
    try {
      const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const newDoc = await PDFDocument.create();
      const order = Array.from({ length: total }, (_, i) => i + 1);
      const [moved] = order.splice(fromPage - 1, 1);
      order.splice(toPage - 1, 0, moved!);

      const oldToNewPage = new Map<number, number>();
      order.forEach((oldPageNum, idx) => oldToNewPage.set(oldPageNum, idx + 1));

      const copied = await newDoc.copyPages(
        srcDoc,
        order.map((p) => p - 1)
      );
      copied.forEach((p) => newDoc.addPage(p));

      setObjects((prev) =>
        prev.map((o) => ({
          ...o,
          pageNumber: oldToNewPage.get(o.pageNumber) || o.pageNumber,
        }))
      );
      setContentEdits((prev) => {
        const modifiedTexts: typeof prev.modifiedTexts = {};
        for (const [k, t] of Object.entries(prev.modifiedTexts)) {
          modifiedTexts[k] = {
            ...t,
            pageNumber: oldToNewPage.get(t.pageNumber) || t.pageNumber,
          };
        }
        const modifiedImages: typeof prev.modifiedImages = {};
        for (const [k, img] of Object.entries(prev.modifiedImages)) {
          modifiedImages[k] = {
            ...img,
            pageNumber: oldToNewPage.get(img.pageNumber) || img.pageNumber,
          };
        }
        return { modifiedTexts, modifiedImages };
      });

      const nextBytes = await newDoc.save();
      await loadDocumentFromBytes(new Uint8Array(nextBytes), file?.name, { preserveSession: true });
      setCurrentPage(toPage);
      setActionToast(`Moved page ${fromPage} to position ${toPage}`);
      setTimeout(() => setActionToast(null), 3000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to move page');
    }
  };

  const handleApplyCrop = async (insets: CropInsets) => {
    const bytes = getActivePdfBytes();
    if (!bytes) return;
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const indices = insets.applyToAll
        ? Array.from({ length: doc.getPageCount() }, (_, i) => i)
        : [currentPage - 1];
      const croppedPageSet = new Set(indices.map((i) => i + 1));

      for (const idx of indices) {
        const page = doc.getPage(idx);
        const rot = ((page.getRotation().angle % 360) + 360) % 360;
        const box = page.getCropBox() || page.getMediaBox();

        let trimLeft = insets.left;
        let trimBottom = insets.bottom;
        let trimRight = insets.right;
        let trimTop = insets.top;

        if (rot === 90) {
          trimLeft = insets.bottom;
          trimBottom = insets.right;
          trimRight = insets.top;
          trimTop = insets.left;
        } else if (rot === 180) {
          trimLeft = insets.right;
          trimBottom = insets.top;
          trimRight = insets.left;
          trimTop = insets.bottom;
        } else if (rot === 270) {
          trimLeft = insets.top;
          trimBottom = insets.left;
          trimRight = insets.bottom;
          trimTop = insets.right;
        }

        const nextW = Math.max(72, box.width - trimLeft - trimRight);
        const nextH = Math.max(72, box.height - trimBottom - trimTop);
        const nextX = box.x + trimLeft;
        const nextY = box.y + trimBottom;
        page.setCropBox(nextX, nextY, nextW, nextH);
        page.setMediaBox(nextX, nextY, nextW, nextH);
      }

      setObjects((prev) =>
        prev.map((o) =>
          croppedPageSet.has(o.pageNumber)
            ? { ...o, x: Math.max(0, o.x - insets.left), y: Math.max(0, o.y - insets.top) }
            : o
        )
      );

      const nextBytes = await doc.save();
      await loadDocumentFromBytes(new Uint8Array(nextBytes), file?.name, { preserveSession: true });
      setActionToast(
        insets.applyToAll
          ? `Cropped all ${doc.getPageCount()} pages`
          : `Cropped page ${currentPage} margins`
      );
      setTimeout(() => setActionToast(null), 3000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to crop page');
    }
  };

  // Scroll to selected page from sidebar thumbnail
  const handleSelectPage = (pageNum: number) => {
    setCurrentPage(pageNum);
    const pageEl = document.getElementById(`editor-page-${pageNum}`);
    if (pageEl) {
      pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Group edits count per page for sidebar badges
  const pageEditsCount = objects.reduce<Record<number, number>>((acc, obj) => {
    acc[obj.pageNumber] = (acc[obj.pageNumber] || 0) + 1;
    return acc;
  }, {});

  // Add Phase 2 content edits count to page badges
  Object.values(contentEdits.modifiedTexts).forEach((t) => {
    pageEditsCount[t.pageNumber] = (pageEditsCount[t.pageNumber] || 0) + 1;
  });
  Object.values(contentEdits.modifiedImages).forEach((img) => {
    pageEditsCount[img.pageNumber] = (pageEditsCount[img.pageNumber] || 0) + 1;
  });

  const selectedObject = objects.find((o) => o.id === selectedObjectId) || null;

  const selectedExistingText = selectedExistingTextId
    ? contentEdits.modifiedTexts[selectedExistingTextId] ||
      (() => {
        for (const list of Object.values(existingTexts)) {
          const found = list.find((t) => t.id === selectedExistingTextId);
          if (found) return found;
        }
        return null;
      })()
    : null;

  const selectedExistingImage = selectedExistingImageId
    ? contentEdits.modifiedImages[selectedExistingImageId] ||
      (() => {
        for (const list of Object.values(existingImages)) {
          const found = list.find((i) => i.id === selectedExistingImageId);
          if (found) return found;
        }
        return null;
      })()
    : null;

  // 1. Initial State: No document loaded yet
  if (!file || !pdfDoc) {
    if (isRestoringSession) {
      return <SkeletonPDFPreview minHeight="100vh" />;
    }
    return (
      <ToolPageLayout
        tool={tool}
        onBack={handleBackToTools}
        onSelectTool={onSelectTool}
        errorBanner={
          errorMessage ? (
            <div className="editor-error-banner" role="alert">
              <AlertCircle size={18} />
              <span>{errorMessage}</span>
            </div>
          ) : undefined
        }
      >
        <FileUpload
          tool={tool}
          onFilesSelected={(selected) => {
            if (selected.length > 0) loadDocument(selected[0]!);
          }}
        />
      </ToolPageLayout>
    );
  }

  // 2. Main Visual PDF Editor Workspace
  return (
    <div className="pdf-editor-workspace-layout">
      {/* Top Navigation & Action Bar */}
      <EditorTopBar
        documentName={file.name}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        zoom={zoom}
        onZoomChange={(newZoom) => setZoom(newZoom)}
        onFitWidth={handleFitWidth}
        onResetZoom={() => setZoom(1.0)}
        onDownload={handleDownload}
        onBack={handleBackToTools}
        onChangeFile={() => {
          if (window.confirm('Are you sure you want to start with another file? Any unsaved changes will be lost.')) {
            void clearWorkspaceFiles('editor');
            clearSessionState('editor_currentPage');
            clearSessionState('editor_zoom');
            clearSessionState('editor_activeMode');
            clearSessionState('editor_objects');
            clearSessionState('editor_contentEdits');
            clearSessionState('editor_scrollTop');
            if (pdfDoc) {
              pdfDoc.destroy();
            }
            setPdfDoc(null);
            setFile(null);
            setObjects([]);
            setContentEdits({ modifiedTexts: {}, modifiedImages: {} });
            setExistingTexts({});
            setExistingImages({});
            setSelectedObjectId(null);
            setSelectedExistingTextId(null);
            setSelectedExistingImageId(null);
            setCurrentPage(1);
            setActiveMode('select');
          }
        }}
        onResetEdits={handleResetEdits}
        isExporting={isExporting}
        hasEdits={hasEdits}
        onOpenOcr={() => setIsOcrModalOpen(true)}
        isScannedDetected={isScannedPageDetected}
        onOpenFormFill={() => setIsFormModalOpen(true)}
        hasForm={hasAcroForm}
        onFlatten={handleFlatten}
        onOpenMetadata={() => setIsMetadataModalOpen(true)}
        onOpenValidation={() => setIsValidationModalOpen(true)}
        onOpenCropModal={() => setIsCropModalOpen(true)}
      />

      {/* Action Success Toast */}
      {actionToast && (
        <div className="editor-toast-success">
          <span>{actionToast}</span>
          
    </div>
      )}

      {/* Editor Body */}
      <div className="pdf-editor-body">
        {/* Left Sidebar: Thumbnails, Page Navigation & Inline Page Ops */}
        <EditorSidebar
          pageCount={pageDimensions.length}
          currentPage={currentPage}
          onSelectPage={handleSelectPage}
          pageThumbnails={pageThumbnails}
          pageEditsCount={pageEditsCount}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          onRotatePage={handleRotatePage}
          onDuplicatePage={handleDuplicatePage}
          onDeletePage={handleDeletePageInline}
          onInsertBlankPage={handleInsertBlankPage}
          onMovePage={handleMovePage}
          onOpenCropModal={() => setIsCropModalOpen(true)}
        />

        {/* Center Canvas Area */}
        <div className="editor-center-stage">
          <div className="editor-stage-bars">
            {/* Floating Tool Selector */}
            <EditorToolbar
              activeMode={activeMode}
              onSelectMode={(mode) => {
                setActiveMode(mode);
                if (mode !== 'select') {
                  setSelectedObjectId(null);
                }
                if (mode !== 'edit-content') {
                  setSelectedExistingTextId(null);
                  setSelectedExistingImageId(null);
                }
              }}
              onInsertImage={handleInsertImage}
              onOpenSignatureModal={() => setSignatureModalOpen(true)}
              onOpenFindReplace={() => setIsFindReplaceOpen(true)}
              onOpenBeforeAfter={() => setIsBeforeAfterOpen(true)}
              hasContentModifications={hasContentEdits}
            />

            {/* Context Property Inspector for Selected Object */}
            <EditorContextBar
              selectedObject={selectedObject}
              onUpdateObject={(updated) => handleUpdateObject(updated, true)}
              onDeleteObject={handleDeleteObject}
              onDuplicateObject={handleDuplicateObject}
              onReorderObject={handleReorderObject}
              onCenterObject={handleCenterObject}
              onCropImage={handleOpenCropSelectedImage}
              selectedExistingText={selectedExistingText}
              onUpdateExistingText={handleUpdateExistingText}
              onCommitExistingText={handleFlushExistingTextHistory}
              onDeleteExistingText={handleDeleteExistingText}
              onDoneExistingText={() => setSelectedExistingTextId(null)}
              onRevertExistingText={handleRevertExistingText}
              selectedExistingImage={selectedExistingImage}
              onReplaceExistingImage={handleReplaceExistingImage}
              onDeleteExistingImage={handleDeleteExistingImage}
              onRevertExistingImage={handleRevertExistingImage}
              onEditText={(id) => setEditingTextId(id)}
            />
            
    </div>

          {/* Exporting Progress Toast */}
          {isExporting && (
            <div className="editor-export-toast">
              <div className="toast-spinner" />
              <span>{exportProgressMsg || 'Exporting document...'}</span>
              
    </div>
          )}

          {/* Error Message Toast */}
          {errorMessage && (
            <div className="editor-toast-error">
              <AlertCircle size={16} />
              <span>{errorMessage}</span>
              
    </div>
          )}

          {/* Scanned Page Detection Banner (Phase 3) */}
          {isScannedPageDetected && (
            <div className="editor-scanned-notice-banner">
              <div className="scanned-notice-left">
                <ScanText size={16} className="text-primary" />
                <span>
                  <strong>Scanned Page:</strong> No selectable text detected. Recognize and edit text with OCR.
                </span>
                
    </div>
              <button
                type="button"
                className="scanned-notice-cta"
                onClick={() => setIsOcrModalOpen(true)}
              >
                Recognize Text (OCR)
              </button>
              
    </div>
          )}

          {/* Core Page Canvas Stack */}
          <EditorCanvas
            pdfDoc={pdfDoc}
            pageDimensions={pageDimensions}
            zoom={zoom}
            onZoomChange={(nextZoom) => setZoom(nextZoom)}
            activeMode={activeMode}
            objects={objects}
            selectedObjectId={selectedObjectId}
            onSelectObject={(id) => {
              setSelectedObjectId(id);
              if (id) {
                setSelectedExistingTextId(null);
                setSelectedExistingImageId(null);
              }
            }}
            onAddObject={handleAddObject}
            onUpdateObject={(updated) => handleUpdateObject(updated, false)}
            onBeginInteraction={handleBeginObjectInteraction}
            onEndInteraction={handleEndObjectInteraction}
            editingTextId={editingTextId}
            onEditingTextIdChange={setEditingTextId}
            currentPage={currentPage}
            onPageVisible={(pageNum) => setCurrentPage(pageNum)}
            existingTexts={existingTexts}
            existingImages={existingImages}
            contentEdits={contentEdits}
            selectedExistingTextId={selectedExistingTextId}
            selectedExistingImageId={selectedExistingImageId}
            onSelectExistingText={(id) => {
              setSelectedExistingTextId(id);
              if (id) {
                setSelectedObjectId(null);
                setSelectedExistingImageId(null);
              }
            }}
            onSelectExistingImage={(id) => {
              setSelectedExistingImageId(id);
              if (id) {
                setSelectedObjectId(null);
                setSelectedExistingTextId(null);
              }
            }}
            onUpdateExistingText={handleUpdateExistingText}
            onCommitExistingText={handleFlushExistingTextHistory}
          />
          
    </div>
        
    </div>

      {/* Signature Modal */}
      <SignatureModal
        isOpen={signatureModalOpen}
        onClose={() => setSignatureModalOpen(false)}
        onInsert={handleInsertSignature}
      />

      {/* Find & Replace Modal (Phase 2) */}
      <FindReplaceModal
        isOpen={isFindReplaceOpen}
        onClose={() => setIsFindReplaceOpen(false)}
        onFind={handleFind}
        onReplaceNext={handleReplaceNext}
        onReplaceAll={handleReplaceAll}
        matchCount={findMatches.length}
        currentMatchIndex={currentMatchIdx}
        onNextMatch={handleNextMatch}
        onPrevMatch={handlePrevMatch}
      />

      {/* Before & After Diff Modal (Phase 2) */}
      <BeforeAfterModal
        isOpen={isBeforeAfterOpen}
        onClose={() => setIsBeforeAfterOpen(false)}
        originalThumbnail={pageThumbnails[currentPage]}
        editedThumbnail={editedPreviewUrl}
        currentPage={currentPage}
        contentEdits={contentEdits}
        objects={objects}
        onRevertAllChanges={() => {
          commitToHistory([], { modifiedTexts: {}, modifiedImages: {} });
          setSelectedObjectId(null);
          setSelectedExistingTextId(null);
          setSelectedExistingImageId(null);
        }}
      />

      {/* OCR Scanned Text Correction Modal (Phase 3) */}
      <OcrCorrectionModal
        isOpen={isOcrModalOpen}
        onClose={() => setIsOcrModalOpen(false)}
        pdfDoc={pdfDoc}
        currentPage={currentPage}
        onApplyCorrection={handleApplyOcrCorrection}
        onConvertAllLinesToObjects={handleConvertAllLinesToObjects}
      />

      {/* AcroForm Fill & Edit Modal (Phase 4) */}
      {isFormModalOpen && (originalBytesRef.current || originalBuffer) && (
        <FormFillModal
          isOpen={isFormModalOpen}
          onClose={() => setIsFormModalOpen(false)}
          pdfBuffer={
            originalBytesRef.current
              ? originalBytesRef.current.slice().buffer
              : originalBuffer!
          }
          onSaveForm={handleSaveForm}
        />
      )}

      {/* PDF Metadata Editor Modal (Phase 4) */}
      {isMetadataModalOpen && (originalBytesRef.current || originalBuffer) && (
        <MetadataModal
          isOpen={isMetadataModalOpen}
          onClose={() => setIsMetadataModalOpen(false)}
          pdfBuffer={
            originalBytesRef.current
              ? originalBytesRef.current.slice().buffer
              : originalBuffer!
          }
          onSaveMetadata={handleSaveMetadata}
        />
      )}

      {/* Document Validation & Security Audit Modal (Phase 4) */}
      {isValidationModalOpen && (originalBytesRef.current || originalBuffer) && (
        <ValidationModal
          isOpen={isValidationModalOpen}
          onClose={() => setIsValidationModalOpen(false)}
          pdfBuffer={
            originalBytesRef.current
              ? originalBytesRef.current.slice().buffer
              : originalBuffer!
          }
        />
      )}

      {/* Page Crop Modal */}
      <CropModal
        isOpen={isCropModalOpen}
        onClose={() => setIsCropModalOpen(false)}
        currentPage={currentPage}
        pageCount={pageDimensions.length}
        pageDimension={pageDimensions[currentPage - 1]}
        previewThumbnail={pageThumbnails[currentPage]}
        onApplyCrop={handleApplyCrop}
      />

      {/* Uploaded / Selected Image Crop Modal */}
      <ImageCropModal
        isOpen={Boolean(pendingCropImage)}
        imageDataUrl={pendingCropImage?.dataUrl ?? null}
        mimeType={pendingCropImage?.mimeType ?? 'image/png'}
        naturalWidth={pendingCropImage?.width ?? 1}
        naturalHeight={pendingCropImage?.height ?? 1}
        mode={pendingCropImage?.editingObjectId ? 'edit' : 'insert'}
        onCancel={() => setPendingCropImage(null)}
        onConfirm={handleConfirmImageCrop}
      />

      {/* 40px Bottom Status Bar: Page Navigation (Left) & Zoom/Fullscreen (Right) */}
      <div
        role="toolbar"
        aria-label="Page navigation and zoom controls"
        className="editor-bottom-bar"
      >
        <div className="editor-bottom-group">
          <button
            type="button"
            className="topbar-icon-btn"
            disabled={currentPage <= 1}
            onClick={() => handleSelectPage(Math.max(1, currentPage - 1))}
            aria-label="Previous page"
            title="Previous page"
          >
            ‹
          </button>
          <div className="editor-bottom-page-counter">
            <input
              type="text"
              inputMode="numeric"
              value={currentPage}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '');
                if (!digits) return;
                const val = Number(digits);
                if (Number.isFinite(val) && val >= 1 && val <= pageDimensions.length) {
                  handleSelectPage(val);
                }
              }}
              aria-label="Current page number"
              className="editor-bottom-page-input"
            />
            <span className="editor-bottom-page-total">/ {Math.max(1, pageDimensions.length)}</span>
          </div>
          <button
            type="button"
            className="topbar-icon-btn"
            disabled={currentPage >= pageDimensions.length}
            onClick={() => handleSelectPage(Math.min(pageDimensions.length, currentPage + 1))}
            aria-label="Next page"
            title="Next page"
          >
            ›
          </button>
        </div>
        <div className="editor-bottom-group">
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            className="topbar-icon-btn editor-bottom-zoom-btn"
            onClick={() => setZoom(1.0)}
            aria-label="Reset zoom to 100%"
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="topbar-icon-btn editor-bottom-fit-btn"
            onClick={handleFitWidth}
            aria-label="Fit to width"
            title="Fit to width"
          >
            Fit
          </button>
          <div className="topbar-divider editor-bottom-divider" />
          <button
            type="button"
            className="topbar-icon-btn editor-bottom-fullscreen-btn"
            onClick={() => {
              if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
              } else {
                document.documentElement.requestFullscreen().catch(() => {});
              }
            }}
            aria-label="Toggle fullscreen"
            title="Toggle fullscreen"
          >
            ⛶
          </button>
        </div>
      </div>
    </div>
  );
};
