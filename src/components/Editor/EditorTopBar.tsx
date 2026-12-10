import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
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
  zoom: _zoom,
  onZoomChange: _onZoomChange,
  onFitWidth,
  onResetZoom: _onResetZoom,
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
          {hasEdits && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontSize: '12px',
                color: '#64748B',
                marginLeft: '6px',
                fontWeight: 500,
              }}
            >
              • Modified
            </span>
          )}
        </div>
      </div>

      {/* Right section: Undo, Redo, Overflow Menu & Download PDF */}
      <div className="topbar-center">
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
      </div>

      {/* Right section: Document Tools dropdown & Download PDF */}
      <div className="topbar-right">
        {/* Document Tools dropdown */}
        {(hasDocTools || onChangeFile || hasEdits) && (
          <div className="topbar-more-container" ref={moreMenuRef} style={{ display: 'block' }}>
            <button
              type="button"
              className={`topbar-tool-pill topbar-more-btn ${hasForm || isScannedDetected ? 'highlight-form' : ''}`}
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              aria-expanded={moreMenuOpen}
              aria-label="Document actions"
              title="Forms, Metadata, Validate, Flatten & OCR"
            >
              <SlidersHorizontal size={15} />
              <span className="more-label">Document Tools</span>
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
                {onChangeFile && (
                  <button
                    type="button"
                    className="topbar-more-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onChangeFile();
                    }}
                  >
                    <FileText size={15} />
                    <span>Start with other file</span>
                  </button>
                )}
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
