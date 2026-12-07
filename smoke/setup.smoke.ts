import { readFileSync } from 'node:fs';

import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Setting up, in a real browser against a running server (CI: compose's,
// fresh, on the fake provider, no FlightAware key). With no key: preview
// flights, said once, in the sidebar's card; the setup steps on the
// Overview, and the key's guide folded there and in Settings. On a Preview
// Server (PREVIEW_ONLY=on, run it against one with BASE_URL): no steps, and
// the card says what it is. Each test runs on the server it's about and
// skips on the other.

/**
 * The website's key guide (frontend/src/components/setup/guide.ts reads
 * https://deplane.me/flightaware/guide.json), answered here from the
 * frontend tests' copy, its screenshots with a 1×1 PNG: the smoke test
 * never depends on what the website says today.
 */
async function serveGuide(page: Page): Promise<void> {
  const guide = readFileSync(
    new URL('../frontend/src/test/flightaware-guide.json', import.meta.url),
    'utf8',
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.route('https://deplane.me/**', (route) =>
    route.request().url().endsWith('/guide.json')
      ? route.fulfill({ contentType: 'application/json', body: guide })
      : route.fulfill({ contentType: 'image/png', body: png }),
  );
}

interface SetupStatus {
  previewOnly: boolean;
  keySet: boolean;
  phonesPaired: number;
  liveFlights: number;
}

/** `value[key]`, when value is an object with it. */
const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (Reflect.get(value, key) as unknown) : undefined;

// The smoke job installs only Playwright, so the answer is checked by hand.
async function setupStatus(page: Page): Promise<SetupStatus> {
  const response = await page.request.post('/graphql', {
    data: { query: '{ setupStatus { previewOnly keySet phonesPaired liveFlights } }' },
  });
  const body: unknown = await response.json();
  const status = field(field(body, 'data'), 'setupStatus');
  const [previewOnly, keySet, phonesPaired, liveFlights] = [
    field(status, 'previewOnly'),
    field(status, 'keySet'),
    field(status, 'phonesPaired'),
    field(status, 'liveFlights'),
  ];
  if (
    typeof previewOnly !== 'boolean' ||
    typeof keySet !== 'boolean' ||
    typeof phonesPaired !== 'number' ||
    typeof liveFlights !== 'number'
  ) {
    throw new TypeError(`setupStatus answered ${JSON.stringify(body)}`);
  }
  return { previewOnly, keySet, phonesPaired, liveFlights };
}

/** A server with nothing set up: no key, no real flights, not a Preview Server. */
const isFresh = (status: SetupStatus): boolean =>
  !status.previewOnly && !status.keySet && status.liveFlights === 0;

/** No axe violations, and nothing errored in the console. */
async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((violation) => `${where}: ${violation.id} (${String(violation.nodes.length)})`),
  ).toEqual([]);
}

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

test('with no FlightAware key: preview said once, the setup steps and the folded guide', async ({
  page,
}) => {
  test.skip(!isFresh(await setupStatus(page)), 'Needs a server with no key and no real flights');
  const errors = errorsOf(page);
  await serveGuide(page);
  await page.goto('/');

  // The sidebar's card is the one place preview is said: the pill is Live, the flights untagged.
  const sidebar = page.getByRole('navigation', { name: 'Deplane Server' });
  const card = sidebar.getByRole('region', { name: 'Preview flights' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Made up, so you can look around.');
  await expect(page.getByRole('region', { name: 'Preview flights' })).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: /^Live$/u })).toBeVisible();
  await expect(sidebar.getByText('PREVIEW', { exact: true })).toHaveCount(0);
  const setup = page.getByRole('region', { name: /steps? to track real flights$/u });
  await expect(setup).toBeVisible();
  await expect(setup.getByRole('heading', { name: 'Add your FlightAware key' })).toBeVisible();
  await expect(setup.getByLabel('AeroAPI key')).toBeVisible();
  // The guide is folded until asked for.
  await expect(setup.getByText('Screenshot').first()).toBeHidden();
  await setup.getByRole('button', { name: 'Show the guide' }).click();
  await expect(setup.getByRole('heading', { name: /Create a FlightAware account/u })).toBeVisible();
  await expectAccessible(page, 'Overview, no key');

  // The card's link goes to the key field.
  await card.getByRole('link', { name: 'Add a FlightAware key' }).click();
  await expect(setup.getByLabel('AeroAPI key')).toBeFocused();

  await sidebar.getByRole('link', { name: /^Settings$/u }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByText('Not set', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show the guide' })).toBeVisible();
  await expectAccessible(page, 'Settings, no key');
  expect(errors).toEqual([]);
});

test('a Preview Server: no setup, no Spend, all normal, and its card says what it is', async ({
  page,
}) => {
  test.skip(!(await setupStatus(page)).previewOnly, 'Needs a Preview Server (PREVIEW_ONLY=on)');
  const errors = errorsOf(page);
  await page.goto('/');

  const sidebar = page.getByRole('navigation', { name: 'Deplane Server' });
  const card = sidebar.getByRole('region', { name: 'Preview Server' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Real flights are switched off here.');
  await expect(sidebar.getByRole('link', { name: 'Spend' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /^Live$/u })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Preview flights' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'All normal' })).toBeVisible();
  const tryIt = page.getByRole('region', { name: 'Try it on your iPhone' });
  await expect(tryIt).toBeVisible();
  // No pairing link (a Preview Server refuses createPairing): the app opens here by itself.
  await expect(
    tryIt.getByText('Deplane opens on this demo by itself the first time you launch it.'),
  ).toBeVisible();
  await expect(tryIt.getByRole('link', { name: 'Get Deplane on the App Store' })).toBeVisible();
  await expectAccessible(page, 'Overview, Preview Server');

  await sidebar.getByRole('link', { name: /^Settings$/u }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Light' })).toBeVisible();
  await expect(page.getByText('AeroAPI key')).toHaveCount(0);

  await sidebar.getByRole('link', { name: /^Phones/u }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Phones' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Paired phones' })).toBeVisible();
  await expectAccessible(page, 'Phones, Preview Server');
  expect(errors).toEqual([]);
});
