import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { TOOLS } from '../src/config/tools';
import { CORPORATE_ROUTE_IDS, SITE_CONFIG } from '../src/config/site';

test.describe('Enterprise SEO, Canonical Routing & Accessibility Gates', () => {
  test('All 36 tool links are crawlable anchors and direct/reload navigation works', async ({ page }) => {
    await page.goto('/');
    const toolLinks = page.locator('a.tool-card');
    await expect(toolLinks).toHaveCount(TOOLS.length);

    const allToolPaths = TOOLS.map((t) => `/${t.id}/`);
    for (const p of ['/', ...allToolPaths]) {
      const resp = await page.goto(p);
      expect(resp?.status(), `Unexpected status for ${p}`).toBe(200);
      expect(resp?.headers()['x-robots-tag'] ?? '').not.toContain('noindex');
      await page.reload({ waitUntil: 'domcontentloaded' });

      const expectedCanonical =
        p === '/' ? `${SITE_CONFIG.siteUrl}/` : `${SITE_CONFIG.siteUrl}${p}`;
      await expect(page).toHaveURL(new RegExp(`${p.replace(/\//g, '\\/')}$`));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        expectedCanonical
      );
      await expect(page.locator('h1')).toBeVisible();
    }
  });

  test('Corporate static routes serve 200, unique SEO tags, JSON-LD, and pass WCAG AA', async ({ page }) => {
    for (const id of CORPORATE_ROUTE_IDS) {
      const routePath = `/${id}/`;
      const resp = await page.goto(routePath);
      expect(resp?.status()).toBe(200);

      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `${SITE_CONFIG.siteUrl}${routePath}`
      );
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /index/);
      await expect(page.locator('body')).not.toContainText('support@kloudpdf.internal');

      const ldText = await page.locator('#kloudpdf-jsonld').textContent();
      expect(ldText).toBeTruthy();
      const parsed = JSON.parse(ldText!);
      expect(Array.isArray(parsed['@graph'])).toBe(true);

      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const serious = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(serious).toEqual([]);
    }
  });

  test('Legacy hash routes, short aliases, and trailing slashes redirect cleanly without loops', async ({
    page,
    request,
  }) => {
    // Client-side legacy #/ redirects
    await page.goto('/#/merge');
    await expect(page).toHaveURL(/\/merge\/$/);

    await page.goto('/#/edit');
    await expect(page).toHaveURL(/\/edit-pdf\/$/);

    // Server-side 301 alias & trailing slash checks
    const aliasResp = await request.get('/edit', { maxRedirects: 0 });
    expect(aliasResp.status()).toBe(301);
    expect(aliasResp.headers()['location']).toBe('/edit-pdf/');

    const slashResp = await request.get('/split', { maxRedirects: 0 });
    expect(slashResp.status()).toBe(301);
    expect(slashResp.headers()['location']).toBe('/split/');
  });

  test('Invalid URLs return actual HTTP 404 with noindex and no canonical link', async ({
    page,
    request,
  }) => {
    const res = await request.get('/definitely-missing-pdf-tool-xyz');
    expect(res.status()).toBe(404);
    const body = await res.text();
    expect(body).toContain('noindex');

    await page.goto('/definitely-missing-pdf-tool-xyz');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /404/i })).toBeVisible();
  });

  test('Pre-rendered sitemap.xml covers all 41 canonical URLs cleanly', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toHaveLength(1 + TOOLS.length + CORPORATE_ROUTE_IDS.length);
    for (const loc of locs) {
      expect(loc).toMatch(/^https:\/\/kloudpdf\.com\/([a-z0-9-]+\/)?$/);
    }
  });
});
