import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const CACHE_BUNDLE = path.join(ROOT, 'node_modules/.cache/seo-prerender.mjs');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEntryScript() {
  return `
    export { SITE_CONFIG, CORPORATE_ROUTE_IDS } from './src/config/site';
    export { CATEGORIES, TOOLS } from './src/config/tools';
    export { TOOL_SEO } from './src/config/seo';
    export { CORPORATE_PAGES } from './src/config/corporatePages';
    export { buildHomeJsonLd, buildToolJsonLd, buildCorporateJsonLd } from './src/utils/structuredData';
  `;
}

async function loadBundleData() {
  fs.mkdirSync(path.dirname(CACHE_BUNDLE), { recursive: true });

  await build({
    stdin: {
      contents: buildEntryScript(),
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile: CACHE_BUNDLE,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });

  const resolved = path.resolve(CACHE_BUNDLE);
  return await import(`${resolved}?t=${Date.now()}`);
}

function renderShellHeader() {
  return `<header class="header">
  <div class="container header-container">
    <a href="/" class="header-brand">
      <img src="/kloudpdf-logo.png" alt="KloudPDF — Complete PDF Solutions" class="header-brand-logo brand-logo-light" width="162" height="54" />
    </a>
    <nav class="header-nav" aria-label="Main Navigation">
      <a href="/#tools-section" class="header-link">Tools</a>
      <a href="/about/" class="header-link">About</a>
      <a href="/contact/" class="header-link">Contact</a>
    </nav>
  </div>
</header>`;
}

function renderShellFooter(year) {
  return `<footer class="footer">
  <div class="container footer-container">
    <div class="footer-top">
      <div class="footer-brand-col">
        <a href="/" class="footer-brand">KloudPDF</a>
        <p class="footer-brand-tagline">PDF tools. Made simple.</p>
        <p class="footer-brand-privacy-note">Client-side PDF processing. Your documents never leave your browser.</p>
        <p class="footer-parent-attribution">A product by <a href="https://aaprin.com" target="_blank" rel="noopener noreferrer" class="footer-parent-link">Aaprin</a></p>
      </div>
      <div class="footer-links-group">
        <div class="footer-nav-col">
          <h2 class="footer-heading">Platform</h2>
          <ul class="footer-list">
            <li><a href="/#tools-section">PDF Tools</a></li>
            <li><a href="/about/">About KloudPDF</a></li>
            <li><a href="/contact/">Contact &amp; Feedback</a></li>
          </ul>
        </div>
        <div class="footer-nav-col">
          <h2 class="footer-heading">Legal &amp; Privacy</h2>
          <ul class="footer-list">
            <li><a href="/privacy/">Privacy Policy</a></li>
            <li><a href="/terms/">Terms of Service</a></li>
          </ul>
        </div>
      </div>
    </div>
    <div class="footer-bottom">
      <p class="footer-copyright">&copy; ${year} Aaprin Technologies and Solution LLP. All rights reserved. KloudPDF &mdash; Built with privacy in mind.</p>
      <p class="footer-tech-note">100% Client-Side Processing</p>
    </div>
  </div>
</footer>`;
}

function renderHomeMarkup(data, year) {
  const categoriesHtml = data.CATEGORIES.map((cat) => {
    const tools = data.TOOLS.filter((t) => t.category === cat.id);
    const cards = tools
      .map(
        (tool) => `<a href="/${escapeHtml(tool.id)}/" class="tool-card">
  <div class="tool-card-top"><h3 class="tool-card-title">${escapeHtml(tool.name)}</h3></div>
  <p class="tool-card-desc">${escapeHtml(tool.description)}</p>
</a>`
      )
      .join('\n');

    return `<section class="category-group" aria-labelledby="cat-${escapeHtml(cat.id)}">
  <div class="category-group-header">
    <h2 id="cat-${escapeHtml(cat.id)}" class="category-group-title">${escapeHtml(cat.name)}</h2>
    <p class="category-group-desc">${escapeHtml(cat.description)}</p>
  </div>
  <div class="tools-card-grid">${cards}</div>
</section>`;
  }).join('\n');

  return `<div class="app-layout">
${renderShellHeader()}
<main id="main-content" class="main-content">
  <div class="home-page">
    <section class="hero-section">
      <div class="container hero-container">
        <h1 class="hero-heading">Every PDF tool, private by default</h1>
        <p class="hero-subheading">Edit, compress, merge, convert, and OCR PDFs locally in your browser</p>
      </div>
    </section>
    <section id="tools-section" class="tools-section">
      <div class="container">
        <div class="category-groups">${categoriesHtml}</div>
      </div>
    </section>
  </div>
</main>
${renderShellFooter(year)}
</div>`;
}

function renderToolMarkup(data, tool, seo, year) {
  const relatedHtml = seo.relatedToolIds
    .map((id) => data.TOOLS.find((t) => t.id === id))
    .filter(Boolean)
    .map(
      (rel) => `<a href="/${escapeHtml(rel.id)}/" class="tool-seo-related-link">
  <span class="tool-seo-related-name">${escapeHtml(rel.name)}</span>
  <span class="tool-seo-related-tagline">${escapeHtml(rel.tagline)}</span>
</a>`
    )
    .join('\n');

  const stepsHtml = seo.howToSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join('');
  const benefitsHtml = seo.benefits.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
  const limitsHtml = seo.limitations
    .map((l) => `<li><span class="tool-seo-note-tag">Note:</span> ${escapeHtml(l)}</li>`)
    .join('');
  const faqsHtml = seo.faqs
    .map(
      (f) => `<div class="tool-seo-faq-item">
  <h3 class="tool-seo-faq-q">${escapeHtml(f.question)}</h3>
  <p class="tool-seo-faq-a">${escapeHtml(f.answer)}</p>
</div>`
    )
    .join('\n');

  return `<div class="app-layout">
${renderShellHeader()}
<main id="main-content" class="main-content">
  <div class="workspace-container">
    <div class="container">
      <div class="workspace-header">
        <a href="/" class="workspace-back-btn">&larr; Back to PDF Tools</a>
        <div class="workspace-title-row"><h1 class="workspace-title">${escapeHtml(seo.h1)}</h1></div>
        <p class="workspace-desc">${escapeHtml(tool.description)}</p>
      </div>
    </div>
    <section class="tool-seo-section" aria-label="${escapeHtml(seo.h1)} guide">
      <div class="container tool-seo-container">
        <article class="tool-seo-article">
          <div class="tool-seo-intro-block">
            <h2 class="tool-seo-heading">About ${escapeHtml(tool.name)}</h2>
            <p class="tool-seo-paragraph">${escapeHtml(seo.intro)}</p>
          </div>
          <div class="tool-seo-grid">
            <div class="tool-seo-card">
              <h3 class="tool-seo-subheading">How It Works Locally</h3>
              <ol class="tool-seo-ordered-list">${stepsHtml}</ol>
            </div>
            <div class="tool-seo-card">
              <h3 class="tool-seo-subheading">Capabilities &amp; Verified Limitations</h3>
              <ul class="tool-seo-list">${benefitsHtml}</ul>
              <ul class="tool-seo-list tool-seo-limitations">${limitsHtml}</ul>
            </div>
          </div>
          <div class="tool-seo-faq-block">
            <h2 class="tool-seo-heading">Frequently Asked Questions</h2>
            <div class="tool-seo-faq-list">${faqsHtml}</div>
          </div>
          <nav class="tool-seo-related" aria-label="Related PDF Tools">
            <h2 class="tool-seo-heading">Related PDF Tools</h2>
            <div class="tool-seo-related-links">${relatedHtml}</div>
          </nav>
        </article>
      </div>
    </section>
  </div>
</main>
${renderShellFooter(year)}
</div>`;
}

function renderCorporateMarkup(data, page, year) {
  if (page.id === 'about') {
    const sectionsHtml = page.sections
      .map(
        (sec) => `<section class="about-section">
  <div class="about-prose-card">
    <h2 class="about-section-heading">${escapeHtml(sec.heading)}</h2>
    ${(sec.paragraphs || []).map((p) => `<p class="about-body-copy">${escapeHtml(p)}</p>`).join('\n    ')}
  </div>
</section>`
      )
      .join('\n');

    return `<div class="app-layout">
${renderShellHeader()}
<main id="main-content" class="main-content">
  <div class="about-page">
    <div class="container about-container">
      <nav aria-label="Breadcrumb" class="about-breadcrumb">
        <a href="/" class="about-back-link">&larr; Back to All PDF Tools</a>
      </nav>
      <header class="about-hero">
        <div class="about-hero-logo-wrap">
          <img src="/kloudpdf-logo.png" alt="KloudPDF — Complete PDF Solutions" class="about-hero-logo brand-logo-light" width="260" height="87" decoding="async" />
          <img src="/kloudpdf-logo-dark.png" alt="KloudPDF — Complete PDF Solutions" class="about-hero-logo brand-logo-dark" width="260" height="87" decoding="async" />
        </div>
        <h1 class="about-hero-title">${escapeHtml(page.h1)}</h1>
        <p class="about-hero-desc">${escapeHtml(page.subtitle)}</p>
      </header>
      ${sectionsHtml}
      <section class="about-cta-section">
        <div class="about-cta-card">
          <h2 class="about-cta-title">Your next document starts here.</h2>
          <p class="about-cta-desc">Explore KloudPDF and discover a simpler way to work with your documents.</p>
          <div class="about-cta-actions">
            <a href="/" class="btn btn-primary btn-md about-cta-primary">Explore PDF Tools</a>
            <a href="/contact/" class="btn btn-outline btn-md about-cta-secondary">Contact Us</a>
            <a href="/privacy/" class="btn btn-outline btn-md about-cta-secondary">Privacy Policy</a>
          </div>
        </div>
      </section>
    </div>
  </div>
</main>
${renderShellFooter(year)}
</div>`;
  }

  const sectionsHtml = page.sections
    .map((sec) => {
      const paras = (sec.paragraphs || [])
        .map((p) => `<p class="corporate-paragraph">${escapeHtml(p)}</p>`)
        .join('\n');
      const bullets = sec.bullets
        ? `<ul class="corporate-list">${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
        : '';
      return `<section class="corporate-section">
  <h2 class="corporate-section-heading">${escapeHtml(sec.heading)}</h2>
  ${paras}
  ${bullets}
</section>`;
    })
    .join('\n');

  const crossLinks = data.CORPORATE_ROUTE_IDS.map((id) => {
    const p = data.CORPORATE_PAGES[id];
    return `<a href="${escapeHtml(p.path)}" class="corporate-cross-link">${escapeHtml(p.navLabel)}</a>`;
  }).join('\n');

  return `<div class="app-layout">
${renderShellHeader()}
<main id="main-content" class="main-content">
  <div class="corporate-page">
    <div class="container corporate-container">
      <nav aria-label="Breadcrumb" class="corporate-breadcrumb">
        <a href="/" class="corporate-back-link">&larr; Back to All PDF Tools</a>
      </nav>
      <article class="corporate-article">
        <header class="corporate-header">
          <h1 class="corporate-title">${escapeHtml(page.h1)}</h1>
          <p class="corporate-subtitle">${escapeHtml(page.subtitle)}</p>
        </header>
        ${sectionsHtml}
        <section class="corporate-section corporate-links-box">
          <h2 class="corporate-section-heading">Official Links &amp; Company Pages</h2>
          <p class="corporate-paragraph">KloudPDF is operated by <a href="https://aaprin.com" target="_blank" rel="noopener noreferrer" class="corporate-inline-link">Aaprin Technologies and Solution LLP</a>.</p>
          <div class="corporate-cross-links">${crossLinks}</div>
        </section>
      </article>
    </div>
  </div>
</main>
${renderShellFooter(year)}
</div>`;
}

function renderNotFoundMarkup(year) {
  return `<div class="app-layout">
${renderShellHeader()}
<main id="main-content" class="main-content">
  <div style="text-align: center; padding: 5rem 1.5rem; max-width: 540px; margin: 0 auto;">
    <h1 style="font-size: 2.25rem; font-weight: 700; margin-bottom: 0.75rem;">404 — Page Not Found</h1>
    <p style="margin-bottom: 1.5rem;">The requested PDF tool or page does not exist. Explore all available privacy-first tools from the KloudPDF home directory.</p>
    <a href="/" class="btn btn-primary btn-md">Return to All PDF Tools</a>
  </div>
</main>
${renderShellFooter(year)}
</div>`;
}

function injectPageHtml(templateHtml, opts) {
  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(opts.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(opts.description)}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/,
    `<meta name="robots" content="${escapeHtml(opts.robots)}" />`
  );

  if (opts.canonicalUrl) {
    html = html.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
      `<link rel="canonical" href="${escapeHtml(opts.canonicalUrl)}" />`
    );
    html = html.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/,
      `<meta property="og:url" content="${escapeHtml(opts.canonicalUrl)}" />`
    );
  } else {
    html = html.replace(/\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, '');
    html = html.replace(/\s*<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/, '');
  }

  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:title" content="${escapeHtml(opts.title)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${escapeHtml(opts.description)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:title" content="${escapeHtml(opts.title)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:description" content="${escapeHtml(opts.description)}" />`
  );

  const jsonLdScript = opts.jsonLd
    ? `<script id="kloudpdf-jsonld" type="application/ld+json">${JSON.stringify(opts.jsonLd)}</script>`
    : `<script id="kloudpdf-jsonld" type="application/ld+json"></script>`;
  html = html.replace(
    /<script\s+id="kloudpdf-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/,
    jsonLdScript
  );

  html = html.replace('<div id="root"></div>', `<div id="root">${opts.bodyHtml}</div>`);
  return html;
}

function generateSitemapXml(data, todayIso) {
  const highPriorityTools = new Set(['edit-pdf', 'compress-pdf', 'batch-pdf', 'merge', 'split', 'ocr-pdf', 'redact-pdf']);
  const urls = [
    { loc: `${data.SITE_CONFIG.siteUrl}/`, priority: '1.0', changefreq: 'weekly' },
    ...data.TOOLS.map((t) => ({
      loc: `${data.SITE_CONFIG.siteUrl}/${t.id}/`,
      priority: highPriorityTools.has(t.id) ? '0.9' : '0.8',
      changefreq: 'monthly',
    })),
    ...data.CORPORATE_ROUTE_IDS.map((id) => ({
      loc: `${data.SITE_CONFIG.siteUrl}/${id}/`,
      priority: '0.5',
      changefreq: 'yearly',
    })),
  ];

  const items = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${todayIso}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>\n`;
}

async function run() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ directory not found. Run vite build first.');
  }

  const templatePath = path.join(DIST_DIR, 'index.html');
  const templateHtml = fs.readFileSync(templatePath, 'utf8');
  const data = await loadBundleData();
  const currentYear = new Date().getFullYear();
  const todayIso = new Date().toISOString().slice(0, 10);

  // 1. Pre-render Homepage -> dist/index.html
  const homeHtml = injectPageHtml(templateHtml, {
    title: 'KloudPDF — PDF tools. Made simple.',
    description:
      'KloudPDF — Privacy-first, 100% browser-based PDF tools: edit, compress, merge, split, OCR, redact, convert, and batch process documents locally on your device.',
    canonicalUrl: `${data.SITE_CONFIG.siteUrl}/`,
    robots: 'index, follow',
    jsonLd: data.buildHomeJsonLd(),
    bodyHtml: renderHomeMarkup(data, currentYear),
  });
  fs.writeFileSync(templatePath, homeHtml, 'utf8');

  // 2. Pre-render all 36 PDF tool routes -> dist/<tool-id>/index.html
  for (const tool of data.TOOLS) {
    const seo = data.TOOL_SEO[tool.id];
    if (!seo) throw new Error(`Missing SEO config for tool: ${tool.id}`);

    const outDir = path.join(DIST_DIR, tool.id);
    fs.mkdirSync(outDir, { recursive: true });
    const toolHtml = injectPageHtml(templateHtml, {
      title: seo.title,
      description: seo.metaDescription,
      canonicalUrl: `${data.SITE_CONFIG.siteUrl}${seo.path}`,
      robots: 'index, follow',
      jsonLd: data.buildToolJsonLd(tool.id),
      bodyHtml: renderToolMarkup(data, tool, seo, currentYear),
    });
    fs.writeFileSync(path.join(outDir, 'index.html'), toolHtml, 'utf8');
  }

  // 3. Pre-render all 4 corporate/legal pages -> dist/<id>/index.html
  for (const corpId of data.CORPORATE_ROUTE_IDS) {
    const page = data.CORPORATE_PAGES[corpId];
    const outDir = path.join(DIST_DIR, corpId);
    fs.mkdirSync(outDir, { recursive: true });
    const corpHtml = injectPageHtml(templateHtml, {
      title: page.title,
      description: page.metaDescription,
      canonicalUrl: `${data.SITE_CONFIG.siteUrl}${page.path}`,
      robots: 'index, follow',
      jsonLd: data.buildCorporateJsonLd(corpId),
      bodyHtml: renderCorporateMarkup(data, page, currentYear),
    });
    fs.writeFileSync(path.join(outDir, 'index.html'), corpHtml, 'utf8');
  }

  // 4. Pre-render 404.html (true HTTP 404 served by Hostinger ErrorDocument + Vite preview)
  const notFoundHtml = injectPageHtml(templateHtml, {
    title: 'Page Not Found — KloudPDF',
    description:
      'The requested KloudPDF page could not be found. Browse all browser-based PDF tools on KloudPDF.',
    canonicalUrl: null,
    robots: 'noindex, nofollow',
    jsonLd: null,
    bodyHtml: renderNotFoundMarkup(currentYear),
  });
  fs.writeFileSync(path.join(DIST_DIR, '404.html'), notFoundHtml, 'utf8');

  // 5. Generate XML sitemap into dist/sitemap.xml and public/sitemap.xml
  const sitemapXml = generateSitemapXml(data, todayIso);
  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
  fs.writeFileSync(path.join(ROOT, 'public/sitemap.xml'), sitemapXml, 'utf8');

  console.log(
    `Pre-rendered ${1 + data.TOOLS.length + data.CORPORATE_ROUTE_IDS.length} indexable routes + 404.html + sitemap.xml`
  );
}

run().catch((err) => {
  console.error('Pre-render failed:', err);
  process.exit(1);
});
