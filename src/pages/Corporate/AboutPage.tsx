import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Cpu,
  ExternalLink,
  FileCheck2,
  HardDrive,
  Layers,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Wifi,
} from 'lucide-react';
import { SITE_CONFIG } from '../../config/site';
import './AboutPage.css';

interface AboutPageProps {
  onNavigateHome: () => void;
  onNavigatePath: (path: string) => void;
}

const DIFFERENTIATORS = [
  {
    icon: HardDrive,
    title: 'Local Document Processing',
    description:
      'Supported PDF operations execute directly inside your browser using local device memory and compute.',
  },
  {
    icon: ShieldCheck,
    title: 'Zero File Uploads',
    description:
      'Your documents remain on your physical device rather than being transmitted to remote processing servers.',
  },
  {
    icon: UserCheck,
    title: 'No Mandatory Registration',
    description:
      'Open any PDF tool and get straight to work without sign-up walls, logins, or mandatory accounts.',
  },
  {
    icon: Layers,
    title: 'Simple and Intuitive Interface',
    description:
      'Calm, focused workspaces remove visual clutter so your document stays at the centre of attention.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Accessible PDF Tools',
    description:
      'Merge, split, edit, compress, redact, OCR, and convert documents through keyboard-friendly interfaces.',
  },
  {
    icon: MonitorSmartphone,
    title: 'Cross-Device Browser Compatibility',
    description:
      'Responsive layouts and light or dark themes adapt cleanly across desktop, tablet, and mobile browsers.',
  },
] as const;

const TECHNOLOGIES = [
  {
    icon: Cpu,
    title: 'Browser-Based Processing',
    description:
      'Client-side PDF and document engines handle page edits, transformations, and exports right inside your web tab.',
  },
  {
    icon: Layers,
    title: 'Web Workers',
    description:
      'Background worker threads process heavy PDF parsing and text extraction smoothly without locking the interface.',
  },
  {
    icon: Sparkles,
    title: 'WebAssembly Engines',
    description:
      'Where supported—such as in-browser OCR for scanned pages—compiled WebAssembly runs locally on your device.',
  },
  {
    icon: FileCheck2,
    title: 'Local Document Rendering',
    description:
      'Pages render directly on HTML5 Canvas elements inside your browser so previews never require server round-trips.',
  },
  {
    icon: MonitorSmartphone,
    title: 'Responsive Web Technology',
    description:
      'Modern standards-based CSS and semantic HTML adjust cleanly across screen sizes, inputs, and user preferences.',
  },
  {
    icon: Wifi,
    title: 'Progressive Web App Support',
    description:
      'Where browsers support it, a Web App Manifest and Service Worker cache static app assets for quick repeat access.',
  },
] as const;

const COMMITMENTS = [
  'Respect user privacy.',
  'Keep document tools simple.',
  'Improve reliability continuously.',
  'Maintain accessible interfaces.',
  'Communicate product limitations transparently.',
  'Put user control first.',
] as const;

export const AboutPage: React.FC<AboutPageProps> = ({
  onNavigateHome,
  onNavigatePath,
}) => {
  const handleInternalLink = (
    e: React.MouseEvent<HTMLAnchorElement>,
    handler: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    handler();
  };

  return (
    <div className="about-page">
      <div className="container about-container">
        {/* Back Navigation */}
        <nav aria-label="Breadcrumb" className="about-breadcrumb">
          <a
            href="/"
            className="about-back-link"
            onClick={(e) => handleInternalLink(e, onNavigateHome)}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to All PDF Tools</span>
          </a>
        </nav>

        {/* 1. Hero Section */}
        <header className="about-hero">
          <div className="about-hero-logo-wrap">
            <img
              src={`${import.meta.env.BASE_URL}kloudpdf-logo.png`}
              alt="KloudPDF — Complete PDF Solutions"
              className="about-hero-logo brand-logo-light"
              width={260}
              height={87}
              decoding="async"
            />
            <img
              src={`${import.meta.env.BASE_URL}kloudpdf-logo-dark.png`}
              alt="KloudPDF — Complete PDF Solutions"
              className="about-hero-logo brand-logo-dark"
              width={260}
              height={87}
              decoding="async"
            />
          </div>
          <h1 className="about-hero-title">Your documents. Your device. Your control.</h1>
          <p className="about-hero-desc">
            Making PDF management simple, accessible and private through powerful browser-based
            document tools.
          </p>
        </header>

        {/* 2. Who We Are */}
        <section className="about-section about-prose-section" aria-labelledby="about-who-heading">
          <div className="about-prose-card">
            <h2 id="about-who-heading" className="about-section-heading">
              Who We Are
            </h2>
            <p className="about-lead-copy">
              KloudPDF is a privacy-first document management platform designed to make everyday PDF
              tasks simpler. From merging and compressing documents to editing and converting files,
              KloudPDF brings essential document tools together in one accessible browser-based
              experience.
            </p>
            <p className="about-body-copy">
              Our approach puts users in control of their documents, prioritising simplicity,
              privacy and accessibility.
            </p>
          </div>
        </section>

        {/* 3. Mission & Vision */}
        <section className="about-section" aria-label="Mission and Vision">
          <div className="about-two-col">
            <div className="about-surface-card">
              <span className="about-card-kicker">Purpose</span>
              <h2 className="about-card-title">Our Mission</h2>
              <p className="about-body-copy">
                Our mission is to make powerful document tools accessible to everyone without
                compromising privacy or user control.
              </p>
              <p className="about-body-copy">
                We believe that working with PDF documents should be straightforward, reliable and
                accessible without unnecessary complexity.
              </p>
            </div>

            <div className="about-surface-card">
              <span className="about-card-kicker">Direction</span>
              <h2 className="about-card-title">Our Vision</h2>
              <p className="about-body-copy">
                To build a trusted, privacy-first document platform that empowers individuals,
                professionals, students and businesses to manage their documents confidently.
              </p>
            </div>
          </div>
        </section>

        {/* 4. What Makes KloudPDF Different */}
        <section className="about-section" aria-labelledby="about-different-heading">
          <div className="about-section-header">
            <h2 id="about-different-heading" className="about-section-heading">
              What Makes KloudPDF Different
            </h2>
            <p className="about-section-sub">
              Every core capability is designed around local execution and straightforward usability.
            </p>
          </div>

          <div className="about-feature-grid">
            {DIFFERENTIATORS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="about-feature-card">
                  <div className="about-icon-badge" aria-hidden="true">
                    <Icon size={18} strokeWidth={1.75} />
                  </div>
                  <h3 className="about-feature-title">{item.title}</h3>
                  <p className="about-feature-copy">{item.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. Privacy by Design */}
        <section className="about-section" aria-labelledby="about-privacy-heading">
          <div className="about-privacy-card">
            <div className="about-privacy-main">
              <div className="about-privacy-badge-row">
                <span className="about-privacy-pill">
                  <Lock size={13} aria-hidden="true" />
                  <span>Privacy by Design</span>
                </span>
              </div>
              <h2 id="about-privacy-heading" className="about-section-heading">
                Designed to process documents locally on your device
              </h2>
              <p className="about-body-copy">
                KloudPDF is built so supported document tasks execute directly inside your browser
                instead of uploading file contents to external processing servers.
              </p>
              <div className="about-distinction-grid">
                <div className="about-distinction-item">
                  <h3 className="about-distinction-heading">Loading website resources</h3>
                  <p className="about-feature-copy">
                    When you open KloudPDF, your browser downloads standard interface files, scripts,
                    and optional static language or font tables (such as OCR trained data or CMap
                    files when requested) over HTTPS.
                  </p>
                </div>
                <div className="about-distinction-item">
                  <h3 className="about-distinction-heading">Processing user documents</h3>
                  <p className="about-feature-copy">
                    Your actual PDF files, text edits, form inputs, and encryption passwords remain
                    inside your local browser memory and device storage—never sent to processing
                    servers.
                  </p>
                </div>
              </div>
              <div className="about-privacy-actions">
                <a
                  href="/privacy/"
                  className="about-text-link"
                  onClick={(e) => handleInternalLink(e, () => onNavigatePath('/privacy/'))}
                >
                  <span>Read our Privacy Policy</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
                <a
                  href="/terms/"
                  className="about-text-link about-text-link-muted"
                  onClick={(e) => handleInternalLink(e, () => onNavigatePath('/terms/'))}
                >
                  <span>Terms of Service</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Technology and Innovation */}
        <section className="about-section" aria-labelledby="about-tech-heading">
          <div className="about-section-header">
            <h2 id="about-tech-heading" className="about-section-heading">
              Technology and Innovation
            </h2>
            <p className="about-section-sub">
              Modern web standards allow capable document workflows to run cleanly in your browser
              without requiring remote file servers.
            </p>
          </div>

          <div className="about-feature-grid">
            {TECHNOLOGIES.map((tech) => {
              const Icon = tech.icon;
              return (
                <div key={tech.title} className="about-feature-card">
                  <div className="about-icon-badge" aria-hidden="true">
                    <Icon size={18} strokeWidth={1.75} />
                  </div>
                  <h3 className="about-feature-title">{tech.title}</h3>
                  <p className="about-feature-copy">{tech.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 7. Parent Company */}
        <section className="about-section" aria-labelledby="about-company-heading">
          <div className="about-company-card">
            <div className="about-company-content">
              <div className="about-company-brand-row">
                <img
                  src={`${import.meta.env.BASE_URL}kloudpdf-logo.png`}
                  alt="KloudPDF"
                  className="about-company-logo brand-logo-light"
                  width={132}
                  height={44}
                />
                <img
                  src={`${import.meta.env.BASE_URL}kloudpdf-logo-dark.png`}
                  alt="KloudPDF"
                  className="about-company-logo brand-logo-dark"
                  width={132}
                  height={44}
                />
                <span className="about-company-by-pill">by {SITE_CONFIG.parentCompany.shortName}</span>
              </div>
              <h2 id="about-company-heading" className="about-section-heading">
                A product by AAPRIN
              </h2>
              <p className="about-body-copy">
                KloudPDF is a product developed by {SITE_CONFIG.parentCompany.name}, with a focus on
                creating practical, accessible and user-centric digital solutions.
              </p>
              <a
                href={`${SITE_CONFIG.parentCompany.url}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="about-external-link"
              >
                <span>Visit official website: aaprin.com</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        {/* 8. Our Commitment */}
        <section className="about-section" aria-labelledby="about-commitment-heading">
          <div className="about-section-header">
            <h2 id="about-commitment-heading" className="about-section-heading">
              Our Commitment
            </h2>
            <p className="about-section-sub">
              Clear principles that guide how KloudPDF is engineered and maintained.
            </p>
          </div>

          <ul className="about-commitment-grid">
            {COMMITMENTS.map((commitment) => (
              <li key={commitment} className="about-commitment-item">
                <span className="about-commitment-check" aria-hidden="true">
                  <Check size={15} strokeWidth={2.25} />
                </span>
                <span className="about-commitment-text">{commitment}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* 9. Call to Action */}
        <section className="about-cta-section" aria-labelledby="about-cta-heading">
          <div className="about-cta-card">
            <h2 id="about-cta-heading" className="about-cta-title">
              Your next document starts here.
            </h2>
            <p className="about-cta-desc">
              Explore KloudPDF and discover a simpler way to work with your documents.
            </p>
            <div className="about-cta-actions">
              <a
                href="/"
                className="btn btn-primary btn-md about-cta-primary"
                onClick={(e) => handleInternalLink(e, onNavigateHome)}
              >
                <span>Explore PDF Tools</span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
              <a
                href="/contact/"
                className="btn btn-outline btn-md about-cta-secondary"
                onClick={(e) => handleInternalLink(e, () => onNavigatePath('/contact/'))}
              >
                <span>Contact Us</span>
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
