import { test, expect } from '@playwright/test';
import { createSyntheticPdf, readDownloadBytes, inspectPdfOutput } from './helpers/pdfFixtures';

test.describe('PDF Editor Functional & Responsive Verification', () => {
  test('renders responsively without overflow, supports shapes dropdown, undo/redo, live diff, and export', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    const pdf = await createSyntheticPdf(2, 'KloudPDF Editor Test');
    await page.goto('/#/edit');

    await page.locator('input[type="file"]').setInputFiles({
      name: 'editor-sample-document.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });

    // Wait for page 1 canvas to render right-side-up (text near top, bottom blank — not vertically mirrored)
    await expect(page.locator('#editor-page-1 canvas')).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const c = document.querySelector('#editor-page-1 canvas') as HTMLCanvasElement | null;
          if (!c || c.width === 0 || c.height === 0) return false;
          const ctx = c.getContext('2d');
          if (!ctx) return false;
          const qH = Math.max(1, Math.floor(c.height * 0.25));
          const topData = ctx.getImageData(0, 0, c.width, qH).data;
          const bottomData = ctx.getImageData(0, c.height - qH, c.width, qH).data;
          let topInk = 0;
          let bottomInk = 0;
          for (let i = 0; i < topData.length; i += 4) {
            if (topData[i]! < 150 && topData[i + 1]! < 150 && topData[i + 2]! < 150 && topData[i + 3]! > 100) {
              topInk++;
            }
          }
          for (let i = 0; i < bottomData.length; i += 4) {
            if (bottomData[i]! < 150 && bottomData[i + 1]! < 150 && bottomData[i + 2]! < 150 && bottomData[i + 3]! > 100) {
              bottomInk++;
            }
          }
          return topInk > 20 && bottomInk === 0;
        })
      )
      .toBe(true);
    await expect(page.locator('.editor-topbar')).toBeVisible();
    await expect(page.locator('.editor-floating-toolbar')).toBeVisible();

    // Verify TopBar and document do not overflow horizontally
    const overflowMetrics = await page.evaluate(() => {
      const topbar = document.querySelector('.editor-topbar');
      const topbarRect = topbar?.getBoundingClientRect();
      return {
        docScrollWidth: document.documentElement.scrollWidth,
        winInnerWidth: window.innerWidth,
        topbarRight: topbarRect ? topbarRect.right : 0,
      };
    });
    expect(overflowMetrics.docScrollWidth).toBeLessThanOrEqual(overflowMetrics.winInnerWidth + 1);
    expect(overflowMetrics.topbarRight).toBeLessThanOrEqual(overflowMetrics.winInnerWidth + 1);

    // Verify Shape menu options (incl. Underline/Strikethrough) open cleanly without clipping
    const shapeBtn = page.getByRole('button', { name: 'Shapes' });
    await shapeBtn.click();
    const underlineOption = page.locator('.toolbar-dropdown-menu:visible').getByRole('button', { name: 'Underline' });
    await expect(underlineOption).toBeVisible();
    const rectOption = page.locator('.toolbar-dropdown-menu:visible').getByRole('button', { name: 'Rectangle' });
    await expect(rectOption).toBeVisible();
    const rectBox = await rectOption.boundingBox();
    expect(rectBox).toBeTruthy();
    expect(rectBox!.height).toBeGreaterThan(20);
    await rectOption.click();

    // Stamp a Quick Checkmark symbol from Fields & Symbols dropdown
    await page.getByRole('button', { name: 'Symbols and Form Fields' }).click();
    const checkOption = page.locator('.toolbar-dropdown-menu:visible').getByRole('button', { name: /Checkmark/i });
    await expect(checkOption).toBeVisible();
    await checkOption.click();

    const page1Card = page.locator('#editor-page-1');
    const cardBox = await page1Card.boundingBox();
    expect(cardBox).toBeTruthy();
    await page.mouse.click(cardBox!.x + 40, cardBox!.y + 40);
    await expect(page.locator('.editor-context-bar').getByTitle('Symbol Type')).toBeVisible();

    // Verify Whiteout & Link buttons exist in toolbar
    await expect(page.getByRole('button', { name: 'Whiteout tool' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Link tool' })).toBeVisible();

    // Add a Text object
    await page.getByRole('button', { name: 'Text tool' }).click();
    await page.mouse.click(cardBox!.x + 80, cardBox!.y + 80);

    // Inline textarea should open immediately on text insertion
    const textarea = page.locator('.editor-inline-textarea');
    await expect(textarea).toBeVisible();
    await textarea.fill('Verified Heading');
    await textarea.blur();

    // Select the text object cleanly and verify Edit button is accessible in ContextBar (for mobile/touch)
    await page.locator('.editor-rendered-text').click();
    await expect(page.locator('.editor-context-bar').getByRole('button', { name: 'Edit' })).toBeVisible();

    // Undo / Redo test on edited text content
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.editor-rendered-text')).toContainText('Add heading or text');
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.locator('.editor-rendered-text')).toContainText('Verified Heading');

    // Stamp a Business Stamp from Fields dropdown & verify ContextBar layering + stamp preset controls
    await page.getByRole('button', { name: 'Symbols and Form Fields' }).click();
    await expect(page.locator('.toolbar-dropdown-menu:visible').getByRole('button', { name: /Radio Button/i })).toBeVisible();
    const stampOption = page.locator('.toolbar-dropdown-menu:visible').getByRole('button', { name: /Business Stamp/i });
    await expect(stampOption).toBeVisible();
    await stampOption.click();
    await page.mouse.click(cardBox!.x + 120, cardBox!.y + 120);
    await expect(page.locator('.editor-context-bar').getByTitle('Stamp Preset')).toBeVisible();
    await expect(page.locator('.editor-context-bar').getByTitle('Bring to Front')).toBeVisible();
    await expect(page.locator('.editor-context-bar').getByTitle('Center Horizontally on Page')).toBeVisible();

    // Open Page Crop Modal via inline Crop pill (desktop) or Document actions menu (mobile) and verify responsive crop workflow
    const docMenuBtn = page.getByRole('button', { name: 'Document actions' });
    if (await docMenuBtn.isVisible()) {
      await docMenuBtn.click();
      await page.locator('.topbar-more-menu').getByRole('button', { name: /Crop Pages/i }).click();
    } else {
      await page.locator('.topbar-inline-pills').getByRole('button', { name: 'Crop' }).click();
    }
    await expect(page.getByRole('dialog', { name: 'Crop PDF Pages' })).toBeVisible();
    await page.locator('.crop-preset-btn', { hasText: '18pt' }).click();
    await page.getByRole('button', { name: 'Apply Crop' }).click();
    await expect(page.getByRole('dialog', { name: 'Crop PDF Pages' })).toBeHidden();

    // Verify Edit Content: double-click inline editing, Revert button, and persistent visibility in Select mode
    await page.getByRole('button', { name: 'Edit Content tool' }).click();
    const existingBox = page.locator('#editor-page-1 .existing-text-box').first();
    await expect(existingBox).toBeVisible();
    await existingBox.dblclick();
    const inlineExistingInput = page.locator('.existing-inline-input');
    await expect(inlineExistingInput).toBeVisible();
    await inlineExistingInput.fill('Inline Edited Content');
    await inlineExistingInput.press('Enter');
    await expect(page.locator('.editor-context-bar').getByRole('button', { name: 'Revert' })).toBeVisible();
    await page.getByRole('button', { name: 'Select tool' }).click();
    await expect(page.locator('#editor-page-1 .existing-text-box.is-modified')).toContainText('Inline Edited Content');

    // Open Before/After Diff Preview and confirm Edited pane receives distinct preview image when open
    await page.getByRole('button', { name: /Before\/After Diff Preview/i }).click();
    const editedImg = page.locator('img[alt="Edited Page Preview"]');
    await expect(editedImg).toBeVisible();
    const origSrc = await page.locator('img[alt="Original Page Preview"]').getAttribute('src');
    await expect
      .poll(async () => editedImg.getAttribute('src'))
      .not.toBe(origSrc);
    await page.locator('.diff-close-btn').click();

    // Export edited PDF cleanly
    const downloadPromise = page.waitForEvent('download');
    await page.locator('.editor-topbar').getByRole('button', { name: /Download PDF|Save/i }).click();
    const download = await downloadPromise;
    const bytes = await readDownloadBytes(download);
    const meta = await inspectPdfOutput(bytes);
    expect(meta.isValidPdfHeader).toBe(true);
    expect(meta.pageCount).toBe(2);

    // Browser refresh must keep opened PDF and annotations intact (not reset to upload screen)
    await page.waitForTimeout(500);
    await page.reload();
    await expect(page.locator('#editor-page-1 canvas')).toBeVisible();
    await expect(page.locator('.editor-rendered-text')).toContainText('Verified Heading');

    expect(errors).toEqual([]);
  });

  test('ToolWorkspace preserves opened file across browser reload', async ({ page }) => {
    const pdf = await createSyntheticPdf(2, 'Persist Rotate PDF');
    await page.goto('/#/rotate');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'rotate-persist.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(page.getByRole('button', { name: 'Rotate PDF' })).toBeVisible();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Rotate PDF' })).toBeVisible();
  });

  test('Compress, OCR, Redact, and Batch workspaces preserve opened files across reload', async ({ page }) => {
    const pdf = await createSyntheticPdf(1, 'Persist Standalone Workspaces');

    await page.goto('/#/compress-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'compress-persist.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(page.getByText('compress-persist.pdf')).toBeVisible();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByText('compress-persist.pdf')).toBeVisible();

    await page.goto('/#/ocr-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'ocr-persist.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(page.getByText('ocr-persist.pdf')).toBeVisible();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByText('ocr-persist.pdf')).toBeVisible();

    await page.goto('/#/redact-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'redact-persist.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(page.getByText('redact-persist.pdf')).toBeVisible();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByText('redact-persist.pdf')).toBeVisible();

    await page.goto('/#/batch-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'batch-persist.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(page.getByText('batch-persist.pdf')).toBeVisible();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByText('batch-persist.pdf')).toBeVisible();
  });
});
