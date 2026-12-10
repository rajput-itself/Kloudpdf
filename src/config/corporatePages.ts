import { CorporateRouteId, SITE_CONFIG } from './site';

export interface CorporateSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface CorporatePageConfig {
  id: CorporateRouteId;
  path: `/${CorporateRouteId}/`;
  navLabel: string;
  title: string;
  metaDescription: string;
  h1: string;
  subtitle: string;
  sections: CorporateSection[];
}

export const CORPORATE_PAGES: Record<CorporateRouteId, CorporatePageConfig> = {
  about: {
    id: 'about',
    path: '/about/',
    navLabel: 'About KloudPDF',
    title: 'About KloudPDF | Privacy-First PDF Tools',
    metaDescription:
      'Learn about KloudPDF, a privacy-first browser PDF platform by Aaprin Technologies and Solution LLP built for local document processing.',
    h1: 'Your documents. Your device. Your control.',
    subtitle:
      'Making PDF management simple, accessible and private through powerful browser-based document tools.',
    sections: [
      {
        heading: 'Who We Are',
        paragraphs: [
          'KloudPDF is a privacy-first document management platform designed to make everyday PDF tasks simpler. From merging and compressing documents to editing and converting files, KloudPDF brings essential document tools together in one accessible browser-based experience.',
          'Our approach puts users in control of their documents, prioritising simplicity, privacy and accessibility.',
        ],
      },
      {
        heading: 'Our Mission',
        paragraphs: [
          'Our mission is to make powerful document tools accessible to everyone without compromising privacy or user control.',
          'We believe that working with PDF documents should be straightforward, reliable and accessible without unnecessary complexity.',
        ],
      },
      {
        heading: 'Our Vision',
        paragraphs: [
          'To build a trusted, privacy-first document platform that empowers individuals, professionals, students and businesses to manage their documents confidently.',
        ],
      },
      {
        heading: 'Privacy by Design',
        paragraphs: [
          'KloudPDF is designed to process supported documents directly on your device rather than uploading document contents to external processing servers.',
          'When you visit KloudPDF, your browser loads the website application resources (interface code, styles, and optional on-demand language packs). Your actual PDF files, text edits, and passwords remain locally inside your browser and are never transmitted to processing servers.',
        ],
      },
      {
        heading: 'Technology and Innovation',
        paragraphs: [
          'KloudPDF pairs modern browser standards—including client-side PDF processing, background Web Workers, WebAssembly OCR where supported, local HTML5 Canvas rendering, responsive web layouts, and Progressive Web App caching—to run document workflows directly on your hardware.',
        ],
      },
      {
        heading: 'A product by AAPRIN',
        paragraphs: [
          `KloudPDF is a product developed by ${SITE_CONFIG.parentCompany.name}, with a focus on creating practical, accessible and user-centric digital solutions. Official company website: ${SITE_CONFIG.parentCompany.url}/`,
        ],
      },
    ],
  },
  privacy: {
    id: 'privacy',
    path: '/privacy/',
    navLabel: 'Privacy Policy',
    title: 'Privacy Policy — KloudPDF | Aaprin Technologies and Solution LLP',
    metaDescription:
      'Read the KloudPDF Privacy Policy by Aaprin Technologies and Solution LLP. All PDF files remain in your local browser memory and are never uploaded.',
    h1: 'Privacy Policy',
    subtitle: 'Client-side privacy guarantees by Aaprin Technologies and Solution LLP.',
    sections: [
      {
        heading: 'Operator Identification',
        paragraphs: [
          `${SITE_CONFIG.productName} (${SITE_CONFIG.siteUrl}) is operated by ${SITE_CONFIG.parentCompany.name} (${SITE_CONFIG.parentCompany.url}). Privacy is built directly into the application architecture.`,
        ],
      },
      {
        heading: 'How Your Documents Are Handled',
        bullets: [
          'No Server Uploads or Retention: Files opened in KloudPDF stay exclusively inside your local browser memory and are never transmitted to servers operated by Aaprin Technologies and Solution LLP or third parties.',
          'No Collection of File Names or Contents: Document text, form values, passwords entered for PDF encryption, and output downloads are not logged or transmitted externally.',
          'Local Preferences & Session Restoration: Non-sensitive UI choices (light/dark theme, active filters, non-password tool options) and temporary workspace files are saved locally on your device using browser localStorage, sessionStorage, and IndexedDB. Passwords are explicitly excluded from persistence.',
          'Immediate Session Cleanup: Selecting Reset / Cancel in any workspace clears stored workspace state, and object URLs are revoked automatically.',
        ],
      },
      {
        heading: 'Optional Static Third-Party Assets',
        paragraphs: [
          'When you explicitly run OCR recognition or open PDFs requiring non-embedded CMap fonts, KloudPDF may fetch public static assets (such as Tesseract language traineddata packs or PDF.js CMap tables) over HTTPS. No user document bytes are ever included in those requests.',
        ],
      },
    ],
  },
  terms: {
    id: 'terms',
    path: '/terms/',
    navLabel: 'Terms of Service',
    title: 'Terms of Service — KloudPDF | Aaprin Technologies and Solution LLP',
    metaDescription:
      'Review the KloudPDF Terms of Service provided by Aaprin Technologies and Solution LLP for browser-based PDF processing.',
    h1: 'Terms of Service',
    subtitle: 'Usage terms for KloudPDF, provided by Aaprin Technologies and Solution LLP.',
    sections: [
      {
        heading: 'Service Scope & Ownership',
        paragraphs: [
          `${SITE_CONFIG.productName} (${SITE_CONFIG.siteUrl}) is made available by ${SITE_CONFIG.parentCompany.name} (${SITE_CONFIG.parentCompany.url}) as a client-side document utility for personal and professional workflows.`,
          'Because all PDF manipulation takes place directly inside your browser, you retain complete ownership and legal responsibility over all input documents and exported output files.',
        ],
      },
      {
        heading: 'Acceptable Use & Technical Limitations',
        bullets: [
          'Verify sensitive redactions and final exports visually before distributing regulated or confidential documents.',
          'Very large multi-hundred-megabyte documents or complex Office conversions may be constrained by your device memory and browser performance.',
          'Some specialized formats (such as dynamic XFA forms or strict archival ISO PDF/A-1b ICC validation) carry documented client-side limitations disclosed in each tool workspace.',
        ],
      },
      {
        heading: 'Disclaimer of Warranties',
        paragraphs: [
          `The KloudPDF service is provided on an "as is" and "as available" basis without warranties of any kind by ${SITE_CONFIG.parentCompany.name}, express or implied, to the fullest extent permitted by applicable law.`,
        ],
      },
    ],
  },
  contact: {
    id: 'contact',
    path: '/contact/',
    navLabel: 'Contact & Feedback',
    title: 'Contact KloudPDF — Support & Company Information | Aaprin',
    metaDescription:
      'Contact information and official product links for KloudPDF, operated by Aaprin Technologies and Solution LLP.',
    h1: 'Contact & Feedback',
    subtitle: 'Product and corporate channels for KloudPDF by Aaprin Technologies and Solution LLP.',
    sections: [
      {
        heading: 'Corporate & Product Channels',
        paragraphs: [
          `${SITE_CONFIG.productName} (${SITE_CONFIG.siteUrl}) is developed and maintained by ${SITE_CONFIG.parentCompany.name} (${SITE_CONFIG.parentCompany.url}).`,
          'A dedicated public support email address is currently being provisioned and will be published on this page once mailbox verification is complete.',
        ],
        bullets: [
          `Product Website: ${SITE_CONFIG.siteUrl}`,
          `Parent Company: ${SITE_CONFIG.parentCompany.name} (${SITE_CONFIG.parentCompany.url})`,
        ],
      },
      {
        heading: 'Privacy Notice for Support Inquiries',
        paragraphs: [
          'Because KloudPDF processes files strictly inside your browser, neither KloudPDF nor Aaprin Technologies and Solution LLP can retrieve, inspect, or recover files you processed earlier on your device.',
        ],
      },
    ],
  },
};
