import React, { useState } from 'react';
import { Crop, X, Check } from 'lucide-react';
import { Button } from '../common/Button/Button';
import { PageDimension } from '../../types/editor';
import './CropModal.css';

export interface CropInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  applyToAll: boolean;
}

interface CropModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPage: number;
  pageCount: number;
  pageDimension?: PageDimension;
  previewThumbnail?: string;
  onApplyCrop: (insets: CropInsets) => Promise<void> | void;
}

export const CropModal: React.FC<CropModalProps> = ({
  isOpen,
  onClose,
  currentPage,
  pageCount,
  pageDimension,
  previewThumbnail,
  onApplyCrop,
}) => {
  const [top, setTop] = useState(0);
  const [right, setRight] = useState(0);
  const [bottom, setBottom] = useState(0);
  const [left, setLeft] = useState(0);
  const [applyToAll, setApplyToAll] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  if (!isOpen) return null;

  const pWidth = pageDimension?.width || 595;
  const pHeight = pageDimension?.height || 842;
  const maxHorizontalTrim = Math.max(0, Math.floor((pWidth - 72) / 2));
  const maxVerticalTrim = Math.max(0, Math.floor((pHeight - 72) / 2));

  const clampH = (v: number) => Math.max(0, Math.min(maxHorizontalTrim, Math.round(v) || 0));
  const clampV = (v: number) => Math.max(0, Math.min(maxVerticalTrim, Math.round(v) || 0));

  const topPct = Math.min(45, (top / pHeight) * 100);
  const bottomPct = Math.min(45, (bottom / pHeight) * 100);
  const leftPct = Math.min(45, (left / pWidth) * 100);
  const rightPct = Math.min(45, (right / pWidth) * 100);

  const hasChanges = top > 0 || right > 0 || bottom > 0 || left > 0;

  const setUniform = (pts: number) => {
    setTop(clampV(pts));
    setBottom(clampV(pts));
    setLeft(clampH(pts));
    setRight(clampH(pts));
  };

  const handleApply = async () => {
    if (!hasChanges) {
      onClose();
      return;
    }
    setIsApplying(true);
    try {
      await onApplyCrop({ top, right, bottom, left, applyToAll });
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="crop-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Crop PDF Pages">
      <div className="crop-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="crop-modal-header">
          <div className="crop-modal-title">
            <Crop size={18} className="text-primary" />
            <span>Crop Page {applyToAll ? `Margins (All ${pageCount} Pages)` : `${currentPage}`}</span>
          </div>
          <button type="button" className="crop-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="crop-modal-body">
          <div className="crop-preview-pane">
            <div className="crop-preview-stage" style={{ aspectRatio: `${pWidth} / ${pHeight}` }}>
              {previewThumbnail ? (
                <img src={previewThumbnail} alt={`Page ${currentPage} preview`} className="crop-preview-img" />
              ) : (
                <div className="crop-preview-placeholder">Page {currentPage}</div>
              )}
              <div
                className="crop-keep-box"
                style={{
                  top: `${topPct}%`,
                  right: `${rightPct}%`,
                  bottom: `${bottomPct}%`,
                  left: `${leftPct}%`,
                }}
              />
            </div>
            <div className="crop-dims-note">
              Result: {Math.round(pWidth - left - right)} × {Math.round(pHeight - top - bottom)} pt
            </div>
          </div>

          <div className="crop-controls-pane">
            <div className="crop-section-label">Quick Margin Trim</div>
            <div className="crop-preset-row">
              {[0, 18, 36, 54].map((pts) => (
                <button
                  key={pts}
                  type="button"
                  className={`crop-preset-btn ${top === pts && right === pts && bottom === pts && left === pts ? 'active' : ''}`}
                  onClick={() => setUniform(pts)}
                >
                  {pts === 0 ? 'Reset' : `${pts}pt`}
                </button>
              ))}
            </div>

            <div className="crop-inputs-grid">
              <label className="crop-field">
                <span>Top (pt)</span>
                <input
                  type="number"
                  min={0}
                  max={maxVerticalTrim}
                  value={top}
                  onChange={(e) => setTop(clampV(Number(e.target.value)))}
                />
              </label>
              <label className="crop-field">
                <span>Bottom (pt)</span>
                <input
                  type="number"
                  min={0}
                  max={maxVerticalTrim}
                  value={bottom}
                  onChange={(e) => setBottom(clampV(Number(e.target.value)))}
                />
              </label>
              <label className="crop-field">
                <span>Left (pt)</span>
                <input
                  type="number"
                  min={0}
                  max={maxHorizontalTrim}
                  value={left}
                  onChange={(e) => setLeft(clampH(Number(e.target.value)))}
                />
              </label>
              <label className="crop-field">
                <span>Right (pt)</span>
                <input
                  type="number"
                  min={0}
                  max={maxHorizontalTrim}
                  value={right}
                  onChange={(e) => setRight(clampH(Number(e.target.value)))}
                />
              </label>
            </div>

            {pageCount > 1 && (
              <label className="crop-scope-checkbox">
                <input
                  type="checkbox"
                  checked={applyToAll}
                  onChange={(e) => setApplyToAll(e.target.checked)}
                />
                <span>Apply crop to all {pageCount} pages</span>
              </label>
            )}
          </div>
        </div>

        <div className="crop-modal-footer">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleApply}
            disabled={!hasChanges || isApplying}
            icon={<Check size={14} />}
          >
            {isApplying ? 'Cropping...' : 'Apply Crop'}
          </Button>
        </div>
      </div>
    </div>
  );
};
