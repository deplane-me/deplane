import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { SetupStatus } from '@/model/setup.ts';
import { makeRouter } from '@/router.tsx';
import { backend, NOW, operation } from '@/test/backend.ts';

// Preview flights through the whole app (fetch stubbed, test/backend.ts):
// said once, in the sidebar's card; the toolbar's pill, the flights and the
// nav as they are for real flights; the setup steps with the guide folded.

const fresh: SetupStatus = { previewOnly: false, keySet: false, phonesPaired: 0, liveFlights: 0 };

function renderApp(path: string, setup: SetupStatus, { guideOffline = false } = {}) {
  const stub = backend();
  stub.guideOffline = guideOffline;
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) => {
    const name = operation(asked.query);
    if (name === 'SetupStatus') {
      return { data: { setupStatus: setup } };
    }
    // Saving a key, as the backend does: setupStatus says so from then on.
    if (name === 'SetFlightAwareKey') {
      setup.keySet = true;
      return { data: { setFlightAwareKey: { keyHint: '…8Q2c' } } };
    }
    if (name === 'FlightAwareSettings') {
      return {
        data: {
          flightAwareSettings: {
            keySet: setup.keySet,
            keyHint: null,
            keySource: null,
            environmentKeySet: false,
          },
          serverInfo: { flightData: { madeUp: true } },
        },
      };
    }
    return fallback(asked);
  };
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

const sidebar = () => screen.findByRole('navigation', { name: 'Deplane Server' });

describe('preview flights, said once', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says preview in the sidebar’s card only, with a link to the key', async () => {
    renderApp('/', fresh);
    const card = await within(await sidebar()).findByRole('region', { name: 'Preview flights' });
    expect(card).toHaveTextContent(
      'Made up, so you can look around. Add a FlightAware key for real ones.',
    );
    expect(within(card).getByRole('link', { name: 'Add a FlightAware key' })).toHaveAttribute(
      'href',
      '/#setup-key',
    );
    // The status box stays above it; no badges, no tags, the pill as it is.
    expect(
      await within(await sidebar()).findByRole('link', { name: /^Deplane Server,/u }),
    ).toBeInTheDocument();
    expect(within(await sidebar()).getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(
      await within(await sidebar()).findByRole('link', { name: 'Phones 2' }),
    ).toBeInTheDocument();
    expect(within(await sidebar()).getByText('Open on your network')).toBeInTheDocument();
    expect(screen.queryByText(/^PREVIEW$/iu)).toBeNull();
    expect(screen.queryByText('Preview', { exact: true })).toBeNull();
  });

  it('leads the Overview with the steps, the guide folded under the key field', async () => {
    renderApp('/', fresh);
    expect(
      await screen.findByRole('heading', { name: 'Two steps to track real flights' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('AeroAPI key')).toHaveAttribute('placeholder', 'Paste your key');
    // The guide is the website's (guide.json), its title and summary on the folded line.
    const show = await screen.findByRole('button', { name: 'Show the guide' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/about 10 minutes\.$/u)).toHaveTextContent(
      /^Get a FlightAware key: Real flight data comes from FlightAware's AeroAPI/u,
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://deplane.me/flightaware/guide.json',
      expect.objectContaining({ credentials: 'omit' }),
    );
    expect(screen.queryByRole('heading', { name: /Create a FlightAware account/u })).toBeNull();
    fireEvent.click(show);
    expect(screen.getByRole('button', { name: 'Hide the guide' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(
      screen.getByRole('heading', { name: /Create a FlightAware account/u }),
    ).toBeInTheDocument();
    // Each step links to FlightAware's page for it, in a new tab.
    expect(screen.getByRole('link', { name: /Open sign-up/u })).toHaveAttribute(
      'href',
      'https://www.flightaware.com/account/join/',
    );
    expect(screen.getByRole('link', { name: /Open API Keys/u })).toHaveAttribute(
      'target',
      '_blank',
    );
    // The screenshots are the website's, by their absolute URLs; until one
    // loads (or when it doesn't), its dashed box, never a broken image.
    expect(screen.getByAltText("FlightAware's sign-up form")).toHaveAttribute(
      'src',
      'https://deplane.me/flightaware/1-account.png',
    );
    expect(screen.getByText("FlightAware's sign-up form")).toBeVisible();
    expect(screen.queryByRole('img', { name: "FlightAware's sign-up form" })).toBeNull();
    // Its notes, and the whole page on the website.
    expect(
      screen.getByText('Without a key, Deplane shows made-up Preview flights, free.'),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
    expect(
      screen.getByText('Works now, with the made-up flights. They turn real once the key is in.'),
    ).toBeInTheDocument();
    const cards = screen.getByRole('region', { name: 'At a glance' });
    expect(within(cards).getByText('Made up')).toBeInTheDocument();
    expect(within(cards).getByText('No key yet · $0')).toBeInTheDocument();
  });

  it('says one line and links the website’s guide when it can’t be read (offline)', async () => {
    renderApp('/', fresh, { guideOffline: true });
    expect(
      await screen.findByRole('heading', { name: 'Add your FlightAware key' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'A FlightAware key gives you real flights: about 10 minutes on FlightAware’s site.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'https://deplane.me/flightaware/guide.json',
        expect.anything(),
      );
    });
    // Nothing to unfold, and no steps of the app's own.
    expect(screen.queryByRole('button', { name: 'Show the guide' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Create a FlightAware account/u })).toBeNull();
  });

  it('pairs the iPhone in step 2 by QR code, or by Open in Deplane beside Copy Link', async () => {
    renderApp('/', { ...fresh, keySet: true });
    const open = await screen.findByRole('link', { name: 'Open in Deplane' });
    expect(open).toHaveAttribute('href', 'deplane://pair?code=K7QM-3XPD-9T4B');
    const qr = screen.getByTitle('Pairing QR code');
    expect(qr.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeInTheDocument();
    expect(screen.queryByText('On this iPhone? Tap to connect.')).toBeNull();
  });

  it('on a phone-sized screen, puts step 2’s Open in Deplane first, above the QR code', async () => {
    // jsdom has no matchMedia: a stand-in with what the hook reads.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 640px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderApp('/', { ...fresh, keySet: true });
    const open = await screen.findByRole('link', { name: 'Open in Deplane' });
    expect(open.getAttribute('href')).toMatch(/^deplane:\/\/pair\?/u);
    expect(screen.getByText('On this iPhone? Tap to connect.')).toBeInTheDocument();
    const qr = screen.getByTitle('Pairing QR code');
    expect(open.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeInTheDocument();
  });

  it('keeps Settings’ guide folded too, with “Not set” in grey', async () => {
    renderApp('/settings', fresh);
    expect(await screen.findByText('Not set')).toHaveClass('text-dim');
    expect(await screen.findByRole('button', { name: 'Show the guide' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    // On Settings the card's link is to the field right here.
    const card = within(await sidebar()).getByRole('region', { name: 'Preview flights' });
    expect(within(card).getByRole('link', { name: 'Add a FlightAware key' })).toHaveAttribute(
      'href',
      '/settings',
    );
  });

  it('turns the card red when the key goes with real flights saved', async () => {
    renderApp('/', { ...fresh, phonesPaired: 1, liveFlights: 2 });
    const card = await within(await sidebar()).findByRole('region', { name: 'No FlightAware key' });
    expect(card).toHaveClass('border-red/45');
    expect(card).toHaveTextContent('Your real flights stopped updating. Add a key.');
    expect(within(card).getByRole('link', { name: 'Add a key' })).toHaveAttribute(
      'href',
      '/#setup-key',
    );
  });

  it('leads the Overview with the key step again once the key is removed, above the real flights, until a key is saved', async () => {
    renderApp('/', { ...fresh, phonesPaired: 1, liveFlights: 2 });
    expect(
      await screen.findByRole('heading', {
        name: 'Add a FlightAware key to start real flights again',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'There’s no FlightAware key, so your 2 real flights stopped updating. Save a key and they pick up where they left off.',
      ),
    ).toBeInTheDocument();
    // The same key field and guide as a fresh server's.
    const field = screen.getByLabelText('AeroAPI key');
    expect(await screen.findByRole('button', { name: 'Show the guide' })).toBeInTheDocument();
    // The real flights stay, below.
    expect(await screen.findAllByText('Tracked flights')).not.toHaveLength(0);

    fireEvent.change(field, { target: { value: 'a-new-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and Test' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('AeroAPI key')).toBeNull();
    });
    expect(screen.queryByRole('heading', { name: /FlightAware key/u })).toBeNull();
  });

  it('calls a Preview Server all normal, says what it is in the card, and invites a phone', async () => {
    renderApp('/', { ...fresh, previewOnly: true, phonesPaired: 41 });
    const card = await within(await sidebar()).findByRole('region', { name: 'Preview Server' });
    expect(card).toHaveClass('border-amber/45');
    expect(within(card).queryByRole('link')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'All normal' })).toBeInTheDocument();
    expect(screen.getByText('This server never uses FlightAware')).toBeInTheDocument();
    const invite = screen.getByRole('region', { name: 'Try it on your iPhone' });
    expect(within(invite).queryByRole('button', { name: 'Run Your Own' })).toBeNull();
    expect(within(await sidebar()).getByRole('link', { name: 'Phones 41' })).toBeInTheDocument();
    expect(within(await sidebar()).queryByRole('link', { name: 'Spend' })).toBeNull();
  });

  it('on a Preview Server, offers the app, which opens there by itself, and never makes a pairing link', async () => {
    const { stub, router } = renderApp('/', { ...fresh, previewOnly: true, phonesPaired: 41 });
    const invite = await screen.findByRole('region', { name: 'Try it on your iPhone' });
    expect(invite).toHaveTextContent(
      'Deplane opens on this demo by itself the first time you launch it.',
    );
    // The App Store's link (a placeholder until there's a listing); no pairing, no Open in Deplane.
    expect(
      within(invite).getByRole('link', { name: 'Get Deplane on the App Store' }),
    ).toHaveAttribute('href', '#');
    expect(within(invite).queryByRole('button', { name: 'Show Pairing Link' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open in Deplane' })).toBeNull();

    // Phones says the same in place of making a link, and counts the phones.
    await router.navigate({ to: '/phones' });
    const phones = await screen.findByRole('region', { name: 'Try it on your iPhone' });
    expect(phones).toHaveTextContent(
      'Deplane opens on this demo by itself the first time you launch it.',
    );
    expect(screen.queryByRole('button', { name: 'Make a Pairing Link' })).toBeNull();
    expect(await screen.findByRole('region', { name: 'Paired phones' })).toHaveTextContent('41');
    expect(stub.asked.map((each) => operation(each.query))).not.toContain('CreatePairing');
  });
});
