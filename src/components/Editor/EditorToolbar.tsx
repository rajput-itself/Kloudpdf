import React, { useRef, useState } from 'react';
import {
  MousePointer,
  Type,
  Image as ImageIcon,
  Square,
  Circle,
  Minus,
  ArrowUpRight,
  Underline,
  Strikethrough,
  Highlighter,
  Eraser,
  PenTool,
  StickyNote,
  Link2,
  Check,
  X as CrossIcon,
  Dot,
  FormInput,
  CheckSquare,
  CircleDot,
  ListFilter,
  Stamp,
  FileSignature,
  ChevronDown,
  Edit3,
  Search,
  Columns,
  ShieldAlert,
} from 'lucide-react';
import { EditorToolMode } from '../../types/editor';
import './EditorToolbar.css';

interface EditorToolbarProps {
  activeMode: EditorToolMode;
  onSelectMode: (mode: EditorToolMode) => void;
  onInsertImage: (file: File) => void;
  onOpenSignatureModal: () => void;
  onOpenFindReplace?: () => void;
  onOpenBeforeAfter?: () => void;
  hasContentModifications?: boolean;
}

const SHAPE_OPTIONS: { mode: EditorToolMode; label: string; icon: React.ReactNode }[] = [
  { mode: 'rectangle', label: 'Rectangle', icon: <Square size={16} /> },
  { mode: 'circle', label: 'Circle', icon: <Circle size={16} /> },
  { mode: 'line', label: 'Line', icon: <Minus size={16} /> },
  { mode: 'arrow', label: 'Arrow', icon: <ArrowUpRight size={16} /> },
  { mode: 'underline', label: 'Underline', icon: <Underline size={16} /> },
  { mode: 'strikethrough', label: 'Strikethrough', icon: <Strikethrough size={16} /> },
];

const INSERT_OPTIONS: {
  mode: EditorToolMode;
  label: string;
  group: string;
  icon: React.ReactNode;
}[] = [
  { mode: 'symbol-check', label: 'Checkmark (✓)', group: 'Symbols & Stamps', icon: <Check size={16} /> },
  { mode: 'symbol-cross', label: 'Cross (✗)', group: 'Symbols & Stamps', icon: <CrossIcon size={16} /> },
  { mode: 'symbol-dot', label: 'Dot / Bullet (•)', group: 'Symbols & Stamps', icon: <Dot size={16} /> },
  { mode: 'stamp', label: 'Business Stamp', group: 'Symbols & Stamps', icon: <Stamp size={16} /> },
  { mode: 'form-text', label: 'Text Field', group: 'Form Fields', icon: <FormInput size={16} /> },
  { mode: 'form-checkbox', label: 'Checkbox Field', group: 'Form Fields', icon: <CheckSquare size={16} /> },
  { mode: 'form-radio', label: 'Radio Button', group: 'Form Fields', icon: <CircleDot size={16} /> },
  { mode: 'form-dropdown', label: 'Dropdown Field', group: 'Form Fields', icon: <ListFilter size={16} /> },
];

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  activeMode,
  onSelectMode,
  onInsertImage,
  onOpenSignatureModal,
  onOpenFindReplace,
  onOpenBeforeAfter,
  hasContentModifications = false,
}) => {
  const [openMenu, setOpenMenu] = useState<'shape' | 'insert' | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!openMenu) return;
    const handleClose = (e: MouseEvent | TouchEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClose);
    document.addEventListener('touchstart', handleClose);
    return () => {
      document.removeEventListener('mousedown', handleClose);
      document.removeEventListener('touchstart', handleClose);
    };
  }, [openMenu]);

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onInsertImage(file);
      e.target.value = '';
    }
  };

  const isShapeActive = SHAPE_OPTIONS.some((o) => o.mode === activeMode);
  const isInsertActive = INSERT_OPTIONS.some((o) => o.mode === activeMode);

  const renderShapeMenu = (extraClass: string) => (
    <div className={`toolbar-dropdown-menu ${extraClass}`} role="menu">
      {SHAPE_OPTIONS.map((item) => (
        <button
          key={item.mode}
          type="button"
          className={`dropdown-item ${activeMode === item.mode ? 'active' : ''}`}
          onClick={() => {
            onSelectMode(item.mode);
            setOpenMenu(null);
          }}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );

  const renderInsertMenu = (extraClass: string) => (
    <div className={`toolbar-dropdown-menu ${extraClass}`} role="menu">
      {INSERT_OPTIONS.map((item, idx) => {
        const showGroupHeader = idx === 0 || INSERT_OPTIONS[idx - 1]?.group !== item.group;
        return (
          <React.Fragment key={item.mode}>
            {showGroupHeader && (
              <div className="dropdown-group-label">{item.group}</div>
            )}
            <button
              type="button"
              className={`dropdown-item ${activeMode === item.mode ? 'active' : ''}`}
              onClick={() => {
                onSelectMode(item.mode);
                setOpenMenu(null);
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );

  return (
    <div ref={toolbarRef} className="editor-floating-toolbar" role="toolbar" aria-label="PDF Editing Tools">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png"
        style={{ display: 'none' }}
        onChange={handleImageFileChange}
      />

      <div className="toolbar-scroll-track">
        {/* 1. Select */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'select' ? 'active' : ''}`}
          onClick={() => onSelectMode('select')}
          title="Select & Move Objects (V)"
          aria-label="Select tool"
        >
          <MousePointer size={18} />
          <span className="toolbar-btn-text">Select</span>
        </button>

        {/* 1b. Edit Content */}
        <button
          type="button"
          className={`toolbar-btn toolbar-btn-content ${activeMode === 'edit-content' ? 'active' : ''}`}
          onClick={() => onSelectMode('edit-content')}
          title="Edit Existing PDF Text & Images"
          aria-label="Edit Content tool"
        >
          <Edit3 size={18} />
          <span className="toolbar-btn-text">Edit Content</span>
        </button>

        <div className="toolbar-separator" />

        {/* 2. Text */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'text' ? 'active' : ''}`}
          onClick={() => onSelectMode('text')}
          title="Add Text (T)"
          aria-label="Text tool"
        >
          <Type size={18} />
          <span className="toolbar-btn-text">Text</span>
        </button>

        {/* 3. Link */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'link' ? 'active' : ''}`}
          onClick={() => onSelectMode('link')}
          title="Add Hyperlink (URL or Page)"
          aria-label="Link tool"
        >
          <Link2 size={18} />
          <span className="toolbar-btn-text">Link</span>
        </button>

        {/* 4. Image */}
        <button
          type="button"
          className="toolbar-btn"
          onClick={() => imageInputRef.current?.click()}
          title="Insert Image (JPG/PNG)"
          aria-label="Insert image"
        >
          <ImageIcon size={18} />
          <span className="toolbar-btn-text">Image</span>
        </button>

        {/* 5. Shapes & Markup (Rectangle, Circle, Line, Arrow, Underline, Strikethrough) */}
        <div className="toolbar-dropdown-container">
          <button
            type="button"
            className={`toolbar-btn ${isShapeActive ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'shape' ? null : 'shape')}
            title="Shapes & Text Markup"
            aria-label="Shapes"
            aria-expanded={openMenu === 'shape'}
          >
            {activeMode === 'circle' ? (
              <Circle size={18} />
            ) : activeMode === 'line' ? (
              <Minus size={18} />
            ) : activeMode === 'arrow' ? (
              <ArrowUpRight size={18} />
            ) : activeMode === 'underline' ? (
              <Underline size={18} />
            ) : activeMode === 'strikethrough' ? (
              <Strikethrough size={18} />
            ) : (
              <Square size={18} />
            )}
            <span className="toolbar-btn-text">Shape</span>
            <ChevronDown size={12} className="chevron" />
          </button>

          {openMenu === 'shape' && renderShapeMenu('toolbar-dropdown-inline')}
        </div>

        {/* 6. Symbols & Fillable Form Fields */}
        <div className="toolbar-dropdown-container">
          <button
            type="button"
            className={`toolbar-btn ${isInsertActive ? 'active' : ''}`}
            onClick={() => setOpenMenu(openMenu === 'insert' ? null : 'insert')}
            title="Quick Symbols & Interactive Form Fields"
            aria-label="Symbols and Form Fields"
            aria-expanded={openMenu === 'insert'}
          >
            <CheckSquare size={18} />
            <span className="toolbar-btn-text">Fields</span>
            <ChevronDown size={12} className="chevron" />
          </button>

          {openMenu === 'insert' && renderInsertMenu('toolbar-dropdown-inline')}
        </div>

        {/* 7. Highlight */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'highlight' ? 'active' : ''}`}
          onClick={() => onSelectMode('highlight')}
          title="Highlight Box (H)"
          aria-label="Highlight tool"
        >
          <Highlighter size={18} />
          <span className="toolbar-btn-text">Highlight</span>
        </button>

        {/* 8. Whiteout */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'whiteout' ? 'active' : ''}`}
          onClick={() => onSelectMode('whiteout')}
          title="Whiteout Mask (Cover unwanted text cleanly)"
          aria-label="Whiteout tool"
        >
          <Eraser size={18} />
          <span className="toolbar-btn-text">Whiteout</span>
        </button>

        {/* 9. Freehand Draw */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'drawing' ? 'active' : ''}`}
          onClick={() => onSelectMode('drawing')}
          title="Freehand Draw (D)"
          aria-label="Draw tool"
        >
          <PenTool size={18} />
          <span className="toolbar-btn-text">Draw</span>
        </button>

        {/* 10. Note */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'note' ? 'active' : ''}`}
          onClick={() => onSelectMode('note')}
          title="Add Sticky Note (N)"
          aria-label="Note tool"
        >
          <StickyNote size={18} />
          <span className="toolbar-btn-text">Note</span>
        </button>

        {/* 11. Signature */}
        <button
          type="button"
          className={`toolbar-btn ${activeMode === 'signature' ? 'active' : ''}`}
          onClick={onOpenSignatureModal}
          title="Insert Signature (S)"
          aria-label="Signature tool"
        >
          <FileSignature size={18} />
          <span className="toolbar-btn-text">Sign</span>
        </button>

        {/* 12. Redact */}
        <button
          type="button"
          className={`toolbar-btn toolbar-btn-redact ${activeMode === 'redact' ? 'active' : ''}`}
          onClick={() => onSelectMode('redact')}
          title="Permanent Secure Redaction"
          aria-label="Redact tool"
        >
          <ShieldAlert size={18} />
          <span className="toolbar-btn-text">Redact</span>
        </button>

        {(onOpenFindReplace || onOpenBeforeAfter) && <div className="toolbar-separator" />}

        {/* 13. Find & Replace */}
        {onOpenFindReplace && (
          <button
            type="button"
            className="toolbar-btn"
            onClick={onOpenFindReplace}
            title="Find & Replace in Document"
            aria-label="Find & Replace"
          >
            <Search size={18} />
            <span className="toolbar-btn-text">Find</span>
          </button>
        )}

        {/* 14. Before / After Preview */}
        {onOpenBeforeAfter && (
          <button
            type="button"
            className={`toolbar-btn ${hasContentModifications ? 'has-badge' : ''}`}
            onClick={onOpenBeforeAfter}
            title="Before & After Diff Preview"
            aria-label="Before/After Diff Preview"
          >
            <Columns size={18} />
            <span className="toolbar-btn-text">Compare</span>
          </button>
        )}
      </div>

      {/* Unclipped Mobile Dropdown Menus */}
      {openMenu === 'shape' && renderShapeMenu('toolbar-dropdown-mobile')}
      {openMenu === 'insert' && renderInsertMenu('toolbar-dropdown-mobile')}
    </div>
  );
};
