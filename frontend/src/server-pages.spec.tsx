import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { type Asked, backend, NOW, operation } from '@/test/backend.ts';

// Phones, Settings and Activity through the whole app, with the network
// stubbed (test/backend.ts) and these pages' own answers beside it.

const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const DEVICES = [
  {
    keyId: 'k1',
    name: 'phone: Dale’s iPhone',
    createdAt: '2026-11-03T15:00:00Z',
    lastUsedAt: ago(1),
    current: false,
    paired: true,
  },
  {
    keyId: 'k3',
    name: 'cli on build-box',
    createdAt: '2026-11-20T15:00:00Z',
    lastUsedAt: ago(4),
    current: false,
    paired: false,
  },
];

const EVENTS = [
  {
    id: '3',
    at: ago(2),
    kind: 'settings.changed',
    flightId: null,
    deviceId: null,
    summary: 'Hourly cap $0.50 → $0.25',
    detail: '{}',
  },
  {
    id: '2',
    at: ago(5),
    kind: 'poll.finished',
    flightId: 'UAL60-KSFO-2026-11-27',
    deviceId: null,
    summary: '',
    detail: '{"outcome":"refused"}',
  },
  {
    id: '1',
    at: ago(6),
    kind: 'pairing.redeemed',
    flightId: null,
    deviceId: null,
    summary: '',
    detail: '{}',
  },
];

/** A FlightAware clean-up's event, `minutes` ago. */
const cleanUp = (id: string, minutes: number, by: string, counts: Record<string, number>) => ({
  id,
  at: ago(minutes),
  kind: 'flightaware.retention',
  flightId: null,
  deviceId: null,
  summary: '',
  detail: JSON.stringify({ run: 'sweep', by, retentionDays: 25, counts, total: 0 }),
});

function server() {
  const stub = backend();
  const key = { keySet: true, keyHint: '…8Q2c', keySource: 'environment' };
  const caps = { monthlyCapUsd: 5, dailyCapUsd: 2, hourlyCapUsd: 0.5 };
  const page = { events: EVENTS };
  const answers: Record<string, (asked: Asked) => unknown> = {
    PairedDevices: () => ({ data: { pairedDevices: DEVICES } }),
    FlightAwareSettings: () => ({
      data: { flightAwareSettings: key, serverInfo: { flightData: { madeUp: false } } },
    }),
    SpendCaps: () => ({ data: { spendCaps: caps } }),
    SetSpendCaps: ({ variables }) => {
      caps.hourlyCapUsd = Number(variables?.['hourlyUsd'] ?? caps.hourlyCapUsd);
      return { data: { setSpendCaps: caps } };
    },
    TestFlightAwareKey: () => ({
      data: {
        testFlightAwareKey: {
          ok: true,
          outcome: 'ACCEPTED',
          message: 'FlightAware accepted the key.',
          monthCostUsd: 1.42,
        },
      },
    }),
    ServerDetails: () => ({
      data: {
        server: {
          image: '42-abc1234',
          version: '0.1.0',
          runningAs: 'Kubernetes · pod deplane-1',
          database: 'PostgreSQL 17.6 · deplane-db-rw',
          openAccess: true,
        },
        serverInfo: {
          platform: 'kubernetes',
          release: '0.1.1-dev',
          updates: {
            status: 'AHEAD',
            latest: {
              version: '0.1.0',
              url: 'https://github.com/deplane-me/deplane/releases/tag/v0.1.0',
            },
            problem: null,
          },
        },
      },
    }),
    AuditFeed: () => ({ data: { latestAuditEvents: page.events } }),
  };
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) => {
    const mine = answers[operation(asked.query)];
    if (mine === undefined) {
      return fallback(asked);
    }
    stub.asked.push(asked);
    return mine(asked);
  };
  return Object.assign(stub, { caps, page });
}

function renderApp(path: string, stub = server()) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { stub, router };
}

const asked = (stub: ReturnType<typeof server>, name: string) =>
  stub.asked.filter((each) => operation(each.query) === name);

describe('the server’s pages', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('Phones lists the phones with when each was last seen, and API keys apart', async () => {
    renderApp('/phones');
    const phones = await screen.findByRole('region', { name: 'Paired phones' });
    expect(await within(phones).findByText('Dale’s iPhone')).toBeInTheDocument();
    expect(within(phones).getByText('Seen 1 min ago')).toBeInTheDocument();
    expect(within(phones).getByText('Paired Nov 3')).toBeInTheDocument();
    expect(within(phones).queryByText('cli on build-box')).toBeNull();
    const keys = screen.getByRole('region', { name: 'API keys · not phones' });
    expect(within(keys).getByText('cli on build-box')).toBeInTheDocument();
    expect(within(keys).getByText('Used 4 min ago')).toBeInTheDocument();
    // The sidebar counts the phone only.
    const sidebar = screen.getByRole('navigation', { name: 'Deplane Server' });
    expect(within(sidebar).getByRole('link', { name: 'Phones 1' })).toBeInTheDocument();
  });

  it('Phones asks before revoking a key, and Cancel does nothing', async () => {
    const { stub } = renderApp('/phones');
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke cli on build-box' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Revoke cli on build-box?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(asked(stub, 'RevokePairedDevice')).toEqual([]);
  });

  it('Settings saves a cap when it’s left, and says what’s wrong first', async () => {
    const { stub } = renderApp('/settings');
    // The caps are their own group, apart from FlightAware's key.
    const group = await screen.findByRole('region', { name: 'Spend caps' });
    const hourly = await within(group).findByLabelText('Hourly cap');
    expect(hourly).toHaveValue('0.50');
    expect(
      within(screen.getByRole('region', { name: 'FlightAware' })).queryByLabelText('Hourly cap'),
    ).toBeNull();
    fireEvent.change(hourly, { target: { value: '3' } });
    fireEvent.blur(hourly);
    expect(
      await screen.findByText('The hourly cap can’t be more than the daily cap.'),
    ).toBeVisible();
    expect(hourly).toHaveAttribute('aria-invalid', 'true');
    expect(asked(stub, 'SetSpendCaps')).toEqual([]);

    fireEvent.change(hourly, { target: { value: '0.25' } });
    fireEvent.blur(hourly);
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(asked(stub, 'SetSpendCaps').map((each) => each.variables)).toEqual([
      { hourlyUsd: 0.25 },
    ]);
    await waitFor(() => {
      expect(screen.getByLabelText('Hourly cap')).toHaveValue('0.25');
    });
  });

  it('Settings tests the key in use for free, and shows it only by its last 4', async () => {
    const { stub } = renderApp('/settings');
    const key = await screen.findByLabelText('AeroAPI key');
    expect(key).toHaveAttribute('placeholder', '•••••••• 8Q2c');
    fireEvent.click(screen.getByRole('button', { name: 'Test Key' }));
    expect(
      await screen.findByText('The key works. FlightAware says $1.42 used this month.'),
    ).toBeInTheDocument();
    expect(asked(stub, 'TestFlightAwareKey')[0]?.variables).toEqual({ key: null });
  });

  it('Settings keeps the theme in this browser, and says who can get in and what it runs as', async () => {
    renderApp('/settings');
    fireEvent.click(await screen.findByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('deplane.theme')).toBe('light');
    expect(await screen.findByText('No sign-in')).toBeInTheDocument();
    expect(
      screen.getByText(/Anyone who can reach this address can see and change everything here/u),
    ).toBeInTheDocument();
    expect(await screen.findByText('Kubernetes · pod deplane-1')).toBeInTheDocument();
    // A build of main: its release, and the build linked to its commit.
    expect(screen.getByText('0.1.1-dev')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '42-abc1234' })).toHaveAttribute(
      'href',
      'https://github.com/deplane-me/deplane/commit/abc1234',
    );
    expect(screen.getByText('Ahead of latest release')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Latest release, 0.1.0' })).toHaveAttribute(
      'href',
      'https://github.com/deplane-me/deplane/releases/tag/v0.1.0',
    );
  });

  it('Activity says whether it’s polling, then what happened, live', async () => {
    const { stub } = renderApp('/activity');
    expect(await screen.findByText('Polling: UA 60 next, in 4 min.')).toBeInTheDocument();
    const today = await screen.findByRole('region', { name: 'Today' });
    expect(within(today).getByText('Settings: Hourly cap $0.50 → $0.25')).toBeInTheDocument();
    expect(within(today).getByText('UA 60 poll held back by a cap')).toBeInTheDocument();
    expect(within(today).getByText('An iPhone paired')).toBeInTheDocument();

    stub.page.events = [
      {
        id: '4',
        at: ago(1),
        kind: 'settings.key_tested',
        flightId: null,
        deviceId: null,
        summary: '',
        detail: '{"outcome":"refused"}',
      },
      ...stub.page.events,
    ];
    stub.events.at(-1)?.send('event: changed\ndata: {"topics":["audit"]}\n\n');
    expect(await screen.findByText('FlightAware refused the key')).toBeInTheDocument();
  });

  it('Activity tells each FlightAware clean-up, folding a day’s runs that found nothing', async () => {
    const stub = server();
    stub.page.events = [
      cleanUp('c3', 1, 'cli', { observations: 0 }),
      cleanUp('c2', 2, 'daily', { observations: 4, airportsExpired: 1 }),
      cleanUp('c1', 3, 'start', { observations: 0 }),
    ];
    renderApp('/activity', stub);
    const today = await screen.findByRole('region', { name: 'Today' });
    expect(
      within(today).getByText(
        'FlightAware clean-up cleared 4 answers’ raw data, 1 airport reduced to its codes',
      ),
    ).toBeInTheDocument();
    expect(
      within(today).getByText('FlightAware clean-up: nothing over 25 days old (2 runs)'),
    ).toBeInTheDocument();
    expect(within(today).getByText('daily')).toBeInTheDocument();
    expect(within(today).getByText('by hand')).toBeInTheDocument();
  });

  it('Activity filters by what it asks for, and says when nothing’s tracked', async () => {
    const stub = server();
    stub.flights = [];
    const { router } = renderApp('/activity', stub);
    expect(
      await screen.findByText(
        'Not polling: no flight is being tracked. Polls start when you save one.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('radio', { name: 'Settings' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ show: 'Settings' });
    });
    await waitFor(() => {
      expect(asked(stub, 'AuditFeed').at(-1)?.variables).toEqual({
        limit: 150,
        kinds: ['settings.changed', 'settings.key_tested'],
      });
    });
  });
});
