import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, NOW, operation } from '@/test/backend.ts';

// The Overview and Spend pages through the whole app, as app.spec.tsx
// renders it, with the backend stubbed: test/backend.ts's answers, and what
// these pages ask besides (the tracked flights' places, the trail's latest,
// the month's spend in detail).

const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

const event = (id: string, minutesAgo: number, kind: string, detail: object) => ({
  id,
  at: iso(minutesAgo),
  kind,
  flightId: 'UAL60-KSFO-2026-11-27',
  deviceId: null,
  summary: kind,
  detail: JSON.stringify(detail),
});

const poll = event('e1', 2, 'poll.finished', { outcome: 'ok', costUsd: 0.005 });

const purposes = (track: number, search: number) => [
  { purpose: 'track', label: 'Tracking saved flights', spentUsd: track },
  { purpose: 'search', label: 'Searches', spentUsd: search },
];

const SPEND = {
  month: '2026-11',
  spentUsd: 1.42,
  capUsd: 5,
  calls: 412,
  exhausted: false,
  provider: 'aeroapi',
  flightData: { id: 'aeroapi', name: 'FlightAware', madeUp: false },
  projectedMonthUsd: 1.52,
  monthResetsAt: '2026-12-01T00:00:00Z',
  hourSpentUsd: 0.02,
  hourCapUsd: 0.1,
  hourFreesAt: iso(-20),
  daySpentUsd: 0.21,
  dayCapUsd: 0.25,
  dayFreesAt: iso(-600),
  byDay: [
    { date: '2026-10-31', calls: 3, spentUsd: 0.3, purposes: purposes(0.3, 0) },
    { date: '2026-11-26', calls: 10, spentUsd: 0.05, purposes: purposes(0.04, 0.01) },
    { date: '2026-11-27', calls: 30, spentUsd: 0.3, purposes: purposes(0.25, 0.05) },
    { date: '2026-11-28', calls: 8, spentUsd: 0.04, purposes: purposes(0.04, 0) },
  ],
  byPurpose: [
    { purpose: 'track', label: 'Tracking saved flights', calls: 400, spentUsd: 1.3 },
    { purpose: 'search', label: 'Searches', calls: 12, spentUsd: 0.12 },
  ],
  recentCalls: [
    {
      at: iso(2),
      endpoint: '/flights/{id}/position',
      purpose: 'track',
      status: 'pending',
      costUsd: 0.005,
      flightId: 'UAL60-KSFO-2026-11-27',
      flightName: 'UA 60',
    },
    {
      at: iso(30),
      endpoint: '/operators/{id}',
      purpose: 'reference',
      status: 'ok',
      costUsd: 0.015,
      flightId: null,
      flightName: null,
    },
  ],
};

/** test/backend.ts's backend, answering these pages' queries too. */
function pagesBackend() {
  const server = backend();
  const base = server.answer.bind(server);
  const flight = server.flights[0];
  const answers: Record<string, () => unknown> = {
    OverviewFlights: () => ({
      myFlights: {
        flights: server.flights.map(() => ({
          ...flight,
          origin: {
            iata: 'SFO',
            icao: 'KSFO',
            coordinates: { latitude: 37.62, longitude: -122.38 },
          },
          destination: {
            iata: 'MEL',
            icao: 'YMML',
            coordinates: { latitude: -37.67, longitude: 144.84 },
          },
          arrival: {
            scheduledIn: '2026-11-28T21:35:00Z',
            estimatedIn: null,
            actualIn: null,
            timeZone: 'UTC',
          },
          position: { latitude: 10, longitude: -150 },
        })),
      },
    }),
    OverviewActivity: () => ({
      dailyActivity: [
        { date: '2026-11-28', polls: 38, pollsRefused: 0, pollsFailed: 0, pushesSent: 3 },
      ],
      latest: [poll, event('e2', 14, 'flight.saved', {}), event('e3', 20, 'push.queued', {})],
      lastCall: [],
      lastPoll: [poll],
    }),
    SpendDetail: () => ({
      usage: SPEND,
      serverInfo: { realFlightData: { name: 'FlightAware' } },
    }),
  };
  server.answer = (asked) => {
    const answer = answers[operation(asked.query)];
    if (answer === undefined) {
      return base(asked);
    }
    server.asked.push(asked);
    return { data: answer() };
  };
  return server;
}

function renderPage(path: string) {
  const server = pagesBackend();
  vi.spyOn(globalThis, 'fetch').mockImplementation(server.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return server;
}

const main = () => screen.getByRole('main');

describe('the pages', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the Overview: the verdict, the cards, the spend and the flights', async () => {
    renderPage('/');
    // The toolbar has the page's h1; the verdict is the h2. The page's code
    // loads first: slow on a busy runner.
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'All normal' }, { timeout: 15_000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The server, live flight data, pushes and your iPhone are all working. Last poll 2 min ago.',
      ),
    ).toBeInTheDocument();
    // No next poll in the hero: the Flights page and each flight's page say it.
    expect(screen.queryByText('Next poll')).toBeNull();

    const glance = within(main()).getByRole('region', { name: 'At a glance' });
    expect(await within(glance).findByText(`Up 3 d 4 h · ${location.host}`)).toBeInTheDocument();
    expect(within(glance).getByText('FlightAware · of $5 this month')).toBeInTheDocument();
    expect(await within(glance).findByText('38')).toBeInTheDocument();
    expect(within(glance).getByText('Not seen yet')).toBeInTheDocument();

    const spend = await within(main()).findByRole('region', {
      name: 'Spend · November',
    });
    expect(within(spend).getByText('$1.42 of the $5 monthly cap')).toBeInTheDocument();
    expect(within(spend).getByRole('img', { name: 'Spend per day in November' })).toBeVisible();
    expect(within(spend).getByText('TODAY $0.04')).toBeInTheDocument();
    expect(within(spend).getByRole('meter', { name: '412 calls this month' })).toBeInTheDocument();
    expect(within(spend).getByRole('link', { name: 'Spend & caps →' })).toHaveAttribute(
      'href',
      '/spend',
    );

    const flights = within(main()).getByRole('region', { name: 'Tracked flights' });
    const flight = await within(flights).findByRole('link', { name: /^UA 60/u });
    expect(flight).toHaveAttribute('href', '/flights/UAL60-KSFO-2026-11-27');
    expect(flight).toHaveTextContent('IN THE AIR');
    expect(flight).toHaveTextContent('lands 9:35 PM');
    expect(await within(flights).findByText('UA 60 polled')).toBeInTheDocument();
    expect(within(flights).getByText('UA 60 saved')).toBeInTheDocument();
    // The first render loads the page's code: slow on a busy machine.
  }, 20_000);

  it('says so when nothing is tracked', async () => {
    const server = pagesBackend();
    server.flights = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(server.fetch);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider
          router={makeRouter(queryClient, createMemoryHistory({ initialEntries: ['/'] }))}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/^No flights tracked\./u)).toBeInTheDocument();
  });

  it('shows Spend: the month against its cap, the caps, the days, the purposes and the calls', async () => {
    renderPage('/spend');
    // The page's code loads first (Recharts with it): slow on a busy runner.
    const month = await screen.findByRole('region', { name: 'Month so far' }, { timeout: 15_000 });
    expect(within(month).getByText('November so far')).toBeInTheDocument();
    expect(within(month).getByText('$1.42')).toBeInTheDocument();
    expect(
      within(month).getByText('$1.42 of $5.00 · on track to finish November at $1.52'),
    ).toBeInTheDocument();

    const caps = within(main()).getByRole('region', { name: 'Caps' });
    expect(within(caps).getByRole('meter', { name: '$0.02 of $0.10' })).toHaveAttribute(
      'aria-valuetext',
      '20%',
    );
    expect(within(caps).getByRole('meter', { name: '$0.21 of $0.25' })).toBeInTheDocument();
    expect(within(caps).getByText('Starts over Dec 1')).toBeInTheDocument();

    expect(
      screen.getByRole('img', { name: 'Spend per day in November, by what it paid for' }),
    ).toBeInTheDocument();
    const byPurpose = within(main()).getByRole('region', { name: 'By purpose' });
    expect(within(byPurpose).getByText('$1.30 · 400 calls')).toBeInTheDocument();

    const calls = within(main()).getByRole('region', { name: 'Latest calls' });
    const rows = within(calls).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(calls).getByRole('link', { name: 'UA 60' })).toHaveAttribute(
      'href',
      '/flights/UAL60-KSFO-2026-11-27',
    );
    expect(rows[1]).toHaveTextContent('Tracking saved flights');
    expect(rows[1]).toHaveTextContent('PENDING');
    expect(rows[2]).toHaveTextContent('Reference');
    expect(rows[2]).toHaveTextContent('$0.02');
  }, 20_000);
});
