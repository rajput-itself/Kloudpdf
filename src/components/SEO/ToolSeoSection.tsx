import React from 'react';
import { TOOL_SEO } from '../../config/seo';
import { TOOLS } from '../../config/tools';
import { ToolId } from '../../types';
import './ToolSeoSection.css';

interface ToolSeoSectionProps {
  toolId: ToolId;
  onSelectTool: (toolId: ToolId) => void;
  variant?: 'default' | 'landing';
}

export const ToolSeoSection: React.FC<ToolSeoSectionProps> = ({
  toolId,
  onSelectTool,
  variant = 'default',
}) => {
  const seo = TOOL_SEO[toolId];
  if (!seo) return null;

  const relatedTools = seo.relatedToolIds
    .map((id) => TOOLS.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  return (
    <section className="tool-seo-section" aria-label={`${seo.h1} guide and details`}>
      <div className="container tool-seo-container">
        <article className="tool-seo-article">
          <div className="tool-seo-intro-block">
            <h2 className="tool-seo-heading">About {TOOLS.find((t) => t.id === toolId)?.name}</h2>
            <p className="tool-seo-paragraph">{seo.intro}</p>
          </div>

          <div className="tool-seo-grid">
            {variant !== 'landing' && (
              <div className="tool-seo-card">
                <h3 className="tool-seo-subheading">How It Works Locally</h3>
                <ol className="tool-seo-ordered-list">
                  {seo.howToSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            <div className="tool-seo-card" style={variant === 'landing' ? { gridColumn: '1 / -1' } : undefined}>
              <h3 className="tool-seo-subheading">
                {variant === 'landing' ? 'Verified Capabilities & Limitations' : 'Capabilities & Verified Limitations'}
              </h3>
              {variant !== 'landing' && (
                <ul className="tool-seo-list">
                  {seo.benefits.map((b, i) => (
                    <li key={`b-${i}`}>{b}</li>
                  ))}
                </ul>
              )}
              <ul className="tool-seo-list tool-seo-limitations">
                {seo.limitations.map((lim, i) => (
                  <li key={`l-${i}`}>
                    <span className="tool-seo-note-tag">Note:</span> {lim}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="tool-seo-faq-block">
            <h2 className="tool-seo-heading">Frequently Asked Questions</h2>
            <div className="tool-seo-faq-list">
              {seo.faqs.map((faq, i) => (
                <div key={i} className="tool-seo-faq-item">
                  <h3 className="tool-seo-faq-q">{faq.question}</h3>
                  <p className="tool-seo-faq-a">{faq.answer}</p>
                </div>
              ))}
            </div>
          </div>

          {relatedTools.length > 0 && (
            <nav className="tool-seo-related" aria-label="Related PDF Tools">
              <h2 className="tool-seo-heading">Related PDF Tools</h2>
              <div className="tool-seo-related-links">
                {relatedTools.map((rel) => (
                  <a
                    key={rel.id}
                    href={`/${rel.id}/`}
                    className="tool-seo-related-link"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                        return;
                      }
                      e.preventDefault();
                      onSelectTool(rel.id);
                    }}
                  >
                    <span className="tool-seo-related-name">{rel.name}</span>
                    <span className="tool-seo-related-tagline">{rel.tagline}</span>
                  </a>
                ))}
              </div>
            </nav>
          )}
        </article>
      </div>
    </section>
  );
};
