import { test, expect } from '@playwright/test';
import { createSyntheticPdf } from './helpers/pdfFixtures';

test.describe('Responsive Layout, Visual Regression & Core Web Vitals', () => {
  test('Zero horizontal overflow across homepage and tool workspaces', async ({ page }) => {
    const routes = [
      '/',
<<<<<<< HEAD
      '/#/compress-pdf',
      '/#/batch-pdf',
      '/#/ocr-pdf',
      '/#/redact-pdf',
      '/#/edit-pdf',
      '/#/rotate',
      '/#/annotate-pdf',
=======
      '/compress-pdf/',
      '/batch-pdf/',
      '/ocr-pdf/',
      '/redact-pdf/',
      '/edit-pdf/',
      '/rotate/',
      '/about/',
>>>>>>> origin/main
    ];
    for (const route of routes) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');

      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > window.innerWidth + 1;
      });
      expect(overflow, `Horizontal overflow detected at ${route}`).toBe(false);
    }
  });

  for (const ws of [
    { name: 'Compress PDF', route: '/#/compress-pdf', readySelector: '.compress-topbar' },
    { name: 'Batch PDF', route: '/#/batch-pdf', readySelector: '.batch-item-card' },
    { name: 'OCR PDF', route: '/#/ocr-pdf', readySelector: '.ocr-top-bar' },
    { name: 'Redact PDF', route: '/#/redact-pdf', readySelector: '.redact-topbar' },
    { name: 'Rotate PDF', route: '/#/rotate', readySelector: '.workspace-configured-layout' },
    { name: 'Annotate PDF', route: '/#/annotate-pdf', readySelector: '.interactive-canvas-wrapper' },
  ]) {
    test(`Zero horizontal overflow inside active ${ws.name} workspace`, async ({ page }) => {
      const pdf = await createSyntheticPdf(2, 'Responsive Workspace Check');
      await page.goto(ws.route);
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.waitFor({ state: 'attached', timeout: 15_000 });
      await fileInput.setInputFiles({
        name: 'very-long-sample-document-filename-for-responsive-overflow-testing.pdf',
        mimeType: 'application/pdf',
        buffer: pdf,
      });

      await expect(page.locator(ws.readySelector)).toBeVisible({ timeout: 15_000 });

      const metrics = await page.evaluate(() => {
        const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        const headerEl = document.querySelector(
          '.header, .compress-topbar, .batch-topbar, .ocr-top-bar, .redact-topbar, .editor-topbar'
        );
        const headerRect = headerEl?.getBoundingClientRect();
        return {
          docOverflow,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          headerRight: headerRect ? Math.round(headerRect.right) : 0,
        };
      });

      expect(
        metrics.docOverflow,
        `Active workspace overflow at ${ws.route} (scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth})`
      ).toBe(false);
      expect(metrics.headerRight, `Topbar/Header overflow at ${ws.route}`).toBeLessThanOrEqual(
        metrics.innerWidth + 1
      );
    });
  }

  test('Homepage Core Web Vitals (LCP <= 2500ms, CLS <= 0.1) in laboratory preview', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as any).__kloudPerf = { cls: 0, lcp: 0 };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as any[]) {
          if (!entry.hadRecentInput) {
            (window as any).__kloudPerf.cls += entry.value;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });

      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) (window as any).__kloudPerf.lcp = last.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);

    const metrics = await page.evaluate(() => (window as any).__kloudPerf);
    expect(metrics.cls).toBeLessThanOrEqual(0.1);
    expect(metrics.lcp).toBeLessThanOrEqual(2500);
  });

  test('Visual baseline snapshot of homepage shell', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.hero-section')).toHaveScreenshot('hero-section.png');
  });
});
