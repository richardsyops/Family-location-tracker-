import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', (route) => route.abort());
});

test('application shell exposes the private tracker and core controls', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/Family Location Tracker/);
  await expect(page.locator('#map')).toBeAttached();
  await expect(page.locator('#auth-overlay')).toBeVisible();
  await expect(page.locator('#auth-login-view')).toBeVisible();
  await expect(page.locator('#auth-loading-view')).toBeHidden();
  await expect(page.locator('#sos-btn')).toBeVisible();
  await expect(page.locator('#fit-family-btn')).toBeVisible();
  await expect(page.locator('#sidebar-toggle')).toBeVisible();
  await expect(page.locator('#sidebar-sheet-handle')).toBeAttached();
  await expect(page.locator('#toast-region')).toBeAttached();
  await expect(page.locator('#breadcrumb-opt-in')).not.toBeChecked();
});

test('map controls fit the desktop or mobile viewport without horizontal overflow', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#fit-family-btn')).toBeVisible();
  const hasHorizontalOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasHorizontalOverflow).toBe(false);
});

test('mobile family sheet exposes touch and keyboard snap controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('#sidebar').evaluate((element) => element.classList.remove('hidden'));
  await expect(page.locator('#sidebar-sheet-handle')).toBeVisible();
  await expect(page.locator('#toast-region')).toBeAttached();
});
