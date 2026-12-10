import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { CORPORATE_PAGES } from '../../config/corporatePages';
import { CORPORATE_ROUTE_IDS, CorporateRouteId, SITE_CONFIG } from '../../config/site';
import { AboutPage } from './AboutPage';
import './CorporatePage.css';

interface CorporatePageProps {
  pageId: CorporateRouteId;
  onNavigateHome: () => void;
  onNavigatePath: (path: string) => void;
}

export const CorporatePage: React.FC<CorporatePageProps> = ({
  pageId,
  onNavigateHome,
  onNavigatePath,
}) => {
  if (pageId === 'about') {
    return (
      <AboutPage
        onNavigateHome={onNavigateHome}
        onNavigatePath={onNavigatePath}
      />
    );
  }

  const page = CORPORATE_PAGES[pageId];

  return (
    <div className="corporate-page">
      <div className="container corporate-container">
        <nav aria-label="Breadcrumb" className="corporate-breadcrumb">
          <a
            href="/"
            className="corporate-back-link"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onNavigateHome();
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to All PDF Tools</span>
          </a>
        </nav>

        <article className="corporate-article">
          <header className="corporate-header">
            <h1 className="corporate-title">{page.h1}</h1>
            <p className="corporate-subtitle">{page.subtitle}</p>
          </header>

          {page.sections.map((section, idx) => (
            <section key={idx} className="corporate-section">
              <h2 className="corporate-section-heading">{section.heading}</h2>
              {section.paragraphs?.map((para, pIdx) => (
                <p key={pIdx} className="corporate-paragraph">
                  {para}
                </p>
              ))}
              {section.bullets && (
                <ul className="corporate-list">
                  {section.bullets.map((bullet, bIdx) => (
                    <li key={bIdx}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <section className="corporate-section corporate-links-box">
            <h2 className="corporate-section-heading">Official Links &amp; Company Pages</h2>
            <p className="corporate-paragraph">
              {SITE_CONFIG.productName} is operated by{' '}
              <a
                href={SITE_CONFIG.parentCompany.url}
                target="_blank"
                rel="noopener noreferrer"
                className="corporate-inline-link"
              >
                {SITE_CONFIG.parentCompany.name}
              </a>
              .
            </p>
            <div className="corporate-cross-links">
              {CORPORATE_ROUTE_IDS.map((id) => {
                const target = CORPORATE_PAGES[id];
                const isActive = id === pageId;
                return (
                  <a
                    key={id}
                    href={target.path}
                    className={`corporate-cross-link ${isActive ? 'active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      onNavigatePath(target.path);
                    }}
                  >
                    {target.navLabel}
                  </a>
                );
              })}
            </div>
          </section>
        </article>
      </div>
    </div>
  );
};
