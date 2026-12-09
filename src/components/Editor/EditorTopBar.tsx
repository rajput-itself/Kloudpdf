import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  FileText,
  RotateCcw,
  ScanText,
  Layers,
  FileCheck2,
  Tag,
  CheckSquare,
  ChevronDown,
  SlidersHorizontal,
  Crop,
} from 'lucide-react';
import { Button } from '../common/Button/Button';
import './EditorTopBar.css';

interface EditorTopBarProps {
  documentName: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number; // 0.4 to 2.5
  onZoomChange: (newZoom: number) => void;
  onFitWidth: () => void;
  onResetZoom: () => void;
  onDownload: () => void;
  onBack: () => void;
  onChangeFile?: () => void;
  onResetEdits: () => void;
  isExporting: boolean;
  hasEdits: boolean;
  onOpenOcr?: () => void;
  isScannedDetected?: boolean;
  onOpenFormFill?: () => void;
  hasForm?: boolean;
  onFlatten?: () => void;
  onOpenMetadata?: () => void;
  onOpenValidation?: () => void;
  onOpenCropModal?: () => void;
}

export const EditorTopBar: React.FC<EditorTopBarProps> = ({
  documentName,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  onZoomChange,
  onFitWidth,
  onResetZoom,
  onDownload,
  onBack,
  onChangeFile,
  onResetEdits,
  isExporting,
  hasEdits,
  onOpenOcr,
  isScannedDetected,
  onOpenFormFill,
  hasForm,
  onFlatten,
  onOpenMetadata,
  onOpenValidation,
  onOpenCropModal,
}) => {
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const zoomPercentage = Math.round(zoom * 100);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [moreMenuOpen]);

  const handleZoomIn = () => {
    onZoomChange(Math.min(2.5, Number((zoom + 0.15).toFixed(2))));
  };

  const handleZoomOut = () => {
    onZoomChange(Math.max(0.4, Number((zoom - 0.15).toFixed(2))));
  };

  const hasDocTools = Boolean(
    onOpenFormFill || onOpenMetadata || onOpenValidation || onFlatten || onOpenOcr || onOpenCropModal
  );

  return (
    <header className="editor-topbar">
      {/* Left section: Back navigation & document title */}
      <div className="topbar-left">
        <button
          type="button"
          className="topbar-back-btn"
          onClick={onBack}
          title="Back to PDF Tools"
          aria-label="Back to PDF Tools"
        >
          <ArrowLeft size={18} />
          <span className="back-text">Tools</span>
        </button>

        <div className="topbar-divider topbar-hide-xs" />

        <div className="topbar-doc-info" title={documentName}>
          <FileText size={17} className="doc-icon text-primary topbar-hide-xs" />
          <span className="doc-title">{documentName || 'Document.pdf'}</span>
          {hasEdits && <span className="doc-unsaved-badge">Modified</span>}
        </div>
        {onChangeFile && (
          <button
            type="button"
            className="topbar-back-btn"
            onClick={onChangeFile}
            title="Start with other file"
            aria-label="Start with other file"
            style={{ marginLeft: '4px' }}
          >
            <span className="back-text">Start with other file</span>
          </button>
        )}
      </div>

      {/* Middle section: History & Zoom controls */}
      <div className="topbar-center">
        {/* Undo / Redo */}
        <div className="topbar-history-group">
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z / ⌘Z)"
            aria-label="Undo"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z / ⌘Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 size={17} />
          </button>
        </div>

        <div className="topbar-divider topbar-hide-sm" />

        {/* Zoom controls (compact on mobile, full on desktop) */}
        <div className="topbar-zoom-group">
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={handleZoomOut}
            disabled={zoom <= 0.45}
            title="Zoom Out"
            aria-label="Zoom Out"
          >
            <ZoomOut size={16} />
          </button>

          <button
            type="button"
            className="topbar-zoom-label-btn"
            onClick={onResetZoom}
            title="Click to reset to 100%"
          >
            {zoomPercentage}%
          </button>

          <button
            type="button"
            className="topbar-icon-btn"
            onClick={handleZoomIn}
            disabled={zoom >= 2.45}
            title="Zoom In"
            aria-label="Zoom In"
          >
            <ZoomIn size={16} />
          </button>

          <button
            type="button"
            className="topbar-icon-btn topbar-fit-btn"
            onClick={onFitWidth}
            title="Fit to Page Width"
            aria-label="Fit to Width"
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>

      {/* Right section: Document tools, Reset edits & Download PDF */}
      <div className="topbar-right">
        {/* Wide desktop inline pills */}
        <div className="topbar-inline-pills">
          {onOpenFormFill && (
            <button
              type="button"
              className={`topbar-tool-pill ${hasForm ? 'highlight-form' : ''}`}
              onClick={onOpenFormFill}
              title={hasForm ? 'Interactive AcroForm fields detected. Fill & Edit Forms' : 'Inspect Form Fields'}
            >
              <CheckSquare size={14} />
              <span className="pill-text">Forms</span>
              {hasForm && <span className="pill-dot" />}
            </button>
          )}

          {onOpenMetadata && (
            <button
              type="button"
              className="topbar-tool-pill"
              onClick={onOpenMetadata}
              title="View and Edit Document Metadata"
            >
              <Tag size={14} />
              <span className="pill-text">Metadata</span>
            </button>
          )}

          {onOpenValidation && (
            <button
              type="button"
              className="topbar-tool-pill"
              onClick={onOpenValidation}
              title="Validate PDF Structure and Security Posture"
            >
              <FileCheck2 size={14} />
              <span className="pill-text">Validate</span>
            </button>
          )}

          {onOpenCropModal && (
            <button
              type="button"
              className="topbar-tool-pill"
              onClick={onOpenCropModal}
              title="Crop Page Margins"
            >
              <Crop size={14} />
              <span className="pill-text">Crop</span>
            </button>
          )}

          {onFlatten && (
            <button
              type="button"
              className="topbar-tool-pill"
              onClick={onFlatten}
              title="Flatten all form fields and annotations into static artwork"
            >
              <Layers size={14} />
              <span className="pill-text">Flatten</span>
            </button>
          )}

          {onOpenOcr && (
            <button
              type="button"
              className={`topbar-ocr-btn ${isScannedDetected ? 'scanned-highlight' : ''}`}
              onClick={onOpenOcr}
              title={
                isScannedDetected
                  ? 'Scanned page detected! Click to recognize text (OCR)'
                  : 'Recognize text on page (OCR)'
              }
            >
              <ScanText size={15} />
              <span className="ocr-btn-text">Recognize Text</span>
              {isScannedDetected && <span className="ocr-pulse-dot" />}
            </button>
          )}
        </div>

        {/* Compact "Doc Tools" dropdown for medium desktop, tablet & phone (< 1240px) */}
        {hasDocTools && (
          <div className="topbar-more-container" ref={moreMenuRef}>
            <button
              type="button"
              className={`topbar-tool-pill topbar-more-btn ${hasForm || isScannedDetected ? 'highlight-form' : ''}`}
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              aria-expanded={moreMenuOpen}
              aria-label="Document actions"
              title="Forms, Metadata, Validate, Flatten & OCR"
            >
              <SlidersHorizontal size={15} />
              <span className="more-label">Doc</span>
              {(hasForm || isScannedDetected) && <span className="pill-dot" />}
              <ChevronDown size={13} />
            </button>

            {moreMenuOpen && (
              <div className="topbar-more-menu" role="menu">
                {onOpenFormFill && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenFormFill();
                    }}
                  >
                    <CheckSquare size={15} />
                    <span>Forms {hasForm ? '(Detected)' : ''}</span>
                  </button>
                )}
                {onOpenMetadata && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenMetadata();
                    }}
                  >
                    <Tag size={15} />
                    <span>Metadata</span>
                  </button>
                )}
                {onOpenValidation && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenValidation();
                    }}
                  >
                    <FileCheck2 size={15} />
                    <span>Validate Security</span>
                  </button>
                )}
                {onOpenCropModal && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenCropModal();
                    }}
                  >
                    <Crop size={15} />
                    <span>Crop Pages</span>
                  </button>
                )}
                {onOpenCropModal && (
            <button
              type="button"
              className="topbar-tool-pill"
              onClick={onOpenCropModal}
              title="Crop Page Margins"
            >
              <Crop size={14} />
              <span className="pill-text">Crop</span>
            </button>
          )}

          {onFlatten && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onFlatten();
                    }}
                  >
                    <Layers size={15} />
                    <span>Flatten PDF</span>
                  </button>
                )}
                {onOpenOcr && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenOcr();
                    }}
                  >
                    <ScanText size={15} />
                    <span>Recognize Text (OCR)</span>
                  </button>
                )}
                <button
                  type="button"
                  className="topbar-more-item topbar-more-fit-item"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onFitWidth();
                  }}
                >
                  <Maximize2 size={15} />
                  <span>Fit Page Width</span>
                </button>
                {hasEdits && (
                  <button
                    type="button"
                    className="topbar-more-item topbar-more-danger"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onResetEdits();
                    }}
                  >
                    <RotateCcw size={15} />
                    <span>Reset All Edits</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {hasEdits && (
          <button
            type="button"
            className="topbar-reset-btn"
            onClick={onResetEdits}
            title="Clear all inserted elements"
          >
            <RotateCcw size={14} />
            <span className="reset-text">Reset Edits</span>
          </button>
        )}

        <Button
          variant="primary"
          size="sm"
          onClick={onDownload}
          disabled={isExporting}
          icon={<Download size={16} />}
          isLoading={isExporting}
        >
          {isExporting ? (
            <span className="download-text-short">...</span>
          ) : (
            <>
              <span className="download-text-full">Download PDF</span>
              <span className="download-text-short">Save</span>
            </>
          )}
        </Button>
      </div>
    </header>
  );
};
