import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, NOW, operation } from '@/test/backend.ts';

// The Activity page's FlightAware clean-ups (model/retention.ts) through the
// whole app, with the network stubbed (test/backend.ts) and the audit feed
// answered here. The rest of the page: server-pages.spec.tsx.

const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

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

/** test/backend.ts, with the feed's events this test sets. */
function activityServer() {
  const stub = backend();
  const page = { events: [] as ReturnType<typeof cleanUp>[] };
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) => {
    if (operation(asked.query) !== 'AuditFeed') {
      return fallback(asked);
    }
    stub.asked.push(asked);
    return { data: { latestAuditEvents: page.events } };
  };
  return Object.assign(stub, { page });
}

function renderApp(path: string, stub: ReturnType<typeof activityServer>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router };
}

describe('the Activity page’s FlightAware clean-ups', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('Activity tells each FlightAware clean-up, folding a day’s runs that found nothing', async () => {
    const stub = activityServer();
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

  it('Clean-ups is their own filter: it asks for them alone, and Polls doesn’t', async () => {
    const stub = activityServer();
    stub.page.events = [cleanUp('c1', 1, 'daily', { observations: 2 })];
    const { router } = renderApp('/activity', stub);
    fireEvent.click(await screen.findByRole('radio', { name: 'Clean-ups' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ show: 'Clean-ups' });
    });
    const feeds = () =>
      stub.asked
        .filter((each) => operation(each.query) === 'AuditFeed')
        .map((each) => each.variables);
    await waitFor(() => {
      expect(feeds().at(-1)).toEqual({ limit: 150, kinds: ['flightaware.retention'] });
    });
    expect(
      await screen.findByText('FlightAware clean-up cleared 2 answers’ raw data'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Polls' }));
    await waitFor(() => {
      expect(feeds().at(-1)?.kinds).not.toContain('flightaware.retention');
    });
  });
});
