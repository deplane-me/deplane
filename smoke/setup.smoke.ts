import { readFileSync } from 'node:fs';

import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Setting up, in a real browser against a running server (CI: compose's,
// fresh, on the fake provider, no FlightAware key). With no key: preview
// flights, said once, in the sidebar's card; a card on the Overview whose
// button goes to Settings › FlightAware, where the key field is, and the
// key's guide folded under it. On a Preview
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
  const ask = async (query: string): Promise<unknown> =>
    (await page.request.post('/graphql', { data: { query } })).json();
  const body = await ask('{ serverInfo { previewOnly } setupStatus { phonesPaired liveFlights } }');
  const status = field(field(body, 'data'), 'setupStatus');
  const previewOnly = field(field(field(body, 'data'), 'serverInfo'), 'previewOnly');
  // A Preview Server refuses flightAwareSettings: it never has a key.
  const keySet =
    previewOnly === true
      ? false
      : field(
          field(
            field(await ask('{ flightAwareSettings { keySet } }'), 'data'),
            'flightAwareSettings',
          ),
          'keySet',
        );
  const [phonesPaired, liveFlights] = [field(status, 'phonesPaired'), field(status, 'liveFlights')];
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

test('with no FlightAware key: preview said once, a card to Settings, and the folded guide there', async ({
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
  // The Overview: a card for the key, and nothing of the key's own.
  const keyCard = page.getByRole('region', { name: 'Add a FlightAware key for real flights' });
  await expect(keyCard).toBeVisible();
  await expect(keyCard).toContainText(
    'Until then, flights are Preview flights: made up, and free.',
  );
  await expect(page.getByLabel(/AeroAPI key/u)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show the guide' })).toHaveCount(0);
  await expectAccessible(page, 'Overview, no key');

  // Its button goes to Settings › FlightAware, the key field focused, the guide folded under it.
  await keyCard.getByRole('link', { name: 'Add a Key' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  const group = page.getByRole('region', { name: 'FlightAware' });
  await expect(group.getByLabel(/AeroAPI key/u)).toBeFocused();
  await expect(group.getByText('Not set', { exact: true })).toBeVisible();
  await expect(group.getByText('Screenshot').first()).toBeHidden();
  await group.getByRole('button', { name: 'Show the guide' }).click();
  await expect(group.getByRole('heading', { name: /Create a FlightAware account/u })).toBeVisible();
  await expectAccessible(page, 'Settings, no key');

  // The sidebar's link goes there too.
  await page.goto('/');
  await card.getByRole('link', { name: 'Add a FlightAware key' }).click();
  await expect(
    page.getByRole('region', { name: 'FlightAware' }).getByLabel(/AeroAPI key/u),
  ).toBeFocused();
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
