import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { NOW } from '@/test/backend.ts';
import { flightsBackend } from '@/test/flights-backend.ts';

// The Flights page and a flight's page, through the whole app with the
// network stubbed (test/flights-backend.ts).

function renderApp(path: string, stub = flightsBackend()) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.server.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...stub, router };
}

describe('the Flights page', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists every tracked flight with its status, time and next poll, then the finished ones', async () => {
    renderApp('/flights');
    const tracked = await screen.findByRole('region', { name: 'Tracked flights' });
    const ua60 = await within(tracked).findByRole('link', { name: /^UA 60/u });
    expect(ua60).toHaveAttribute('href', '/flights/UAL60-KSFO-2026-11-27');
    expect(within(ua60).getByText('SFO → MEL')).toBeInTheDocument();
    expect(within(ua60).getByText('IN THE AIR')).toBeInTheDocument();
    expect(within(ua60).getByText('lands 10:05 AM')).toBeInTheDocument();
    expect(within(ua60).getByText('next in 4 min')).toBeInTheDocument();
    // Two days of QF 3 on one route: each says its day, or they'd read the same.
    const qf3 = within(tracked).getAllByRole('link', { name: /^QF 3/u });
    expect(qf3.map((row) => row.textContent)).toEqual([
      expect.stringContaining('AKL → JFK · Sat 28 Nov'),
      expect.stringContaining('AKL → JFK · Sun 29 Nov'),
    ]);
    const finished = screen.getByRole('region', { name: 'Finished' });
    expect(within(finished).getByRole('link', { name: /^DL 671/u })).toHaveTextContent(
      'Thu 26 Nov',
    );
  });

  it('says so when there are no flights', async () => {
    const stub = flightsBackend();
    stub.state.flights = [];
    renderApp('/flights', stub);
    expect(await screen.findByText('No flights tracked yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Search for a flight in the Deplane app on your iPhone/u),
    ).toBeInTheDocument();
    expect(screen.queryByText('Flights are added on your iPhone')).toBeNull();
  });

  it('says flights are added on the iPhone, and has no search of its own', async () => {
    renderApp('/flights', flightsBackend());
    const tracked = await screen.findByRole('region', { name: 'Tracked flights' });
    expect(
      await within(tracked).findByText('Flights are added on your iPhone'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Find a flight' })).toBeNull();
    expect(screen.queryByText('Track a flight')).toBeNull();
  });
});

describe('a flight’s page', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows its status, route on a map, both ends’ times and gates', async () => {
    renderApp('/flights/UAL60-KSFO-2026-11-27');
    const head = await screen.findByRole('region', { name: 'UA 60 · SFO → MEL' });
    expect(within(head).getByText(/^IN THE AIR · 15 H 25 MIN LEFT$/u)).toBeInTheDocument();
    expect(within(head).getByText('United 60 · Boeing 787-9 · N26966')).toBeInTheDocument();
    expect(within(head).getByText('3,142 MI FLOWN')).toBeInTheDocument();
    expect(
      within(head).getByRole('img', { name: 'Map: SFO to MEL, 40% flown' }),
    ).toBeInTheDocument();
    const departs = screen.getByRole('region', { name: 'DEPARTED · SFO · Fri 27 Nov' });
    expect(within(departs).getByText('San Francisco · Terminal I')).toBeInTheDocument();
    expect(within(departs).getByText('10:58 PM')).toBeInTheDocument();
    expect(within(departs).getByText('Gate G98')).toBeInTheDocument();
    expect(within(departs).getByText('Wheels up 11:14 PM')).toBeInTheDocument();
    const arrives = screen.getByRole('region', { name: 'ARRIVES · MEL · Sun 29 Nov' });
    expect(within(arrives).getByText('10:05 AM')).toBeInTheDocument();
    expect(within(arrives).getByText('+20 min')).toBeInTheDocument();
  });

  it('shows its polling, and what happened with what each poll cost', async () => {
    renderApp('/flights/UAL60-KSFO-2026-11-27');
    const polling = await screen.findByRole('region', { name: 'Polling this flight' });
    expect(within(polling).getByText('04:00')).toBeInTheDocument();
    expect(await within(polling).findByText('$0.01')).toBeInTheDocument();
    expect(within(polling).getByText('2')).toBeInTheDocument();
    expect(
      within(polling).getByText(/Next in 4 min\. Last asked 3 min ago\. 2 calls/u),
    ).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'What happened' });
    expect(within(history).getAllByText('Polled the flight')).toHaveLength(2);
    expect(within(history).getAllByText('$0.005')).toHaveLength(2);
    expect(within(history).getByText('Gate changed from G96 to G98')).toBeInTheDocument();
  });

  it('stops tracking it, and tracks it again', async () => {
    const stub = renderApp('/flights/UAL60-KSFO-2026-11-27');
    fireEvent.click(await screen.findByRole('button', { name: 'Stop Tracking' }));
    await waitFor(() => {
      expect(stub.state.removed).toEqual(['UAL60-KSFO-2026-11-27']);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Track Again' }));
    await waitFor(() => {
      expect(stub.state.added).toEqual(['UAL60-KSFO-2026-11-27']);
    });
  });

  it('shows one not polling, with no calls yet', async () => {
    renderApp('/flights/QFA3-NZAA-2026-11-28');
    const polling = await screen.findByRole('region', { name: 'Polling this flight' });
    expect(within(polling).getByText(/^Not polling/u)).toBeInTheDocument();
    expect(within(polling).getAllByText('—')).toHaveLength(3);
    expect(screen.getByRole('region', { name: 'DEPARTS · AKL · Sat 28 Nov' })).toBeInTheDocument();
  });

  it('says so for an id nothing is stored as', async () => {
    renderApp('/flights/NOPE1-KXXX-2026-01-01');
    expect(
      await screen.findByText(/No flight is stored as “NOPE1-KXXX-2026-01-01”/u),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Flights' })).toHaveAttribute(
      'href',
      '/flights',
    );
  });

  it('says why when the id isn’t one', async () => {
    renderApp('/flights/UA60');
    expect(
      await screen.findByText('Couldn’t read this flight: “UA60” isn’t a flight id.'),
    ).toBeInTheDocument();
  });
});
