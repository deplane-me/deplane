import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { guideResponse } from '@/test/guide.ts';

import { flightAwareGuide, FREE_USE } from './guide.ts';
import { KeyGuide } from './key-guide.tsx';

// How to get a key: the website's guide.json, read once for the page, as
// cards; or, when it can't be read, one line and the website's page.

const FREE_USE_SAID =
  'AeroAPI’s Personal plan includes $5 of free use every month, plenty for one person following many flights; Deplane’s spend caps stop polling at the limits you set.';

const FALLBACK =
  'A FlightAware key gives you real flights: about 10 minutes on FlightAware’s site.';

function renderGuide(answer: () => Promise<Response>) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <KeyGuide />
    </QueryClientProvider>,
  );
  /** Settled: read, or given up on. */
  const settled = () =>
    waitFor(() => {
      expect(['success', 'error']).toContain(
        queryClient.getQueryState(flightAwareGuide().queryKey)?.status,
      );
    });
  return { fetch, settled };
}

describe('how to get a key', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says what the Personal plan includes free, as FlightAware has it', () => {
    expect(FREE_USE).toBe(FREE_USE_SAID);
  });

  it('renders the website’s guide: its title and summary, steps, notes and page', async () => {
    const { fetch } = renderGuide(() => Promise.resolve(guideResponse()));
    fireEvent.click(await screen.findByRole('button', { name: 'Show the guide' }));
    expect(screen.getByText('Get a FlightAware key')).toBeVisible();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByRole('heading', { name: /Copy the key into Deplane/u })).toBeVisible();
    expect(
      screen.getByText(
        'AeroAPI charges per call. Tracking one flight usually comes to a few tens of cents.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    // A quiet line under it: the Personal plan's free use.
    expect(screen.getByText(FREE_USE)).toBeVisible();
  });

  it('says one line and links the website’s page when the fetch fails', async () => {
    const { settled } = renderGuide(() => Promise.reject(new TypeError('Failed to fetch')));
    await settled();
    expect(screen.getByText(FALLBACK)).toBeVisible();
    expect(screen.getByText(FREE_USE)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
    expect(screen.queryByRole('button', { name: 'Show the guide' })).toBeNull();
  });

  it.each([
    ['a newer version', () => Response.json({ version: 2, title: 'Newer', steps: [] })],
    ['a 404', () => new Response('Not found', { status: 404 })],
  ])('falls back on %s', async (_, answer) => {
    const { settled } = renderGuide(() => Promise.resolve(answer()));
    await settled();
    expect(screen.getByText(FALLBACK)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show the guide' })).toBeNull();
  });
});
