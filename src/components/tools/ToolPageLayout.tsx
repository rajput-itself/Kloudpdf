import React from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  HardDrive,
  UserCheck,
  CheckCircle2,
  Zap,
  Layers,
} from 'lucide-react';
import { ToolDefinition, ToolId } from '../../types';
import { TOOL_SEO } from '../../config/seo';
import { getToolIconComponent } from '../ToolCard/ToolCard';
import { ToolSeoSection } from '../SEO/ToolSeoSection';
import './ToolPageLayout.css';

interface ToolPageLayoutProps {
  tool: ToolDefinition;
  onBack: () => void;
  onSelectTool?: (toolId: ToolId) => void;
  errorBanner?: React.ReactNode;
  children: React.ReactNode;
  uploadFooter?: React.ReactNode;
}

const FEATURE_ICONS = [CheckCircle2, Layers, Zap];

function extractShortTitle(text: string, fallbackIndex: number): string {
  const cleaned = text.replace(/\.$/, '').trim();
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 2 && colonIdx <= 36) {
    return cleaned.slice(0, colonIdx).trim();
  }
  const words = cleaned.split(/\s+/);
  if (words.length <= 4) return cleaned;
  return words.slice(0, 4).join(' ') || `Capability ${fallbackIndex + 1}`;
}

export const ToolPageLayout: React.FC<ToolPageLayoutProps> = ({
  tool,
  onBack,
  onSelectTool,
  errorBanner,
  children,
  uploadFooter,
}) => {
  const Icon = getToolIconComponent(tool.id);
  const seo = TOOL_SEO[tool.id];
  const capabilities = (seo?.benefits || []).slice(0, 3);
  const steps = seo?.howToSteps || [];

  return (
    <div className="kp-tool-landing">
      <div className="kp-tool-landing-inner">
        {/* 1. Unified Back Navigation */}
        <div className="kp-tool-back-row">
          <button
            type="button"
            className="kp-tool-back-btn"
            onClick={onBack}
            aria-label="Back to PDF Tools"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to PDF Tools</span>
          </button>
        </div>

        {/* 2. Centred Tool Header */}
        <header className="kp-tool-hero">
          <div className="kp-tool-hero-icon" aria-hidden="true">
            <Icon size={28} strokeWidth={1.65} />
          </div>
          <h1 className="kp-tool-hero-title">{seo?.h1 || tool.name}</h1>
          <p className="kp-tool-hero-desc">{tool.description}</p>
        </header>

        {/* 3. Main File Selection Panel */}
        <section className="kp-tool-upload-slot" aria-label={`Upload files for ${tool.name}`}>
          {errorBanner}
          {children}
          {uploadFooter}

          {/* 4. Compact Verified Privacy Bar */}
          <div className="kp-tool-privacy-bar" aria-label="Privacy guarantees">
            <span className="kp-tool-privacy-item">
              <HardDrive size={14} className="kp-tool-privacy-icon" aria-hidden="true" />
              <span>100% local processing</span>
            </span>
            <span className="kp-tool-privacy-item">
              <ShieldCheck size={14} className="kp-tool-privacy-icon" aria-hidden="true" />
              <span>Zero file uploads</span>
            </span>
            <span className="kp-tool-privacy-item">
              <UserCheck size={14} className="kp-tool-privacy-icon" aria-hidden="true" />
              <span>No registration</span>
            </span>
          </div>
        </section>

        {/* 5. Verified Tool Capability Cards */}
        {capabilities.length > 0 && (
          <section className="kp-tool-section" aria-label="Tool capabilities">
            <h2 className="kp-tool-section-title">Key Capabilities</h2>
            <div className="kp-tool-feature-grid">
              {capabilities.map((cap, idx) => {
                const CapIcon = FEATURE_ICONS[idx % FEATURE_ICONS.length]!;
                return (
                  <div key={idx} className="kp-tool-feature-card">
                    <div className="kp-tool-feature-icon" aria-hidden="true">
                      <CapIcon size={17} strokeWidth={1.75} />
                    </div>
                    <h3 className="kp-tool-feature-heading">
                      {extractShortTitle(cap, idx)}
                    </h3>
                    <p className="kp-tool-feature-copy">{cap}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 6. How-to-Use Steps */}
        {steps.length > 0 && (
          <section className="kp-tool-section" aria-label="How to use this tool">
            <h2 className="kp-tool-section-title">How to Use {tool.name}</h2>
            <ol className="kp-tool-steps-grid">
              {steps.map((step, idx) => (
                <li key={idx} className="kp-tool-step-card">
                  <span className="kp-tool-step-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  <p className="kp-tool-step-text">{step}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>

      {/* 7. Detailed SEO Information, Limitations, FAQs & Related PDF Tools */}
      {onSelectTool && (
        <ToolSeoSection toolId={tool.id} onSelectTool={onSelectTool} variant="landing" />
      )}
    </div>
  );
};
