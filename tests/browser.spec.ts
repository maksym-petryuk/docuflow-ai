import { expect, test } from '@playwright/test';
import { textInvoice } from './fixtures';

test('interactive landing demo and 320px layout', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Paperwork in. Structured data out.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Run demo' }).click();
  await expect(page.getByText('Demo complete')).toBeVisible();
  await expect(page.getByText('USD 288.00')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  if (process.env.SAVE_SCREENSHOTS)
    await page.screenshot({ path: 'docs/screenshots/landing.png', animations: 'disabled' });
  await page.setViewportSize({ width: 320, height: 760 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByText('Which files can I upload?').click();
  await expect(
    page.getByText('PDF, JPG, JPEG, and PNG files up to 15 MB each.', { exact: false }),
  ).toBeVisible();
});

test('register, upload, process, edit, review and export in Chromium', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Sample Operator');
  await page.getByLabel('Email address').fill('browser-' + Date.now() + '@example.test');
  await page.getByLabel('Password').fill('synthetic-browser-passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Sample' })).toBeVisible();
  await expect(page.getByText('No processing activity')).toBeVisible();
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'synthetic-invoice.pdf',
    mimeType: 'application/pdf',
    buffer: textInvoice(),
  });
  await page.getByRole('button', { name: 'Upload file', exact: true }).click();
  await expect(page.getByLabel('Total', { exact: true })).toHaveValue('288', { timeout: 35000 });
  await expect(page.getByAltText('Original page 1')).toBeVisible();
  const customer = page.getByLabel('Customer', { exact: true });
  const total = page.getByLabel('Total', { exact: true });
  const warnings = page.getByRole('region', { name: 'Review warnings' });
  await customer.clear();
  await total.fill('290');
  await expect(warnings.getByText('Some data is missing')).toBeVisible();
  await expect(warnings.getByText(/Subtotal plus tax differs/)).toBeVisible();
  await customer.fill('Portfolio Workshop');
  await total.fill('288');
  await expect(warnings).toHaveCount(0);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(page.getByText('Reviewed', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Customer', { exact: true })).toHaveValue('Portfolio Workshop');
  if (process.env.SAVE_SCREENSHOTS) {
    await page.screenshot({
      path: 'docs/screenshots/viewer.png',
      style: '.toast-area { visibility: hidden; }',
      animations: 'disabled',
      fullPage: true,
    });
  }
  await page.getByLabel('Export format').selectOption('xlsx');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('docuflow-export.xlsx');
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByRole('heading', { name: 'Processing activity' })).toBeVisible();
  await expect(page.getByText('synthetic-invoice.pdf')).toBeVisible();
  if (process.env.SAVE_SCREENSHOTS) {
    await expect(page.locator('.recharts-surface').first()).toBeVisible();
    await page.screenshot({
      path: 'docs/screenshots/dashboard.png',
      animations: 'disabled',
      style: '.toast-area { visibility: hidden; }',
    });
  }
  await page.getByRole('button', { name: 'Toggle color theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  if (process.env.SAVE_SCREENSHOTS)
    await page.screenshot({
      path: 'docs/screenshots/dark.png',
      animations: 'disabled',
      style: '.toast-area { visibility: hidden; }',
    });
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await page.getByLabel('Search documents').fill('synthetic-invoice');
  await expect(page.getByRole('link', { name: /synthetic-invoice.pdf/ })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('batch upload, local OCR, mobile review tabs and group export', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Batch Operator');
  await page.getByLabel('Email address').fill('batch-' + Date.now() + '@example.test');
  await page.getByLabel('Password').fill('synthetic-browser-passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Batch' })).toBeVisible();
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();
  await page
    .locator('input[type=file]')
    .setInputFiles(['docs/samples/scanned-invoice.pdf', 'docs/samples/invoice-uk.png']);
  await page.getByRole('button', { name: 'Upload 2 files' }).click();
  const pdf = page.getByRole('row', { name: /scanned-invoice.pdf/ });
  const image = page.getByRole('row', { name: /invoice-uk.png/ });
  await expect(pdf.getByText('Needs review')).toBeVisible({ timeout: 40000 });
  await expect(image.getByText('Needs review')).toBeVisible({ timeout: 40000 });
  await expect(pdf.getByText('Tesseract OCR')).toBeVisible();
  await expect(image.getByText('Tesseract OCR')).toBeVisible();
  await pdf.getByRole('checkbox').check();
  await image.getByRole('checkbox').check();
  await page.getByLabel('Batch export format').selectOption('json');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export selected' }).click();
  const output = await (await download).createReadStream();
  const chunks = [];
  for await (const chunk of output) chunks.push(chunk);
  expect(JSON.parse(Buffer.concat(chunks).toString())).toHaveLength(2);
  await page.setViewportSize({ width: 320, height: 760 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await image.getByRole('link', { name: /invoice-uk.png/ }).click();
  await expect(page.getByText(/Mean OCR confidence/)).toBeVisible();
  await expect(page.getByLabel('Document type')).toHaveValue('Invoice');
  await expect(page.getByLabel('Total', { exact: true })).toHaveValue('288');
  await page.getByRole('button', { name: 'Original', exact: true }).click();
  await expect(page.getByAltText('Original page 1')).toBeVisible();
  await page.getByRole('button', { name: 'Extracted data', exact: true }).click();
  await expect(page.getByLabel('Total', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  if (process.env.SAVE_SCREENSHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: 'docs/screenshots/mobile.png',
      animations: 'disabled',
      fullPage: true,
      style: '.toast-area { visibility: hidden; }',
    });
  }
});
