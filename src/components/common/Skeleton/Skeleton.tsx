import React, { useEffect, useState } from 'react';
import './Skeleton.css';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  borderRadius?: string | number;
  animated?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Delays showing a loading skeleton briefly (default 150ms) so fast local
 * operations complete without flickering.
 */
export function useDelayedLoading(isLoading: boolean, thresholdMs = 150): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), thresholdMs);
    return () => window.clearTimeout(timer);
  }, [isLoading, thresholdMs]);

  return visible;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 16,
  borderRadius,
  animated = true,
  className = '',
  style,
}) => (
  <span
    aria-hidden="true"
    className={`kp-skeleton ${animated ? 'kp-skeleton--animated' : ''} ${className}`.trim()}
    style={{
      width,
      height,
      borderRadius,
      ...style,
    }}
  />
);

export const SkeletonTitle: React.FC<{
  width?: string | number;
  height?: string | number;
  animated?: boolean;
}> = ({ width = '42%', height = 28, animated = true }) => (
  <Skeleton width={width} height={height} borderRadius={6} animated={animated} />
);

export const SkeletonText: React.FC<{
  lines?: number;
  lineHeight?: number;
  animated?: boolean;
  className?: string;
}> = ({ lines = 3, lineHeight = 14, animated = true, className = '' }) => (
  <div className={`kp-skeleton-stack ${className}`.trim()} aria-hidden="true">
    {Array.from({ length: lines }).map((_, idx) => (
      <Skeleton
        key={idx}
        width={idx === lines - 1 && lines > 1 ? '72%' : '100%'}
        height={lineHeight}
        borderRadius={4}
        animated={animated}
      />
    ))}
  </div>
);

export const SkeletonButton: React.FC<{
  width?: string | number;
  height?: number;
  animated?: boolean;
}> = ({ width = 120, height = 36, animated = true }) => (
  <Skeleton width={width} height={height} borderRadius={6} animated={animated} />
);

export const SkeletonIcon: React.FC<{
  size?: number;
  rounded?: boolean;
  animated?: boolean;
}> = ({ size = 20, rounded = false, animated = true }) => (
  <Skeleton
    width={size}
    height={size}
    borderRadius={rounded ? '50%' : 6}
    animated={animated}
    style={{ flexShrink: 0 }}
  />
);

export const SkeletonImage: React.FC<{
  width?: string | number;
  height?: string | number;
  aspectRatio?: string;
  animated?: boolean;
}> = ({ width = '100%', height = 160, aspectRatio, animated = true }) => (
  <Skeleton
    width={width}
    height={aspectRatio ? 'auto' : height}
    borderRadius={6}
    animated={animated}
    style={aspectRatio ? { aspectRatio } : undefined}
  />
);

export const SkeletonCard: React.FC<{
  lines?: number;
  withIcon?: boolean;
  animated?: boolean;
}> = ({ lines = 2, withIcon = true, animated = true }) => (
  <div className="kp-skeleton-card" aria-hidden="true">
    {withIcon && <SkeletonIcon size={36} animated={animated} />}
    <Skeleton width="65%" height={18} borderRadius={5} animated={animated} />
    <SkeletonText lines={lines} lineHeight={13} animated={animated} />
  </div>
);

export const SkeletonGrid: React.FC<{
  count?: number;
  columns?: number;
  animated?: boolean;
}> = ({ count = 6, animated = true }) => (
  <div className="kp-skeleton-grid" role="status" aria-busy="true" aria-label="Loading items">
    {Array.from({ length: count }).map((_, idx) => (
      <SkeletonCard key={idx} animated={animated} />
    ))}
  </div>
);

export const SkeletonTable: React.FC<{
  rows?: number;
  cols?: number;
  animated?: boolean;
}> = ({ rows = 5, cols = 4, animated = true }) => (
  <div className="kp-skeleton-table" role="status" aria-busy="true" aria-label="Loading table preview">
    {Array.from({ length: rows }).map((_, rIdx) => (
      <div
        key={rIdx}
        className="kp-skeleton-table-row"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        aria-hidden="true"
      >
        {Array.from({ length: cols }).map((__, cIdx) => (
          <Skeleton
            key={cIdx}
            height={rIdx === 0 ? 15 : 13}
            width={cIdx === 0 ? '85%' : '70%'}
            borderRadius={4}
            animated={animated}
          />
        ))}
      </div>
    ))}
  </div>
);

export const SkeletonUpload: React.FC<{ animated?: boolean }> = ({ animated = true }) => (
  <div className="kp-skeleton-upload" role="status" aria-busy="true" aria-label="Loading upload zone">
    <SkeletonIcon size={44} rounded animated={animated} />
    <Skeleton width="75%" height={18} animated={animated} style={{ maxWidth: 220 }} />
    <Skeleton width="55%" height={13} animated={animated} style={{ maxWidth: 150 }} />
    <SkeletonButton width="min(160px, 100%)" height={42} animated={animated} />
  </div>
);

export const SkeletonToolbar: React.FC<{ count?: number; animated?: boolean }> = ({
  count = 8,
  animated = true,
}) => (
  <div className="kp-skeleton-toolbar" aria-hidden="true">
    {Array.from({ length: count }).map((_, idx) => (
      <Skeleton key={idx} width={64} height={28} borderRadius={6} animated={animated} />
    ))}
  </div>
);

export const SkeletonSidebar: React.FC<{ pages?: number; animated?: boolean }> = ({
  pages = 4,
  animated = true,
}) => (
  <div className="kp-skeleton-sidebar" aria-hidden="true">
    <div className="kp-skeleton-row" style={{ justifyContent: 'space-between' }}>
      <Skeleton width={70} height={14} animated={animated} />
      <SkeletonIcon size={24} animated={animated} />
    </div>
    {Array.from({ length: pages }).map((_, idx) => (
      <div key={idx} className="kp-skeleton-stack" style={{ alignItems: 'center', gap: 6 }}>
        <Skeleton width={120} height={155} borderRadius={4} animated={animated} />
        <Skeleton width={24} height={11} borderRadius={3} animated={animated} />
      </div>
    ))}
  </div>
);

export const SkeletonPDFPreview: React.FC<{
  showSidebar?: boolean;
  showToolbar?: boolean;
  minHeight?: number | string;
  animated?: boolean;
}> = ({ showSidebar = true, showToolbar = true, minHeight = 520, animated = true }) => (
  <div
    className="kp-skeleton-pdf-preview"
    style={{ minHeight }}
    role="status"
    aria-busy="true"
    aria-label="Loading PDF preview"
  >
    {showSidebar && <SkeletonSidebar animated={animated} />}
    <div className="kp-skeleton-pdf-stage">
      {showToolbar && <SkeletonToolbar animated={animated} />}
      <div className="kp-skeleton-pdf-canvas">
        <Skeleton
          width="100%"
          height={440}
          borderRadius={4}
          animated={animated}
          style={{ maxWidth: 420 }}
        />
      </div>
    </div>
  </div>
);

export const SkeletonToolPage: React.FC<{
  withSettings?: boolean;
  animated?: boolean;
  label?: string;
}> = ({ animated = true, label = 'Loading workspace' }) => (
  <div className="kp-skeleton-tool-page" role="status" aria-busy="true" aria-label={label}>
    <Skeleton width={130} height={14} borderRadius={4} animated={animated} />
    <div className="kp-skeleton-stack" style={{ alignItems: 'center', gap: 12, margin: '8px auto 0', width: '100%', maxWidth: 680 }}>
      <SkeletonIcon size={60} animated={animated} />
      <SkeletonTitle width="52%" height={36} animated={animated} />
      <Skeleton width="76%" height={16} borderRadius={4} animated={animated} />
    </div>
    <div style={{ width: '100%', maxWidth: 760, margin: '0 auto' }}>
      <SkeletonUpload animated={animated} />
    </div>
    <div style={{ width: '100%', maxWidth: 1060, margin: '0 auto' }}>
      <SkeletonGrid count={3} animated={animated} />
    </div>
  </div>
);

export const SkeletonPage: React.FC<{ animated?: boolean; label?: string }> = ({
  animated = true,
  label = 'Loading page',
}) => (
  <div className="kp-skeleton-tool-page" role="status" aria-busy="true" aria-label={label}>
    <Skeleton width={110} height={14} animated={animated} />
    <div
      className="kp-skeleton-stack"
      style={{ alignItems: 'center', gap: 16, margin: '8px auto 0', width: '100%', maxWidth: 760 }}
    >
      <Skeleton width="min(240px, 65%)" height={72} borderRadius={10} animated={animated} />
      <SkeletonTitle width="72%" height={36} animated={animated} />
      <Skeleton width="62%" height={16} borderRadius={4} animated={animated} />
    </div>
    <SkeletonText lines={4} lineHeight={15} animated={animated} />
    <SkeletonGrid count={3} animated={animated} />
  </div>
);
