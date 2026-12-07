import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// The built app in a real browser, against a running server (CI: the image
// with its Postgres, compose.yaml): the bundle runs (and the CSP lets it),
// the shell renders with no API key (compose.yaml sets OPEN_ACCESS=on; the
// Sign in page is frontend/src/sign-in.spec.tsx's), the live updates connect
// (the LivePill says Live), every page is reached from the navigation, and
// each has no accessibility violations (axe), dark and light. Nothing errors
// in the console on the way.

const PAGES = ['Overview', 'Flights', 'Spend', 'Activity', 'Phones', 'People', 'Settings'];

/** `value[key]`, when value is an object with it. */
const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (Reflect.get(value, key) as unknown) : undefined;

/** Whether the server is a Preview Server (PREVIEW_ONLY=on): it has no Spend page. */
async function previewOnly(page: Page): Promise<boolean> {
  const response = await page.request.post('/graphql', {
    data: { query: '{ setupStatus { previewOnly } }' },
  });
  // The smoke job installs only Playwright, so the answer is checked by hand.
  const body: unknown = await response.json();
  const answer = field(field(field(body, 'data'), 'setupStatus'), 'previewOnly');
  if (typeof answer !== 'boolean') {
    throw new TypeError(`setupStatus answered ${JSON.stringify(body)}`);
  }
  return answer;
}

/** The pages the server has, from `names`: all but Spend, Activity and People on a Preview Server. */
async function pagesOf(page: Page, names: string[]): Promise<string[]> {
  const preview = await previewOnly(page);
  return names.filter((name) => !preview || !['Spend', 'Activity', 'People'].includes(name));
}

/** The toolbar's pill once connected: Live, whatever the setup (preview is said in the sidebar). */
const CONNECTED = /^Live$/u;

/** Watches the console: what errored. */
function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Whether the page is wider than the window (runs in the page). */
const scrollsSideways = () =>
  document.documentElement.scrollWidth > document.documentElement.clientWidth;

/** No axe violations on the page as it is now. */
async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((violation) => `${where}: ${violation.id} (${String(violation.nodes.length)})`),
  ).toEqual([]);
}

for (const theme of ['dark', 'light'] as const) {
  test(`the shell and every page, ${theme}`, async ({ page }) => {
    await page.addInitScript((chosen) => {
      localStorage.setItem('deplane.theme', chosen);
    }, theme);
    const errors = errorsOf(page);
    const pages = await pagesOf(page, PAGES);
    await page.goto('/');

    const sidebar = page.getByRole('navigation', { name: 'Deplane Server' });
    await expect(sidebar).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: CONNECTED })).toBeVisible();
    // Its top: the status box, always (the preview card, when there is one, sits under it).
    await expect(sidebar.getByRole('link', { name: /^Deplane Server, /u })).toBeVisible();
    // The Overview's globe reaches the window's edge, and no further.
    expect(await page.evaluate(scrollsSideways)).toBe(false);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    for (const name of pages) {
      // The page's name and its count, if any ("Flights 5"; not "Deplane Server, All normal").
      await sidebar.getByRole('link', { name: new RegExp(`^${name}( \\d+)?$`, 'u') }).click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expectAccessible(page, name);
    }
    expect(errors).toEqual([]);
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`a flight's page from the Flights page, with its map, ${theme}`, async ({ page }) => {
    await page.addInitScript((chosen) => {
      localStorage.setItem('deplane.theme', chosen);
    }, theme);
    const errors = errorsOf(page);
    // The preview data source always has tracked flights; a fresh live one has none.
    await page.goto('/flights?mode=preview');
    const tracked = page.getByRole('region', { name: 'Tracked flights' });
    const first = tracked.getByRole('link').first();
    await expect(first).toBeVisible();
    await expectAccessible(page, `Flights (${theme})`);
    await first.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Flight' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Map: /u })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Polling this flight' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'What happened' })).toBeVisible();
    // MapLibre's chunk and worker load and draw, or without WebGL its flat drawing stays.
    const drawsGl = await page.evaluate(
      () => document.createElement('canvas').getContext('webgl2') !== null,
    );
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(Number(drawsGl));
    await expectAccessible(page, `Flight (${theme})`);
    await page.goto('/flights/UAL9999-KSFO-2020-01-01?mode=preview');
    await expect(page.getByText(/No flight is stored as/u)).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('Settings shows the server’s key and caps, and switches this browser’s theme', async ({
  page,
}) => {
  test.skip(await previewOnly(page), 'A Preview Server’s Settings has only Appearance');
  const errors = errorsOf(page);
  await page.goto('/settings');
  await expect(page.getByLabel('Monthly cap')).toHaveValue(/^\d+\.\d{2,3}$/u);
  await expect(page.getByText('No sign-in')).toBeVisible();
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expectAccessible(page, 'Settings, light');
  expect(errors).toEqual([]);
});

test('on a phone, the tab bar instead of the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = errorsOf(page);
  const names = await pagesOf(page, ['Flights', 'Spend', 'Phones', 'Settings', 'Overview']);
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Deplane Server' })).toBeHidden();
  // The toolbar has the app's name (no sidebar to), and the globe no scrollbar.
  await expect(page.getByRole('banner').getByText('Deplane Server')).toBeVisible();
  expect(await page.evaluate(scrollsSideways)).toBe(false);
  const tabs = page.getByRole('navigation', { name: 'Pages' });
  await expect(tabs).toBeVisible();
  for (const name of names) {
    await tabs.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expectAccessible(page, `${name} (phone)`);
  }
  expect(errors).toEqual([]);
});
