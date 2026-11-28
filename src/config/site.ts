export const SITE_CONFIG = {
  productName: 'KloudPDF',
  productTagline: 'PDF tools. Made simple.',
  siteUrl: 'https://kloudpdf.com',
  githubUrl: 'https://github.com/KloudPDF',
  parentCompany: {
    name: 'Aaprin Technologies and Solution LLP',
    shortName: 'Aaprin',
    url: 'https://aaprin.com',
    attribution: 'A product by Aaprin',
  },
} as const;

export type CorporateRouteId = 'about' | 'privacy' | 'terms' | 'contact';

export const CORPORATE_ROUTE_IDS: readonly CorporateRouteId[] = [
  'about',
  'privacy',
  'terms',
  'contact',
] as const;

export const LEGACY_TOOL_ALIASES: Record<string, string> = {
  edit: 'edit-pdf',
  ocr: 'ocr-pdf',
  redact: 'redact-pdf',
  compress: 'compress-pdf',
  batch: 'batch-pdf',
};

export function getCanonicalUrl(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '');
  if (!clean || clean === '/') {
    return `${SITE_CONFIG.siteUrl}/`;
  }
  const normalized = clean.startsWith('/') ? clean : `/${clean}`;
  return `${SITE_CONFIG.siteUrl}${normalized}/`;
}
