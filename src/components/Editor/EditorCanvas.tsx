import React, { useRef, useState, useEffect } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  EditorObject,
  EditorToolMode,
  PageDimension,
  Point2D,
  ResizeHandle,
  ExistingTextItem,
  ExistingImageItem,
  ContentEditState,
} from '../../types/editor';
import { EditorObjectLayer } from './EditorObjectLayer';
import {
  getPdfPointFromEvent,
  pdfToScreen,
  calculatePointsBoundingBox,
} from '../../services/pdf/editorCoordinates';
import { renderPageToCanvas } from '../../services/pdf/render';
import './EditorCanvas.css';

interface EditorCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageDimensions: PageDimension[];
  zoom: number;
  activeMode: EditorToolMode;
  objects: EditorObject[];
  selectedObjectId: string | null;
  onSelectObject: (id: string | null) => void;
  onAddObject: (newObj: EditorObject) => void;
  onUpdateObject: (updated: EditorObject) => void;
  onBeginInteraction?: () => void;
  onEndInteraction?: () => void;
  editingTextId?: string | null;
  onEditingTextIdChange?: (id: string | null) => void;
  currentPage: number;
  onPageVisible: (pageNumber: number) => void;
  existingTexts?: Record<number, ExistingTextItem[]>;
  existingImages?: Record<number, ExistingImageItem[]>;
  contentEdits?: ContentEditState;
  selectedExistingTextId?: string | null;
  selectedExistingImageId?: string | null;
  onSelectExistingText?: (id: string | null) => void;
  onSelectExistingImage?: (id: string | null) => void;
  onUpdateExistingText?: (updated: ExistingTextItem, commit?: boolean) => void;
  onCommitExistingText?: () => void;
  onZoomChange?: (newZoom: number) => void;
}

export const EditorCanvas: React.FC<EditorCanvasProps> = ({
  pdfDoc,
  pageDimensions,
  zoom,
  activeMode,
  objects,
  selectedObjectId,
  onSelectObject,
  onAddObject,
  onUpdateObject,
  onBeginInteraction,
  onEndInteraction,
  editingTextId: controlledEditingTextId,
  onEditingTextIdChange,
  onPageVisible,
  existingTexts,
  existingImages,
  contentEdits,
  selectedExistingTextId,
  selectedExistingImageId,
  onSelectExistingText,
  onSelectExistingImage,
  onUpdateExistingText,
  onCommitExistingText,
  onZoomChange,
}) => {
  const [editingExistingTextId, setEditingExistingTextId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const [visiblePageNumbers, setVisiblePageNumbers] = useState<Set<number>>(
    () => new Set([1, 2])
  );
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  // Interaction State
  const [uncontrolledEditingTextId, setUncontrolledEditingTextId] = useState<string | null>(null);
  const editingTextId =
    controlledEditingTextId !== undefined ? controlledEditingTextId : uncontrolledEditingTextId;
  const setEditingTextId = (id: string | null) => {
    if (onEditingTextIdChange) onEditingTextIdChange(id);
    else setUncontrolledEditingTextId(id);
  };

  // Dragging existing object
  const [dragState, setDragState] = useState<{
    objId: string;
    startClientX: number;
    startClientY: number;
    originalX: number;
    originalY: number;
  } | null>(null);

  // Resizing existing object
  const [resizeState, setResizeState] = useState<{
    objId: string;
    handle: ResizeHandle;
    startClientX: number;
    startClientY: number;
    originalX: number;
    originalY: number;
    originalWidth: number;
    originalHeight: number;
    aspectRatio?: number;
  } | null>(null);

  // Live drawing / dragging for creating new elements
  const [creationState, setCreationState] = useState<{
    pageNumber: number;
    startPt: Point2D;
    currentPt: Point2D;
    points?: Point2D[];
  } | null>(null);

  const [snapGuides, setSnapGuides] = useState<{
    pageNumber: number;
    xCenter?: boolean;
    yCenter?: boolean;
  } | null>(null);

  // Track page visibility via IntersectionObserver for memory-efficient lazy page rendering
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setVisiblePageNumbers(new Set(pageDimensions.map((d) => d.pageNumber)));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setVisiblePageNumbers((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const pNum = Number(entry.target.getAttribute('data-page-number'));
              if (pNum && !next.has(pNum)) {
                next.add(pNum);
                changed = true;
              }
            }
          }
          return changed ? next : prev;
        });
      },
      { root: containerRef.current, rootMargin: '600px 0px', threshold: 0.01 }
    );

    for (const dim of pageDimensions) {
      const el = document.getElementById(`editor-page-${dim.pageNumber}`);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [pageDimensions]);

  // Render visible PDF pages on canvas whenever zoom, visible set, or document changes
  useEffect(() => {
    const controller = new AbortController();

    pageDimensions.forEach(async (dim) => {
      if (!visiblePageNumbers.has(dim.pageNumber)) return;
      const canvas = canvasRefs.current.get(dim.pageNumber);
      if (!canvas) return;

      try {
        await renderPageToCanvas(pdfDoc, dim.pageNumber, canvas, {
          scale: zoom,
          signal: controller.signal,
        });
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'RenderingCancelledException') {
          return;
        }
        if (!controller.signal.aborted) {
          console.error(`Failed to render page ${dim.pageNumber}:`, err);
        }
      }
    });

    return () => {
      controller.abort();
    };
  }, [pdfDoc, pageDimensions, zoom, visiblePageNumbers]);

  // Mobile 2-finger pinch-to-zoom handler
  const handleTouchStartPinch = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && onZoomChange) {
      const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
      const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
      pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom };
    }
  };

  const handleTouchMovePinch = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current && onZoomChange) {
      const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
      const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchStartRef.current.dist > 10) {
        const nextZoom = Math.max(
          0.4,
          Math.min(3.0, Number((pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)).toFixed(2)))
        );
        onZoomChange(nextZoom);
      }
    }
  };

  const handleTouchEndPinch = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStartRef.current = null;
    }
  };

  // Track page scroll using maximum visible intersection in viewport (not just top 100px)
  const handleScroll = () => {
    const container = containerRef.current;
    if (!container || pageDimensions.length === 0) return;

    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    let bestPage = pageDimensions[0]!.pageNumber;
    let bestVisiblePx = -1;

    for (const dim of pageDimensions) {
      const pageEl = document.getElementById(`editor-page-${dim.pageNumber}`);
      if (!pageEl) continue;
      const top = pageEl.offsetTop;
      const bottom = top + pageEl.offsetHeight;
      const visiblePx = Math.max(0, Math.min(viewBottom, bottom) - Math.max(viewTop, top));
      if (visiblePx > bestVisiblePx) {
        bestVisiblePx = visiblePx;
        bestPage = dim.pageNumber;
      }
    }

    if (bestVisiblePx > 0) {
      onPageVisible(bestPage);
    }
  };

  // Drag Start for Object Movement
  const handleStartDrag = (objId: string, clientX: number, clientY: number) => {
    const obj = objects.find((o) => o.id === objId);
    if (!obj) return;

    onBeginInteraction?.();
    setDragState({
      objId,
      startClientX: clientX,
      startClientY: clientY,
      originalX: obj.x,
      originalY: obj.y,
    });
  };

  // Start Resizing Object
  const handleStartResize = (
    objId: string,
    handle: ResizeHandle,
    clientX: number,
    clientY: number
  ) => {
    const obj = objects.find((o) => o.id === objId);
    if (!obj) return;

    onBeginInteraction?.();
    setResizeState({
      objId,
      handle,
      startClientX: clientX,
      startClientY: clientY,
      originalX: obj.x,
      originalY: obj.y,
      originalWidth: obj.width,
      originalHeight: obj.height,
      aspectRatio: obj.type === 'image' ? obj.width / obj.height : undefined,
    });
  };

  // Helper to extract clientX/clientY from Mouse or Touch events
  const getCoords = (e: React.MouseEvent | React.TouchEvent) => {
    if ('touches' in e && e.touches.length > 0) {
      return { clientX: e.touches[0]!.clientX, clientY: e.touches[0]!.clientY };
    }
    if ('changedTouches' in e && e.changedTouches.length > 0) {
      return { clientX: e.changedTouches[0]!.clientX, clientY: e.changedTouches[0]!.clientY };
    }
    const me = e as React.MouseEvent;
    return { clientX: me.clientX, clientY: me.clientY };
  };

  // Creation: Pointer Down on Page
  const handlePagePointerDown = (
    pageNumber: number,
    e: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>
  ) => {
    onPageVisible(pageNumber);
    if (activeMode === 'select') {
      onSelectObject(null);
      setEditingTextId(null);
      return;
    }

    const { clientX, clientY } = getCoords(e);
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = getPdfPointFromEvent(clientX, clientY, rect, zoom);

    if (activeMode === 'text') {
      e.preventDefault();
      const newId = `text_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      onAddObject({
        id: newId,
        pageNumber,
        type: 'text',
        x: pt.x,
        y: pt.y,
        width: 180,
        height: 36,
        text: 'Add heading or text',
        fontFamily: 'Helvetica',
        fontSize: 16,
        color: '#202124',
        isBold: false,
        isItalic: false,
        lineHeight: 1.25,
      });
      setEditingTextId(newId);
      return;
    }

    if (activeMode === 'note') {
      e.preventDefault();
      const newId = `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      onAddObject({
        id: newId,
        pageNumber,
        type: 'note',
        x: pt.x,
        y: pt.y,
        width: 140,
        height: 90,
        text: 'Note text...',
        bgColor: '#fef3c7',
        textColor: '#202124',
        isOpen: true,
      });
      setEditingTextId(newId);
      return;
    }

    if (
      activeMode === 'symbol-check' ||
      activeMode === 'symbol-cross' ||
      activeMode === 'symbol-dot'
    ) {
      e.preventDefault();
      const symbolKind =
        activeMode === 'symbol-check' ? 'check' : activeMode === 'symbol-cross' ? 'cross' : 'dot';
      const newId = `symbol_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      onAddObject({
        id: newId,
        pageNumber,
        type: 'symbol',
        symbol: symbolKind,
        x: Math.max(0, pt.x - 10),
        y: Math.max(0, pt.y - 10),
        width: 22,
        height: 22,
        color: symbolKind === 'cross' ? '#d93025' : symbolKind === 'check' ? '#137333' : '#202124',
      });
      return;
    }

    if (activeMode === 'stamp') {
      e.preventDefault();
      const newId = `stamp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      onAddObject({
        id: newId,
        pageNumber,
        type: 'stamp',
        label: 'APPROVED',
        x: Math.max(0, pt.x - 63),
        y: Math.max(0, pt.y - 18),
        width: 126,
        height: 36,
        color: '#137333',
        opacity: 0.92,
      });
      return;
    }

    // Shapes, drawing, highlight: start drag creation
    setCreationState({
      pageNumber,
      startPt: pt,
      currentPt: pt,
      points: activeMode === 'drawing' ? [pt] : undefined,
    });
  };

  // Global Pointer Move
  const handlePointerMove = (e: React.MouseEvent | React.TouchEvent) => {
    if ('touches' in e && e.touches.length >= 2) {
      if (creationState) setCreationState(null);
      return;
    }
    const { clientX, clientY } = getCoords(e);

    // 1. Moving Object (with subtle page-center alignment snapping)
    if (dragState) {
      const deltaX = (clientX - dragState.startClientX) / zoom;
      const deltaY = (clientY - dragState.startClientY) / zoom;
      const obj = objects.find((o) => o.id === dragState.objId);
      if (obj) {
        let nextX = Math.round(dragState.originalX + deltaX);
        let nextY = Math.round(dragState.originalY + deltaY);
        const dim = pageDimensions.find((d) => d.pageNumber === obj.pageNumber);
        let xCenter = false;
        let yCenter = false;
        if (dim) {
          const objCenterX = nextX + obj.width / 2;
          const objCenterY = nextY + obj.height / 2;
          if (Math.abs(objCenterX - dim.width / 2) <= 5) {
            nextX = Math.round(dim.width / 2 - obj.width / 2);
            xCenter = true;
          }
          if (Math.abs(objCenterY - dim.height / 2) <= 5) {
            nextY = Math.round(dim.height / 2 - obj.height / 2);
            yCenter = true;
          }
        }
        setSnapGuides(xCenter || yCenter ? { pageNumber: obj.pageNumber, xCenter, yCenter } : null);
        onUpdateObject({
          ...obj,
          x: nextX,
          y: nextY,
        });
      }
      return;
    }

    // 2. Resizing Object
    if (resizeState) {
      const deltaX = (clientX - resizeState.startClientX) / zoom;
      const deltaY = (clientY - resizeState.startClientY) / zoom;
      const obj = objects.find((o) => o.id === resizeState.objId);
      if (!obj) return;

      let newX = resizeState.originalX;
      let newY = resizeState.originalY;
      let newW = resizeState.originalWidth;
      let newH = resizeState.originalHeight;

      const handle = resizeState.handle;

      if (handle.includes('e')) newW = Math.max(15, resizeState.originalWidth + deltaX);
      if (handle.includes('s')) newH = Math.max(15, resizeState.originalHeight + deltaY);
      if (handle.includes('w')) {
        const potentialW = resizeState.originalWidth - deltaX;
        if (potentialW > 15) {
          newW = potentialW;
          newX = resizeState.originalX + deltaX;
        }
      }
      if (handle.includes('n')) {
        const potentialH = resizeState.originalHeight - deltaY;
        if (potentialH > 15) {
          newH = potentialH;
          newY = resizeState.originalY + deltaY;
        }
      }

      // Aspect ratio lock for images
      if (resizeState.aspectRatio) {
        if (handle.includes('e') || handle.includes('w')) {
          newH = newW / resizeState.aspectRatio;
        } else {
          newW = newH * resizeState.aspectRatio;
        }
      }

      onUpdateObject({
        ...obj,
        x: Math.round(newX),
        y: Math.round(newY),
        width: Math.round(newW),
        height: Math.round(newH),
      });
      return;
    }

    // 3. Creating New Element
    if (creationState) {
      const pageEl = document.getElementById(`editor-page-${creationState.pageNumber}`);
      if (!pageEl) return;
      const rect = pageEl.getBoundingClientRect();
      const pt = getPdfPointFromEvent(clientX, clientY, rect, zoom);

      if (activeMode === 'drawing') {
        setCreationState((prev) => (prev ? {
          ...prev,
          currentPt: pt,
          points: [...(prev.points || []), pt],
        } : null));
      } else {
        setCreationState((prev) => (prev ? { ...prev, currentPt: pt } : null));
      }
    }
  };

  // Global Pointer Up
  const handlePointerUp = () => {
    if (dragState) {
      setDragState(null);
      setSnapGuides(null);
      onEndInteraction?.();
    }

    if (resizeState) {
      setResizeState(null);
      onEndInteraction?.();
    }

    if (creationState) {
      const { pageNumber, startPt, currentPt, points } = creationState;
      const newId = `${activeMode}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      if (activeMode === 'drawing' && points && points.length > 1) {
        const bbox = calculatePointsBoundingBox(points);
        onAddObject({
          id: newId,
          pageNumber,
          type: 'drawing',
          x: bbox.x,
          y: bbox.y,
          width: bbox.width,
          height: bbox.height,
          points,
          strokeColor: '#1a73e8',
          strokeWidth: 2.5,
        });
      } else if (activeMode === 'rectangle' || activeMode === 'circle') {
        const x = Math.min(startPt.x, currentPt.x);
        const y = Math.min(startPt.y, currentPt.y);
        const width = Math.max(20, Math.abs(currentPt.x - startPt.x));
        const height = Math.max(20, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: activeMode,
          x,
          y,
          width,
          height,
          strokeColor: '#1a73e8',
          strokeWidth: 2,
          fillColor: 'transparent',
        });
      } else if (activeMode === 'line' || activeMode === 'arrow') {
        const x = Math.min(startPt.x, currentPt.x);
        const y = Math.min(startPt.y, currentPt.y);
        const width = Math.max(20, Math.abs(currentPt.x - startPt.x));
        const height = Math.max(10, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: activeMode,
          x,
          y,
          width,
          height,
          strokeColor: '#1a73e8',
          strokeWidth: 2.5,
          fillColor: 'transparent',
        });
      } else if (activeMode === 'underline' || activeMode === 'strikethrough') {
        const isClickSnap =
          Math.abs(currentPt.x - startPt.x) < 4 && Math.abs(currentPt.y - startPt.y) < 4;
        const hitItem = isClickSnap
          ? (existingTexts?.[pageNumber] || []).find(
              (item) =>
                startPt.x >= item.x - 2 &&
                startPt.x <= item.x + item.width + 2 &&
                startPt.y >= item.y - 2 &&
                startPt.y <= item.y + item.height + 2
            )
          : undefined;
        const x = hitItem ? hitItem.x : Math.min(startPt.x, currentPt.x);
        const y = hitItem
          ? activeMode === 'underline'
            ? hitItem.y + Math.max(0, hitItem.height - 6)
            : hitItem.y
          : Math.min(startPt.y, currentPt.y);
        const width = hitItem ? Math.max(20, hitItem.width) : Math.max(40, Math.abs(currentPt.x - startPt.x));
        const height = hitItem
          ? activeMode === 'underline'
            ? 8
            : Math.max(12, hitItem.height)
          : Math.max(12, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: activeMode,
          x,
          y,
          width,
          height,
          strokeColor: activeMode === 'strikethrough' ? '#d93025' : '#1a73e8',
          strokeWidth: 2,
          fillColor: 'transparent',
        });
      } else if (activeMode === 'whiteout') {
        const x = Math.min(startPt.x, currentPt.x);
        const y = Math.min(startPt.y, currentPt.y);
        const width = Math.max(28, Math.abs(currentPt.x - startPt.x));
        const height = Math.max(14, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: 'whiteout',
          x,
          y,
          width,
          height,
          color: '#ffffff',
          opacity: 1,
        });
      } else if (activeMode === 'link') {
        const x = Math.min(startPt.x, currentPt.x);
        const y = Math.min(startPt.y, currentPt.y);
        const width = Math.max(70, Math.abs(currentPt.x - startPt.x));
        const height = Math.max(20, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: 'link',
          x,
          y,
          width,
          height,
          linkType: 'url',
          url: 'https://kloudpdf.com',
          targetPage: 1,
          borderColor: '#1a73e8',
          showBorder: true,
        });
      } else if (
        activeMode === 'form-text' ||
        activeMode === 'form-checkbox' ||
        activeMode === 'form-radio' ||
        activeMode === 'form-dropdown'
      ) {
        const x = Math.min(startPt.x, currentPt.x);
        const y = Math.min(startPt.y, currentPt.y);
        const isSmallToggle = activeMode === 'form-checkbox' || activeMode === 'form-radio';
        const width = isSmallToggle
          ? Math.max(18, Math.min(36, Math.abs(currentPt.x - startPt.x) || 20))
          : Math.max(120, Math.abs(currentPt.x - startPt.x));
        const height = isSmallToggle
          ? width
          : Math.max(24, Math.abs(currentPt.y - startPt.y));
        const fieldType =
          activeMode === 'form-checkbox'
            ? 'checkbox'
            : activeMode === 'form-radio'
            ? 'radio'
            : activeMode === 'form-dropdown'
            ? 'dropdown'
            : 'text';
        const suffix = Date.now().toString().slice(-4);

        onAddObject({
          id: newId,
          pageNumber,
          type: 'form-field',
          fieldType,
          fieldName: fieldType === 'radio' ? 'radio_group' : `${fieldType}_${suffix}`,
          x,
          y,
          width,
          height,
          defaultValue: fieldType === 'text' ? '' : fieldType === 'dropdown' ? 'Option 1' : undefined,
          radioValue: fieldType === 'radio' ? `Option_${suffix}` : undefined,
          isChecked: false,
          options: fieldType === 'dropdown' ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
          fontSize: 12,
        });
      } else if (activeMode === 'highlight') {
        const isClickSnap =
          Math.abs(currentPt.x - startPt.x) < 4 && Math.abs(currentPt.y - startPt.y) < 4;
        const hitItem = isClickSnap
          ? (existingTexts?.[pageNumber] || []).find(
              (item) =>
                startPt.x >= item.x - 2 &&
                startPt.x <= item.x + item.width + 2 &&
                startPt.y >= item.y - 2 &&
                startPt.y <= item.y + item.height + 2
            )
          : undefined;
        const x = hitItem ? hitItem.x : Math.min(startPt.x, currentPt.x);
        const y = hitItem ? hitItem.y : Math.min(startPt.y, currentPt.y);
        const width = hitItem ? Math.max(20, hitItem.width) : Math.max(30, Math.abs(currentPt.x - startPt.x));
        const height = hitItem ? Math.max(12, hitItem.height) : Math.max(14, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: 'highlight',
          x,
          y,
          width,
          height,
          color: '#ffeb3b',
          opacity: 0.35,
        });
      } else if (activeMode === 'redact') {
        const x = Math.min(startPt.x, currentPt.x);
        const y = Math.min(startPt.y, currentPt.y);
        const width = Math.max(30, Math.abs(currentPt.x - startPt.x));
        const height = Math.max(16, Math.abs(currentPt.y - startPt.y));

        onAddObject({
          id: newId,
          pageNumber,
          type: 'redaction',
          x,
          y,
          width,
          height,
          color: '#000000',
          strokeColor: '#ef4444',
          strokeWidth: 2,
        });
      }

      setCreationState(null);
    }
  };

  return (
    <main
      ref={containerRef}
      className={`editor-canvas-viewport ${activeMode !== 'select' ? 'mode-active' : ''}`}
      onScroll={handleScroll}
      onMouseMove={handlePointerMove}
      onMouseUp={handlePointerUp}
      onTouchMove={handlePointerMove}
      onTouchEnd={handlePointerUp}
      tabIndex={0}
      aria-label="PDF Document Pages Canvas"
    >
      <div className="editor-pages-scroll-stack">
        {pageDimensions.map((dim) => {
          const widthPx = pdfToScreen(dim.width, zoom);
          const heightPx = pdfToScreen(dim.height, zoom);

          return (
            <div
              key={dim.pageNumber}
              id={`editor-page-${dim.pageNumber}`}
              data-page-number={dim.pageNumber}
              className={`editor-page-card ${
                activeMode !== 'select' && activeMode !== 'edit-content' ? 'creation-active' : ''
              }`}
              style={{
                width: `${widthPx}px`,
                height: `${heightPx}px`,
              }}
              onMouseDown={(e) => handlePagePointerDown(dim.pageNumber, e)}
              onTouchStart={(e) => {
                handleTouchStartPinch(e);
                if (e.touches.length === 1) handlePagePointerDown(dim.pageNumber, e);
              }}
              onTouchMove={handleTouchMovePinch}
              onTouchEnd={handleTouchEndPinch}
            >
              {/* Page Number Tag */}
              <div className="editor-page-tag" aria-hidden="true">
                Page {dim.pageNumber}
              </div>

              {/* Underlying rendered PDF page canvas */}
              <canvas
                ref={(el) => {
                  if (el) canvasRefs.current.set(dim.pageNumber, el);
                }}
                className="pdf-page-canvas"
                style={{
                  width: `${widthPx}px`,
                  height: `${heightPx}px`,
                }}
              />

              {/* Phase 2: Interactive Existing Content Layer (modified items stay visible across all modes) */}
              <div
                className={`existing-content-layer ${activeMode !== 'edit-content' ? 'passive-preview' : ''}`}
                style={{ pointerEvents: activeMode === 'edit-content' ? 'auto' : 'none' }}
              >
                {/* Existing Images */}
                {(existingImages?.[dim.pageNumber] || []).map((img) => {
                  const liveImg = contentEdits?.modifiedImages[img.id] || img;
                  const isDirty = Boolean(liveImg.isModified || liveImg.isDeleted || liveImg.replacementDataUrl);
                  if (activeMode !== 'edit-content' && !isDirty) return null;
                  const isSelected = selectedExistingImageId === img.id && activeMode === 'edit-content';
                  return (
                    <div
                      key={img.id}
                      className={`existing-image-box ${isSelected ? 'selected' : ''} ${
                        liveImg.isDeleted ? 'is-deleted' : ''
                      } ${!isSelected && activeMode !== 'edit-content' ? 'is-passive' : ''}`}
                      style={{
                        left: `${pdfToScreen(img.x, zoom)}px`,
                        top: `${pdfToScreen(img.y, zoom)}px`,
                        width: `${pdfToScreen(img.width, zoom)}px`,
                        height: `${pdfToScreen(img.height, zoom)}px`,
                      }}
                      onMouseDown={(e) => {
                        if (activeMode === 'edit-content') e.stopPropagation();
                      }}
                      onClick={(e) => {
                        if (activeMode !== 'edit-content') return;
                        e.stopPropagation();
                        setEditingExistingTextId(null);
                        onSelectExistingImage?.(img.id);
                        onSelectExistingText?.(null);
                        onSelectObject(null);
                      }}
                      title={liveImg.isDeleted ? 'Deleted image' : 'Click to select, replace, or delete image'}
                    >
                      {liveImg.replacementDataUrl && (
                        <img
                          src={liveImg.replacementDataUrl}
                          alt="Replaced preview"
                          className="existing-image-preview-img"
                        />
                      )}
                      {liveImg.isDeleted && activeMode === 'edit-content' && <span>Deleted Image</span>}
                    </div>
                  );
                })}

                {/* Existing Texts */}
                {(existingTexts?.[dim.pageNumber] || []).map((item) => {
                  const liveItem = contentEdits?.modifiedTexts[item.id] || item;
                  const isDirty = Boolean(liveItem.isModified || liveItem.isDeleted);
                  if (activeMode !== 'edit-content' && !isDirty) return null;
                  const isSelected = selectedExistingTextId === item.id && activeMode === 'edit-content';
                  const isInlineEditing = editingExistingTextId === item.id && activeMode === 'edit-content';
                  return (
                    <div
                      key={item.id}
                      className={`existing-text-box ${isSelected ? 'selected' : ''} ${
                        liveItem.isDeleted ? 'is-deleted' : ''
                      } ${liveItem.isModified && !liveItem.isDeleted ? 'is-modified' : ''} ${
                        activeMode !== 'edit-content' ? 'is-passive' : ''
                      }`}
                      style={{
                        left: `${pdfToScreen(liveItem.x ?? item.x, zoom)}px`,
                        top: `${pdfToScreen(liveItem.y ?? item.y, zoom)}px`,
                        minWidth: `${pdfToScreen(item.width, zoom)}px`,
                        width:
                          isInlineEditing || (liveItem.isModified && !liveItem.isDeleted)
                            ? 'max-content'
                            : `${pdfToScreen(item.width, zoom)}px`,
                        height: `${pdfToScreen(item.height, zoom)}px`,
                        zIndex: isInlineEditing ? 20 : undefined,
                        fontSize: `${(liveItem.fontSize || 12) * zoom}px`,
                        fontWeight: liveItem.isBold ? 'bold' : 'normal',
                        fontStyle: liveItem.isItalic ? 'italic' : 'normal',
                        color: liveItem.color || '#000000',
                        fontFamily:
                          liveItem.fontFamily === 'TimesRoman'
                            ? 'Times New Roman, serif'
                            : liveItem.fontFamily === 'Courier'
                            ? 'Courier, monospace'
                            : 'Helvetica, Arial, sans-serif',
                      }}
                      onMouseDown={(e) => {
                        if (activeMode === 'edit-content') e.stopPropagation();
                      }}
                      onClick={(e) => {
                        if (activeMode !== 'edit-content') return;
                        e.stopPropagation();
                        onSelectExistingText?.(item.id);
                        onSelectExistingImage?.(null);
                        onSelectObject(null);
                      }}
                      onDoubleClick={(e) => {
                        if (activeMode !== 'edit-content' || liveItem.isDeleted || liveItem.unsupportedReason) return;
                        e.stopPropagation();
                        onSelectExistingText?.(item.id);
                        onSelectExistingImage?.(null);
                        onSelectObject(null);
                        if (onUpdateExistingText) setEditingExistingTextId(item.id);
                      }}
                      title={
                        liveItem.isDeleted
                          ? 'Deleted text'
                          : liveItem.unsupportedReason || 'Click to select or double-click to edit inline'
                      }
                    >
                      {isInlineEditing && onUpdateExistingText ? (
                        <input
                          type="text"
                          className="existing-inline-input"
                          autoFocus
                          value={liveItem.text}
                          style={{
                            font: 'inherit',
                            color: 'inherit',
                            width: `${Math.max(pdfToScreen(item.width, zoom), (liveItem.text.length + 2) * (liveItem.fontSize || 12) * zoom * 0.58)}px`,
                          }}
                          onChange={(e) =>
                            onUpdateExistingText(
                              {
                                ...liveItem,
                                text: e.target.value,
                                isModified: true,
                              },
                              false
                            )
                          }
                          onBlur={() => {
                            onCommitExistingText?.();
                            setEditingExistingTextId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === 'Escape') {
                              e.currentTarget.blur();
                            }
                          }}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                        />
                      ) : liveItem.isModified && !liveItem.isDeleted ? (
                        liveItem.text
                      ) : (
                        ''
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Interactive Object Layer (Phase 1) */}
              <EditorObjectLayer
                pageNumber={dim.pageNumber}
                zoom={zoom}
                objects={objects}
                selectedObjectId={selectedObjectId}
                onSelectObject={(id) => onSelectObject(id)}
                onUpdateObject={onUpdateObject}
                onStartDrag={handleStartDrag}
                onStartResize={handleStartResize}
                onBeginInteraction={onBeginInteraction}
                onEndInteraction={onEndInteraction}
                editingTextId={editingTextId}
                setEditingTextId={setEditingTextId}
                disablePointerEvents={activeMode === 'edit-content'}
              />

              {/* Page Center Snap Alignment Guides */}
              {snapGuides && snapGuides.pageNumber === dim.pageNumber && (
                <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 25 }}>
                  {snapGuides.xCenter && (
                    <div
                      style={{
                        position: 'absolute',
                        left: '50%',
                        top: 0,
                        bottom: 0,
                        width: 0,
                        borderLeft: '1px dashed #1a73e8',
                      }}
                    />
                  )}
                  {snapGuides.yCenter && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '50%',
                        left: 0,
                        right: 0,
                        height: 0,
                        borderTop: '1px dashed #1a73e8',
                      }}
                    />
                  )}
                </div>
              )}

              {/* Live creation preview overlay */}
              {creationState && creationState.pageNumber === dim.pageNumber && (
                <div className="editor-creation-overlay" style={{ pointerEvents: 'none' }}>
                  {activeMode === 'drawing' && creationState.points && (
                    <svg
                      width="100%"
                      height="100%"
                      style={{ position: 'absolute', top: 0, left: 0 }}
                    >
                      <path
                        d={creationState.points
                          .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pdfToScreen(pt.x, zoom)} ${pdfToScreen(pt.y, zoom)}`)
                          .join(' ')}
                        fill="none"
                        stroke="#1a73e8"
                        strokeWidth={2.5 * zoom}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}

                  {activeMode !== 'drawing' && (
                    <div
                      className="creation-box-preview"
                      style={{
                        position: 'absolute',
                        left: `${pdfToScreen(Math.min(creationState.startPt.x, creationState.currentPt.x), zoom)}px`,
                        top: `${pdfToScreen(Math.min(creationState.startPt.y, creationState.currentPt.y), zoom)}px`,
                        width: `${pdfToScreen(Math.abs(creationState.currentPt.x - creationState.startPt.x), zoom)}px`,
                        height: `${pdfToScreen(Math.abs(creationState.currentPt.y - creationState.startPt.y), zoom)}px`,
                        backgroundColor:
                          activeMode === 'highlight'
                            ? 'rgba(255, 235, 59, 0.35)'
                            : activeMode === 'whiteout'
                            ? 'rgba(255, 255, 255, 0.92)'
                            : activeMode === 'redact'
                            ? 'rgba(0, 0, 0, 0.75)'
                            : 'rgba(26, 115, 232, 0.08)',
                        border:
                          activeMode === 'redact'
                            ? '1.5px dashed #ef4444'
                            : activeMode === 'whiteout'
                            ? '1.5px dashed #71717a'
                            : '1.5px dashed var(--color-primary)',
                        borderRadius: activeMode === 'circle' ? '50%' : '2px',
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
};
