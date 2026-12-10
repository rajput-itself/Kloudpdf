import { CORPORATE_PAGES } from '../config/corporatePages';
import { CorporateRouteId, SITE_CONFIG } from '../config/site';
import { TOOL_SEO } from '../config/seo';
import { CATEGORIES, TOOLS } from '../config/tools';
import { ToolId } from '../types';

const ORG_ID = `${SITE_CONFIG.parentCompany.url}/#organization`;
const WEBSITE_ID = `${SITE_CONFIG.siteUrl}/#website`;

const ORGANIZATION_NODE = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: SITE_CONFIG.parentCompany.name,
  alternateName: SITE_CONFIG.parentCompany.shortName,
  url: SITE_CONFIG.parentCompany.url,
};

const WEBSITE_NODE = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  name: SITE_CONFIG.productName,
  url: `${SITE_CONFIG.siteUrl}/`,
  publisher: {
    '@id': ORG_ID,
  },
};

export function buildHomeJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      ORGANIZATION_NODE,
      WEBSITE_NODE,
      {
        '@type': 'WebApplication',
        '@id': `${SITE_CONFIG.siteUrl}/#webapp`,
        name: SITE_CONFIG.productName,
        url: `${SITE_CONFIG.siteUrl}/`,
        description:
          'Browser-based, privacy-first PDF productivity tools executing locally on the user device without server document uploads.',
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        isPartOf: {
          '@id': WEBSITE_ID,
        },
        creator: {
          '@id': ORG_ID,
        },
        publisher: {
          '@id': ORG_ID,
        },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      },
    ],
  };
}

export function buildToolJsonLd(toolId: ToolId): Record<string, unknown> {
  const tool = TOOLS.find((t) => t.id === toolId)!;
  const seo = TOOL_SEO[toolId];
  const category = CATEGORIES.find((c) => c.id === tool.category);
  const pageUrl = `${SITE_CONFIG.siteUrl}${seo.path}`;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      ORGANIZATION_NODE,
      WEBSITE_NODE,
      {
        '@type': 'WebApplication',
        '@id': `${pageUrl}#webapp`,
        name: `${tool.name} — ${SITE_CONFIG.productName}`,
        url: pageUrl,
        description: seo.metaDescription,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        isPartOf: {
          '@id': WEBSITE_ID,
        },
        creator: {
          '@id': ORG_ID,
        },
        publisher: {
          '@id': ORG_ID,
        },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${pageUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: SITE_CONFIG.productName,
            item: `${SITE_CONFIG.siteUrl}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: category ? category.name : 'PDF Tools',
            item: `${SITE_CONFIG.siteUrl}/#tools-section`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: tool.name,
            item: pageUrl,
          },
        ],
      },
      {
        '@type': 'Article',
        '@id': `${pageUrl}#guide`,
        headline: seo.h1,
        description: seo.metaDescription,
        url: pageUrl,
        about: {
          '@id': `${pageUrl}#webapp`,
        },
        author: {
          '@id': ORG_ID,
        },
        publisher: {
          '@id': ORG_ID,
        },
        isPartOf: {
          '@id': WEBSITE_ID,
        },
      },
      {
        '@type': 'FAQPage',
        '@id': `${pageUrl}#faq`,
        mainEntity: seo.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };
}

export function buildCorporateJsonLd(corporateId: CorporateRouteId): Record<string, unknown> {
  const page = CORPORATE_PAGES[corporateId];
  const pageUrl = `${SITE_CONFIG.siteUrl}${page.path}`;
  const pageType =
    corporateId === 'about'
      ? 'AboutPage'
      : corporateId === 'contact'
        ? 'ContactPage'
        : 'WebPage';

  return {
    '@context': 'https://schema.org',
    '@graph': [
      ORGANIZATION_NODE,
      WEBSITE_NODE,
      {
        '@type': pageType,
        '@id': `${pageUrl}#webpage`,
        name: page.title,
        headline: page.h1,
        description: page.metaDescription,
        url: pageUrl,
        isPartOf: {
          '@id': WEBSITE_ID,
        },
        about: {
          '@id': ORG_ID,
        },
        publisher: {
          '@id': ORG_ID,
        },
        ...(corporateId === 'about'
          ? {
              mainEntity: {
                '@id': `${SITE_CONFIG.siteUrl}/#webapp`,
              },
            }
          : {}),
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${pageUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: SITE_CONFIG.productName,
            item: `${SITE_CONFIG.siteUrl}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: page.h1,
            item: pageUrl,
          },
        ],
      },
    ],
  };
}
