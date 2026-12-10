import React, { useState } from 'react';
import { Skeleton } from '../common/Skeleton/Skeleton';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  RotateCw,
  Copy,
  Trash2,
  FilePlus2,
  ArrowUp,
  ArrowDown,
  Crop,
} from 'lucide-react';
import './EditorSidebar.css';

interface EditorSidebarProps {
  pageCount: number;
  currentPage: number;
  onSelectPage: (pageNumber: number) => void;
  pageThumbnails: Record<number, string>; // pageNumber -> dataUrl
  pageEditsCount: Record<number, number>; // pageNumber -> count of objects
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onRotatePage?: (pageNumber: number) => void;
  onDuplicatePage?: (pageNumber: number) => void;
  onDeletePage?: (pageNumber: number) => void;
  onInsertBlankPage?: (afterPageNumber: number) => void;
  onMovePage?: (fromPage: number, toPage: number) => void;
  onOpenCropModal?: () => void;
}

export const EditorSidebar: React.FC<EditorSidebarProps> = ({
  pageCount,
  currentPage,
  onSelectPage,
  pageThumbnails,
  pageEditsCount,
  isCollapsed,
  onToggleCollapse,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onInsertBlankPage,
  onMovePage,
  onOpenCropModal,
}) => {
  const [draggedPage, setDraggedPage] = useState<number | null>(null);
  const [dragOverPage, setDragOverPage] = useState<number | null>(null);
  const pagesArray = Array.from({ length: pageCount }, (_, i) => i + 1);

  return (
    <>
      {/* Mobile Floating Trigger when collapsed on mobile */}
      {isCollapsed && (
        <button
          type="button"
          className="sidebar-mobile-trigger"
          onClick={onToggleCollapse}
          aria-label="Open page selector"
          title="Open page thumbnails"
        >
          <Layers size={15} />
          <span>{currentPage}/{pageCount}</span>
        </button>
      )}

      {/* Mobile Backdrop when drawer is open */}
      {!isCollapsed && (
        <div
          className="sidebar-mobile-backdrop"
          onClick={onToggleCollapse}
          aria-hidden="true"
        />
      )}

      <aside className={`editor-sidebar ${isCollapsed ? 'collapsed' : ''}`} aria-label="Page Thumbnails">
        {isCollapsed ? (
          <button
            type="button"
            className="sidebar-expand-btn"
            onClick={onToggleCollapse}
            title="Expand Pages Sidebar"
            aria-label="Expand Pages Sidebar"
          >
            <ChevronRight size={18} />
          </button>
        ) : (
          <>
            <div className="sidebar-header">
              <div className="sidebar-title">
                <Layers size={16} className="text-secondary" />
                <span>Pages ({pageCount})</span>
              </div>
              <div className="sidebar-header-actions">
                {onOpenCropModal && (
                  <button
                    type="button"
                    className="sidebar-collapse-btn"
                    onClick={onOpenCropModal}
                    title="Crop Page Margins"
                    aria-label="Crop Page Margins"
                  >
                    <Crop size={15} />
                  </button>
                )}
                {onInsertBlankPage && (
                  <button
                    type="button"
                    className="sidebar-collapse-btn"
                    onClick={() => onInsertBlankPage(currentPage)}
                    title="Insert Blank Page"
                    aria-label="Insert Blank Page"
                  >
                    <FilePlus2 size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="sidebar-collapse-btn"
                  onClick={onToggleCollapse}
                  title="Collapse Sidebar"
                  aria-label="Collapse Sidebar"
                >
                  <ChevronLeft size={16} />
                </button>
              </div>
            </div>

            <div className="sidebar-thumbnails-list">
              {pagesArray.map((pageNum) => {
                const isActive = pageNum === currentPage;
                const thumbnail = pageThumbnails[pageNum];
                const edits = pageEditsCount[pageNum] || 0;

                return (
                  <div
                    key={pageNum}
                    className={`sidebar-thumb-card ${isActive ? 'active' : ''} ${dragOverPage === pageNum ? 'drag-over' : ''}`}
                    draggable={Boolean(onMovePage) && pageCount > 1}
                    onDragStart={() => setDraggedPage(pageNum)}
                    onDragOver={(e) => {
                      if (!onMovePage || draggedPage === null || draggedPage === pageNum) return;
                      e.preventDefault();
                      setDragOverPage(pageNum);
                    }}
                    onDragLeave={() => {
                      if (dragOverPage === pageNum) setDragOverPage(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (onMovePage && draggedPage !== null && draggedPage !== pageNum) {
                        onMovePage(draggedPage, pageNum);
                      }
                      setDraggedPage(null);
                      setDragOverPage(null);
                    }}
                    onDragEnd={() => {
                      setDraggedPage(null);
                      setDragOverPage(null);
                    }}
                    onClick={() => {
                      onSelectPage(pageNum);
                      // On mobile screens, auto-close the drawer after selecting a page
                      if (window.innerWidth < 900) {
                        onToggleCollapse();
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        onSelectPage(pageNum);
                        if (window.innerWidth < 900) {
                          onToggleCollapse();
                        }
                      }
                    }}
                  >
                    <div className="thumb-preview-box">
                      {thumbnail ? (
                        <img
                          src={thumbnail}
                          alt={`Page ${pageNum}`}
                          className="thumb-image"
                          loading="lazy"
                        />
                      ) : (
                        <div className="thumb-placeholder" aria-busy="true">
                          <Skeleton width="100%" height="100%" borderRadius={4} />
                        </div>
                      )}
                      {edits > 0 && (
                        <span className="thumb-edits-badge" title={`${edits} edit(s) on this page`}>
                          {edits}
                        </span>
                      )}
                    </div>
                    <div className="thumb-footer-row">
                      <span className="thumb-label">Page {pageNum}</span>
                      {(onMovePage || onRotatePage || onDuplicatePage || onDeletePage) && (
                        <div className="thumb-ops-row">
                          {onMovePage && pageCount > 1 && (
                            <>
                              <button
                                type="button"
                                className="thumb-op-btn"
                                disabled={pageNum === 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMovePage(pageNum, pageNum - 1);
                                }}
                                title={`Move Page ${pageNum} Up`}
                                aria-label={`Move page ${pageNum} up`}
                              >
                                <ArrowUp size={11} />
                              </button>
                              <button
                                type="button"
                                className="thumb-op-btn"
                                disabled={pageNum === pageCount}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMovePage(pageNum, pageNum + 1);
                                }}
                                title={`Move Page ${pageNum} Down`}
                                aria-label={`Move page ${pageNum} down`}
                              >
                                <ArrowDown size={11} />
                              </button>
                            </>
                          )}
                          {onRotatePage && (
                            <button
                              type="button"
                              className="thumb-op-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRotatePage(pageNum);
                              }}
                              title={`Rotate Page ${pageNum} 90°`}
                              aria-label={`Rotate page ${pageNum}`}
                            >
                              <RotateCw size={12} />
                            </button>
                          )}
                          {onDuplicatePage && (
                            <button
                              type="button"
                              className="thumb-op-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDuplicatePage(pageNum);
                              }}
                              title={`Duplicate Page ${pageNum}`}
                              aria-label={`Duplicate page ${pageNum}`}
                            >
                              <Copy size={12} />
                            </button>
                          )}
                          {onDeletePage && (
                            <button
                              type="button"
                              className="thumb-op-btn danger"
                              disabled={pageCount <= 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeletePage(pageNum);
                              }}
                              title={pageCount <= 1 ? 'Cannot delete the only page' : `Delete Page ${pageNum}`}
                              aria-label={`Delete page ${pageNum}`}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </aside>
    </>
  );
};
