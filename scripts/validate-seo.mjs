import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const SITE_URL = 'https://kloudpdf.com';

const EXPECTED_TOOLS_COUNT = 36;
const CORPORATE_ROUTES = ['about', 'privacy', 'terms', 'contact'];

function fail(errors) {
  console.error('\nSEO Validation Failed:');
  for (const err of errors) {
    console.error(` - ${err}`);
  }
  process.exit(1);
}

function collectHtmlFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'assets') continue;
      results.push(...collectHtmlFiles(full));
    } else if (entry.name.endsWith('.html')) {
      results.push(full);
    }
  }
  return results;
}

function run() {
  const errors = [];

  if (!fs.existsSync(DIST_DIR)) {
    fail(['dist/ directory missing. Run npm run build first.']);
  }

  // 1. Verify required deployment and PWA files
  for (const reqFile of ['.htaccess', 'robots.txt', 'sitemap.xml', 'manifest.webmanifest', 'sw.js', '404.html']) {
    if (!fs.existsSync(path.join(DIST_DIR, reqFile))) {
      errors.push(`Missing required production file in dist/: ${reqFile}`);
    }
  }

  // 2. Collect all generated HTML pages
  const htmlFiles = collectHtmlFiles(DIST_DIR);
  const indexFiles = htmlFiles.filter((f) => path.basename(f) === 'index.html');
  const expectedIndexCount = 1 + EXPECTED_TOOLS_COUNT + CORPORATE_ROUTES.length;
  if (indexFiles.length !== expectedIndexCount) {
    errors.push(`Expected ${expectedIndexCount} pre-rendered index.html pages, found ${indexFiles.length}`);
  }

  const seenTitles = new Map();
  const seenDescs = new Map();
  const seenCanonicals = new Map();

  for (const file of htmlFiles) {
    const rel = path.relative(DIST_DIR, file);
    const html = fs.readFileSync(file, 'utf8');
    const is404 = rel === '404.html';

    // Domain hygiene check
    for (const forbidden of ['hostingersite.com', 'kloudpdf.internal', 'support@kloudpdf.com']) {
      if (html.toLowerCase().includes(forbidden)) {
        errors.push(`Forbidden domain/placeholder "${forbidden}" found in ${rel}`);
      }
    }

    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/);
    const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/);
    const robotsMatch = html.match(/<meta\s+name="robots"\s+content="([^"]*)"/);
    const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/);
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    const ldMatch = html.match(/<script\s+id="kloudpdf-jsonld"\s+type="application\/ld\+json">([\s\S]*?)<\/script>/);

    if (!titleMatch || !titleMatch[1].trim()) {
      errors.push(`Missing or empty <title> in ${rel}`);
    }
    if (!descMatch || descMatch[1].trim().length < 50) {
      errors.push(`Missing or short meta description in ${rel}`);
    }
    if (!h1Match || !h1Match[1].trim()) {
      errors.push(`Missing <h1> in pre-rendered body of ${rel}`);
    }

    if (is404) {
      if (!robotsMatch || !robotsMatch[1].includes('noindex')) {
        errors.push(`404.html must include noindex robots directive`);
      }
      if (canonicalMatch) {
        errors.push(`404.html must not contain a canonical link tag`);
      }
      continue;
    }

    // Indexable public routes
    if (!robotsMatch || robotsMatch[1].includes('noindex')) {
      errors.push(`Unexpected noindex directive on public route ${rel}`);
    }

    const expectedRoute =
      rel === 'index.html' ? '/' : `/${rel.replace(/\/index\.html$/, '').replace(/\\/g, '/')}/`;
    const expectedCanonical = `${SITE_URL}${expectedRoute}`;

    if (!canonicalMatch || canonicalMatch[1] !== expectedCanonical) {
      errors.push(
        `Canonical mismatch in ${rel}: expected "${expectedCanonical}", got "${canonicalMatch ? canonicalMatch[1] : 'MISSING'}"`
      );
    }

    if (titleMatch) {
      const t = titleMatch[1].trim();
      if (seenTitles.has(t)) errors.push(`Duplicate <title> "${t}" in ${rel} and ${seenTitles.get(t)}`);
      seenTitles.set(t, rel);
    }

    if (descMatch) {
      const d = descMatch[1].trim();
      if (seenDescs.has(d)) errors.push(`Duplicate meta description in ${rel} and ${seenDescs.get(d)}`);
      seenDescs.set(d, rel);
    }

    if (canonicalMatch) {
      const c = canonicalMatch[1];
      if (seenCanonicals.has(c)) errors.push(`Duplicate canonical "${c}" in ${rel} and ${seenCanonicals.get(c)}`);
      seenCanonicals.set(c, rel);
    }

    // Validate structured data JSON-LD
    if (!ldMatch || !ldMatch[1].trim()) {
      errors.push(`Missing JSON-LD structured data in ${rel}`);
    } else {
      try {
        const parsed = JSON.parse(ldMatch[1]);
        const graph = parsed['@graph'];
        if (!Array.isArray(graph) || graph.length < 2) {
          errors.push(`Invalid JSON-LD @graph structure in ${rel}`);
        } else {
          const types = new Set(graph.map((node) => node['@type']));
          if (!types.has('Organization') || !types.has('WebSite')) {
            errors.push(`JSON-LD @graph in ${rel} missing Organization or WebSite`);
          }
          if (rel !== 'index.html' && !types.has('BreadcrumbList')) {
            errors.push(`JSON-LD @graph in ${rel} missing BreadcrumbList`);
          }
        }
      } catch (e) {
        errors.push(`Invalid JSON-LD JSON in ${rel}: ${e.message}`);
      }
    }

    // Validate internal root-relative <a href="/..."> targets
    const hrefMatches = [...html.matchAll(/href="(\/[^"#]*)/g)];
    for (const m of hrefMatches) {
      const href = m[1];
      if (href === '/') continue;
      if (/\.[a-z0-9]+$/i.test(href)) {
        if (!fs.existsSync(path.join(DIST_DIR, href.replace(/^\//, '')))) {
          errors.push(`Broken asset link "${href}" referenced in ${rel}`);
        }
      } else {
        const cleanSlug = href.replace(/^\/|\/$/g, '');
        const targetHtml = path.join(DIST_DIR, cleanSlug, 'index.html');
        if (!fs.existsSync(targetHtml)) {
          errors.push(`Broken internal route link "${href}" referenced in ${rel}`);
        }
      }
    }
  }

  // 3. Validate sitemap.xml parity
  const sitemapXml = fs.readFileSync(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  const locs = [...sitemapXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  if (locs.length !== expectedIndexCount) {
    errors.push(`Expected ${expectedIndexCount} <loc> entries in sitemap.xml, found ${locs.length}`);
  }
  for (const loc of locs) {
    if (loc.includes('#') || loc.includes('404')) {
      errors.push(`Invalid sitemap URL: ${loc}`);
    }
    if (!loc.startsWith(`${SITE_URL}/`) || !loc.endsWith('/')) {
      errors.push(`Sitemap URL violates domain/trailing-slash convention: ${loc}`);
    }
    const slug = loc.slice(SITE_URL.length).replace(/^\/|\/$/g, '');
    const expectedFile = slug ? path.join(DIST_DIR, slug, 'index.html') : path.join(DIST_DIR, 'index.html');
    if (!fs.existsSync(expectedFile)) {
      errors.push(`Sitemap references non-existent built page: ${loc}`);
    }
  }

  // 4. Validate .htaccess & robots.txt indexing safety (prevent accidental sitewide noindex)
  const htaccess = fs.readFileSync(path.join(DIST_DIR, '.htaccess'), 'utf8');
  const htaccessLines = htaccess.split(/\r?\n/);
  let inFiles404Block = false;
  for (const line of htaccessLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^<Files\s+"404\.html">/i.test(trimmed)) {
      inFiles404Block = true;
      continue;
    }
    if (/^<\/Files>/i.test(trimmed)) {
      inFiles404Block = false;
      continue;
    }
    if (/X-Robots-Tag/i.test(trimmed) && /noindex/i.test(trimmed)) {
      const isPositiveStaging = /env=KLOUD_STAGING_HOST\b/i.test(trimmed) && !/env=!/i.test(trimmed);
      if (!inFiles404Block && !isPositiveStaging) {
        errors.push(`Unsafe .htaccess X-Robots-Tag noindex rule detected: ${trimmed}`);
      }
    }
  }

  const robotsTxt = fs.readFileSync(path.join(DIST_DIR, 'robots.txt'), 'utf8');
  if (/Disallow:\s*\/\s*$/im.test(robotsTxt)) {
    errors.push('robots.txt must not contain "Disallow: /" on production');
  }
  if (!robotsTxt.includes(`Sitemap: ${SITE_URL}/sitemap.xml`)) {
    errors.push(`robots.txt must reference ${SITE_URL}/sitemap.xml`);
  }

  // 5. Scan bundled JS output for placeholder emails / dev hosts
  const assetsDir = path.join(DIST_DIR, 'assets');
  if (fs.existsSync(assetsDir)) {
    for (const f of fs.readdirSync(assetsDir)) {
      if (!f.endsWith('.js')) continue;
      const js = fs.readFileSync(path.join(assetsDir, f), 'utf8').toLowerCase();
      for (const forbidden of ['hostingersite.com', 'kloudpdf.internal', 'support@kloudpdf.com']) {
        if (js.includes(forbidden)) {
          errors.push(`Forbidden string "${forbidden}" found in bundled JS dist/assets/${f}`);
        }
      }
    }
  }

  if (errors.length > 0) {
    fail(errors);
  }

  console.log(
    `SEO Validation Passed: ${htmlFiles.length} HTML files (${expectedIndexCount} canonical + 404.html), ${locs.length} sitemap URLs, JSON-LD, internal links, and domain checks all clean.`
  );
}

run();
