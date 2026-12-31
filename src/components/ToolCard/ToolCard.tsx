import React from 'react';
import {
  Files,
  Scissors,
  LayoutGrid,
  RotateCw,
  FileMinus,
  FileOutput,
  FileImage,
  Images,
  Image,
  Code,
  FileText,
  Table,
  Presentation,
  Stamp,
  Hash,
  ShieldCheck,
  FileX,
  BookOpen,
  ScanText,
  Contrast,
  Highlighter,
  Eraser,
  CheckSquare,
  Layers,
  Compass,
  FileEdit,
  Minimize2,
  FolderArchive,
  FileSpreadsheet,
  FileType,
  Shuffle,
  Bookmark,
  Columns2,
  HardDrive,
  Search,
  Unlock,
  BookmarkPlus,
  Grid2X2,
  Tag,
  Wrench,
  Maximize2,
  Trash2,
  AlignCenter,
  LucideIcon,
} from 'lucide-react';
import { ToolDefinition, ToolId } from '../../types';
import './ToolCard.css';

interface ToolCardProps {
  tool: ToolDefinition;
  onSelect: (toolId: ToolId) => void;
}

const ICON_MAP: Record<ToolId, LucideIcon> = {
  'edit-pdf': FileEdit,
  merge: Files,
  split: Scissors,
  organize: LayoutGrid,
  rotate: RotateCw,
  'remove-pages': FileMinus,
  'extract-pages': FileOutput,
  'remove-blank-pages': FileX,
  'booklet-maker': BookOpen,
  'jpg-to-pdf': FileImage,
  'webp-to-pdf': FileImage,
  'pdf-to-jpg': Images,
  'pdf-to-png': Image,
  'pdf-to-webp': FileImage,
  'pdf-to-word': FileText,
  'pdf-to-excel': FileSpreadsheet,
  'pdf-to-pptx': Presentation,
  'html-to-pdf': Code,
  'word-to-pdf': FileText,
  'excel-to-pdf': Table,
  'powerpoint-to-pdf': Presentation,
  'text-to-pdf': FileType,
  'markdown-to-pdf': Code,
  'pdf-to-text': FileText,
  'ocr-pdf': ScanText,
  'grayscale-pdf': Contrast,
  watermark: Stamp,
  'page-numbers': Hash,
  'annotate-pdf': Highlighter,
  'redact-pdf': Eraser,
  'fill-forms': CheckSquare,
  'flatten-pdf': Layers,
  'deskew-pdf': Compass,
  'compress-pdf': Minimize2,
  'batch-pdf': FolderArchive,
  protect: ShieldCheck,
  'alternate-mix': Shuffle,
  'split-by-bookmarks': Bookmark,
  'split-in-half': Columns2,
  'split-by-size': HardDrive,
  'split-by-text': Search,
  'unlock-pdf': Unlock,
  'bates-numbering': Hash,
  'create-bookmarks': BookmarkPlus,
  'extract-images': Images,
  'header-footer': AlignCenter,
  'nup-pdf': Grid2X2,
  'rename-pdf': Tag,
  'repair-pdf': Wrench,
  'resize-pdf': Maximize2,
  'remove-annotations': Trash2,
};

export function getToolIconComponent(toolId: ToolId): LucideIcon {
  return ICON_MAP[toolId] || Files;
}

export const ToolCard: React.FC<ToolCardProps> = ({ tool, onSelect }) => {
  const Icon = ICON_MAP[tool.id] || Files;

  return (
    <a
      href={`/${tool.id}/`}
      className="tool-card"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
          return;
        }
        e.preventDefault();
        onSelect(tool.id);
      }}
    >
      <div className="tool-card-top">
        <div className="tool-card-icon-badge" aria-hidden="true">
          <Icon className="tool-card-icon" size={18} strokeWidth={1.6} />
        </div>
        <h3 className="tool-card-title">{tool.name}</h3>
      </div>
      <p className="tool-card-desc">{tool.description}</p>
    </a>
  );
};
