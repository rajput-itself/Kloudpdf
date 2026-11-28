import React from 'react';
import './Footer.css';

interface FooterProps {
  onNavigateHome: () => void;
  onNavigatePath?: (path: string) => void;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
  onOpenAbout?: () => void;
  onOpenContact?: () => void;
  onOpenFaq?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onNavigateHome,
  onNavigatePath,
  onOpenPrivacy,
  onOpenTerms,
  onOpenAbout,
  onOpenContact,
  onOpenFaq,
}) => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="footer">
      <div className="container footer-container">
        <div className="footer-top">
          <div className="footer-brand-col">
            <a
              href="/"
              className="footer-brand"
              onClick={(e) => {
                e.preventDefault();
                onNavigateHome();
              }}
            >
              <img
                src={`${import.meta.env.BASE_URL}kloudpdf-logo.png`}
                alt="KloudPDF — Complete PDF Solutions"
                className="footer-brand-logo brand-logo-light"
                width={180}
                height={60}
              />
              <img
                src={`${import.meta.env.BASE_URL}kloudpdf-logo-dark.png`}
                alt="KloudPDF — Complete PDF Solutions"
                className="footer-brand-logo brand-logo-dark"
                width={180}
                height={60}
              />
            </a>
            <p className="footer-brand-tagline">PDF tools. Made simple.</p>
            <p className="footer-brand-privacy-note">
              Client-side PDF processing. Your documents never leave your browser.
            </p>
            <p className="footer-parent-attribution">
              A product by{' '}
              <a
                href="https://aaprin.com"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-parent-link"
              >
                Aaprin
              </a>
            </p>
          </div>

          <div className="footer-links-group">
            <div className="footer-nav-col">
              <h2 className="footer-heading">Platform</h2>
              <ul className="footer-list">
                <li>
                  <a
                    href="/#tools-section"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateHome();
                      setTimeout(() => {
                        document.getElementById('tools-section')?.scrollIntoView({ behavior: 'smooth' });
                      }, 50);
                    }}
                  >
                    PDF Tools
                  </a>
                </li>
                <li>
                  <a
                    href="/about/"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      if (onNavigatePath) onNavigatePath('/about/');
                      else onOpenAbout?.();
                    }}
                  >
                    About KloudPDF
                  </a>
                </li>
                <li>
                  <a
                    href="/contact/"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      if (onNavigatePath) onNavigatePath('/contact/');
                      else onOpenContact?.();
                    }}
                  >
                    Contact &amp; Feedback
                  </a>
                </li>
                {onOpenFaq && (
                  <li>
                    <button
                      type="button"
                      className="footer-link-btn"
                      onClick={onOpenFaq}
                    >
                      FAQ &amp; Capabilities
                    </button>
                  </li>
                )}
              </ul>
            </div>

            <div className="footer-nav-col">
              <h2 className="footer-heading">Legal &amp; Privacy</h2>
              <ul className="footer-list">
                <li>
                  <a
                    href="/privacy/"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      if (onNavigatePath) onNavigatePath('/privacy/');
                      else onOpenPrivacy?.();
                    }}
                  >
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a
                    href="/terms/"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      if (onNavigatePath) onNavigatePath('/terms/');
                      else onOpenTerms?.();
                    }}
                  >
                    Terms of Service
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <p className="footer-copyright">
            &copy; {currentYear} Aaprin Technologies and Solution LLP. All rights reserved. KloudPDF &mdash; Built with privacy in mind.
          </p>
          <p className="footer-tech-note">
            100% Client-Side Processing
          </p>
        </div>
      </div>
    </footer>
  );
};
