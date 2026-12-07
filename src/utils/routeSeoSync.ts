import { CORPORATE_PAGES } from '../config/corporatePages';
import { SITE_CONFIG } from '../config/site';
import { TOOL_SEO } from '../config/seo';
import { ResolvedRoute } from './routing';
import {
  buildCorporateJsonLd,
  buildHomeJsonLd,
  buildToolJsonLd,
} from './structuredData';

export function getRouteMetadata(route: ResolvedRoute) {
  if (route.kind === 'home') {
    return {
      title: 'KloudPDF — PDF tools. Made simple.',
      description:
        'KloudPDF — Privacy-first, 100% browser-based PDF tools: edit, compress, merge, split, OCR, redact, convert, and batch process documents locally on your device.',
      canonicalUrl: `${SITE_CONFIG.siteUrl}/`,
      robots: 'index, follow',
    };
  }
  if (route.kind === 'tool') {
    const seo = TOOL_SEO[route.toolId];
    return {
      title: seo.title,
      description: seo.metaDescription,
      canonicalUrl: `${SITE_CONFIG.siteUrl}${seo.path}`,
      robots: 'index, follow',
    };
  }
  if (route.kind === 'corporate') {
    const page = CORPORATE_PAGES[route.corporateId];
    return {
      title: page.title,
      description: page.metaDescription,
      canonicalUrl: `${SITE_CONFIG.siteUrl}${page.path}`,
      robots: 'index, follow',
    };
  }
  return {
    title: 'Page Not Found — KloudPDF',
    description:
      'The requested KloudPDF page could not be found. Browse all browser-based PDF tools on KloudPDF.',
    canonicalUrl: null,
    robots: 'noindex, nofollow',
  };
}

export function syncDocumentHeadForRoute(route: ResolvedRoute): void {
  const meta = getRouteMetadata(route);
  document.title = meta.title;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', meta.description);

  let metaRobots = document.querySelector('meta[name="robots"]');
  if (!metaRobots) {
    metaRobots = document.createElement('meta');
    metaRobots.setAttribute('name', 'robots');
    document.head.appendChild(metaRobots);
  }
  metaRobots.setAttribute('content', meta.robots);

  let canonical = document.querySelector('link[rel="canonical"]');
  if (meta.canonicalUrl) {
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', meta.canonicalUrl);
  } else if (canonical) {
    canonical.remove();
  }

  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', meta.title);
  const ogDesc = document.querySelector('meta[property="og:description"]');
  if (ogDesc) ogDesc.setAttribute('content', meta.description);
  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl && meta.canonicalUrl) ogUrl.setAttribute('content', meta.canonicalUrl);
  const twTitle = document.querySelector('meta[name="twitter:title"]');
  if (twTitle) twTitle.setAttribute('content', meta.title);
  const twDesc = document.querySelector('meta[name="twitter:description"]');
  if (twDesc) twDesc.setAttribute('content', meta.description);

  const ldScript = document.getElementById('kloudpdf-jsonld');
  if (ldScript) {
    if (route.kind === 'not-found') {
      ldScript.textContent = '';
    } else if (route.kind === 'tool') {
      ldScript.textContent = JSON.stringify(buildToolJsonLd(route.toolId));
    } else if (route.kind === 'corporate') {
      ldScript.textContent = JSON.stringify(buildCorporateJsonLd(route.corporateId));
    } else {
      ldScript.textContent = JSON.stringify(buildHomeJsonLd());
    }
  }
}
