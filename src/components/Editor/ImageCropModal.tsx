import React, { useEffect, useRef, useState } from 'react';
import { Crop, RotateCcw, X } from 'lucide-react';
import './ImageCropModal.css';

interface CropPercentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type AspectPreset = 'free' | '1:1' | '4:3' | '16:9';
type DragCorner = 'move' | 'nw' | 'ne' | 'sw' | 'se';

export interface ImageCropModalProps {
  isOpen: boolean;
  imageDataUrl: string | null;
  mimeType: 'image/png' | 'image/jpeg';
  naturalWidth: number;
  naturalHeight: number;
  mode: 'insert' | 'edit';
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string, width: number, height: number) => void;
}

const DEFAULT_RECT: CropPercentRect = { x: 0, y: 0, width: 100, height: 100 };

const PRESET_RATIOS: Record<AspectPreset, number | null> = {
  free: null,
  '1:1': 1,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
};

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  imageDataUrl,
  mimeType,
  naturalWidth,
  naturalHeight,
  mode,
  onCancel,
  onConfirm,
}) => {
  const [rect, setRect] = useState<CropPercentRect>(DEFAULT_RECT);
  const [preset, setPreset] = useState<AspectPreset>('free');
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    type: DragCorner;
    startX: number;
    startY: number;
    orig: CropPercentRect;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRect(DEFAULT_RECT);
      setPreset('free');
    }
  }, [isOpen, imageDataUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  useEffect(() => {
    const handleMove = (clientX: number, clientY: number) => {
      const drag = dragRef.current;
      const box = containerRef.current;
      if (!drag || !box) return;
      const bounds = box.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;

      const dxPct = ((clientX - drag.startX) / bounds.width) * 100;
      const dyPct = ((clientY - drag.startY) / bounds.height) * 100;
      const o = drag.orig;
      const minSize = 8;

      if (drag.type === 'move') {
        const nextX = Math.max(0, Math.min(100 - o.width, o.x + dxPct));
        const nextY = Math.max(0, Math.min(100 - o.height, o.y + dyPct));
        setRect({ ...o, x: nextX, y: nextY });
        return;
      }

      let left = o.x;
      let top = o.y;
      let right = o.x + o.width;
      let bottom = o.y + o.height;

      if (drag.type === 'nw' || drag.type === 'sw') {
        left = Math.max(0, Math.min(right - minSize, o.x + dxPct));
      }
      if (drag.type === 'ne' || drag.type === 'se') {
        right = Math.min(100, Math.max(left + minSize, o.x + o.width + dxPct));
      }
      if (drag.type === 'nw' || drag.type === 'ne') {
        top = Math.max(0, Math.min(bottom - minSize, o.y + dyPct));
      }
      if (drag.type === 'sw' || drag.type === 'se') {
        bottom = Math.min(100, Math.max(top + minSize, o.y + o.height + dyPct));
      }

      let w = right - left;
      let h = bottom - top;
      const targetRatio = PRESET_RATIOS[preset];
      if (targetRatio && naturalWidth > 0 && naturalHeight > 0) {
        const imgAspect = naturalWidth / naturalHeight;
        // wPct / hPct * imgAspect = targetRatio => hPct = (wPct * imgAspect) / targetRatio
        const desiredH = (w * imgAspect) / targetRatio;
        if (drag.type === 'nw' || drag.type === 'ne') {
          const nextTop = Math.max(0, bottom - desiredH);
          h = bottom - nextTop;
          top = nextTop;
          w = (h * targetRatio) / imgAspect;
          if (drag.type === 'nw') left = Math.max(0, right - w);
        } else {
          const maxH = 100 - top;
          h = Math.min(maxH, desiredH);
          w = (h * targetRatio) / imgAspect;
          if (left + w > 100) {
            w = 100 - left;
            h = (w * imgAspect) / targetRatio;
          }
        }
      }

      setRect({
        x: Math.max(0, left),
        y: Math.max(0, top),
        width: Math.max(minSize, Math.min(100 - left, w)),
        height: Math.max(minSize, Math.min(100 - top, h)),
      });
    };

    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) handleMove(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onEnd = () => {
      dragRef.current = null;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchend', onEnd);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchend', onEnd);
    };
  }, [preset, naturalWidth, naturalHeight]);

  if (!isOpen || !imageDataUrl) return null;

  const applyPreset = (next: AspectPreset) => {
    setPreset(next);
    const ratio = PRESET_RATIOS[next];
    if (!ratio || naturalWidth <= 0 || naturalHeight <= 0) {
      setRect(DEFAULT_RECT);
      return;
    }
    const imgAspect = naturalWidth / naturalHeight;
    let w = 80;
    let h = (w * imgAspect) / ratio;
    if (h > 85) {
      h = 85;
      w = (h * ratio) / imgAspect;
    }
    setRect({
      x: (100 - w) / 2,
      y: (100 - h) / 2,
      width: w,
      height: h,
    });
  };

  const cropPxX = Math.max(0, Math.round((rect.x / 100) * naturalWidth));
  const cropPxY = Math.max(0, Math.round((rect.y / 100) * naturalHeight));
  const cropPxW = Math.max(1, Math.min(naturalWidth - cropPxX, Math.round((rect.width / 100) * naturalWidth)));
  const cropPxH = Math.max(1, Math.min(naturalHeight - cropPxY, Math.round((rect.height / 100) * naturalHeight)));

  const handleCropConfirm = () => {
    if (cropPxX === 0 && cropPxY === 0 && cropPxW === naturalWidth && cropPxH === naturalHeight) {
      onConfirm(imageDataUrl, naturalWidth, naturalHeight);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = cropPxW;
      canvas.height = cropPxH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onConfirm(imageDataUrl, naturalWidth, naturalHeight);
        return;
      }
      ctx.drawImage(img, cropPxX, cropPxY, cropPxW, cropPxH, 0, 0, cropPxW, cropPxH);
      const croppedUrl = canvas.toDataURL(mimeType, mimeType === 'image/jpeg' ? 0.92 : undefined);
      onConfirm(croppedUrl, cropPxW, cropPxH);
    };
    img.src = imageDataUrl;
  };

  const startDrag = (type: DragCorner, clientX: number, clientY: number, e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    dragRef.current = { type, startX: clientX, startY: clientY, orig: { ...rect } };
  };

  return (
    <div
      className="img-crop-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="img-crop-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="img-crop-card">
        <div className="img-crop-header">
          <div className="img-crop-title" id="img-crop-modal-title">
            <Crop size={16} />
            <span>{mode === 'insert' ? 'Crop Uploaded Image' : 'Crop Selected Image'}</span>
          </div>
          <button
            type="button"
            className="img-crop-close"
            onClick={onCancel}
            aria-label="Close image crop modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="img-crop-toolbar">
          <div className="img-crop-ratios" role="group" aria-label="Aspect ratio presets">
            {(['free', '1:1', '4:3', '16:9'] as AspectPreset[]).map((r) => (
              <button
                key={r}
                type="button"
                className={`img-crop-ratio-btn ${preset === r ? 'active' : ''}`}
                onClick={() => applyPreset(r)}
              >
                {r === 'free' ? 'Free' : r}
              </button>
            ))}
            <button
              type="button"
              className="img-crop-ratio-btn"
              onClick={() => {
                setPreset('free');
                setRect(DEFAULT_RECT);
              }}
              title="Reset crop area"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          </div>
          <span className="img-crop-dims">
            {cropPxW} × {cropPxH} px
          </span>
        </div>

        <div className="img-crop-stage">
          <div ref={containerRef} className="img-crop-canvas-wrap">
            <img src={imageDataUrl} alt="Upload preview to crop" className="img-crop-source-img" />
            <div
              className="img-crop-box"
              style={{
                left: `${rect.x}%`,
                top: `${rect.y}%`,
                width: `${rect.width}%`,
                height: `${rect.height}%`,
              }}
              onMouseDown={(e) => startDrag('move', e.clientX, e.clientY, e)}
              onTouchStart={(e) => {
                if (e.touches[0]) startDrag('move', e.touches[0].clientX, e.touches[0].clientY, e);
              }}
            >
              <div className="img-crop-grid-h" style={{ top: '33.33%' }} />
              <div className="img-crop-grid-h" style={{ top: '66.66%' }} />
              <div className="img-crop-grid-v" style={{ left: '33.33%' }} />
              <div className="img-crop-grid-v" style={{ left: '66.66%' }} />
              {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                <div
                  key={corner}
                  className={`img-crop-handle ${corner}`}
                  onMouseDown={(e) => startDrag(corner, e.clientX, e.clientY, e)}
                  onTouchStart={(e) => {
                    if (e.touches[0]) startDrag(corner, e.touches[0].clientX, e.touches[0].clientY, e);
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="img-crop-footer">
          {mode === 'insert' ? (
            <>
              <button type="button" className="img-crop-btn-secondary" onClick={onCancel}>
                Cancel
              </button>
              <button
                type="button"
                className="img-crop-btn-secondary"
                onClick={() => onConfirm(imageDataUrl, naturalWidth, naturalHeight)}
              >
                Use Full Image
              </button>
              <button type="button" className="img-crop-btn-primary" onClick={handleCropConfirm}>
                <Crop size={14} />
                Crop &amp; Insert
              </button>
            </>
          ) : (
            <>
              <button type="button" className="img-crop-btn-secondary" onClick={onCancel}>
                Cancel
              </button>
              <button type="button" className="img-crop-btn-primary" onClick={handleCropConfirm}>
                <Crop size={14} />
                Apply Crop
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
