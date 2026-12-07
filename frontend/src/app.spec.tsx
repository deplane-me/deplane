import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, NOW, operation } from '@/test/backend.ts';
import { flightsBackend } from '@/test/flights-backend.ts';

// The whole app, as the browser gets it, with the network stubbed: what the
// backend would answer to POST /graphql (by the operation's name) and
// GET /api/events (a stream the test writes to). No API key anywhere: this
// backend() lets a request with none in (OPEN_ACCESS=on); sign-in.spec.tsx
// has the server that wants one.

function renderApp(path = '/', server = backend()) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(server.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { server, router };
}

const sidebar = () => screen.getByRole('navigation', { name: 'Deplane Server' });
const tabs = () => screen.getByRole('navigation', { name: 'Pages' });
const asked = (server: ReturnType<typeof backend>, name: string) =>
  server.asked.filter((each) => operation(each.query) === name);

describe('the app', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the shell: the sidebar’s status box and tracked flights, the toolbar, Live', async () => {
    const { server } = renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    // The status box: the app and the Overview's verdict in a word, a link to the Overview.
    const box = await within(sidebar()).findByRole(
      'link',
      { name: 'Deplane Server, All normal' },
      { timeout: 10_000 },
    );
    expect(box).toHaveAttribute('href', '/');
    expect(box).toHaveAttribute(
      'title',
      expect.stringMatching(
        new RegExp(`are all working\\.[^]*\\n\\n${location.host} · 42-abc1234$`, 'u'),
      ),
    );
    expect(within(box).getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/app-icon-64.png',
    );
    expect(await screen.findByText('Live')).toBeInTheDocument();
    // The toolbar: on a phone the app's icon and name over the page's title (CSS hides them from 840px).
    const toolbar = screen.getByRole('banner');
    expect(within(toolbar).getByText('Deplane Server')).toBeInTheDocument();
    expect(within(toolbar).getByRole('heading', { level: 1 })).toHaveTextContent(/^Overview$/u);
    const flight = within(sidebar()).getByRole('link', { name: 'UA 60 SFO → MEL' });
    expect(flight).toHaveAttribute('href', '/flights/UAL60-KSFO-2026-11-27');
    expect(within(sidebar()).getByRole('link', { name: 'Phones 2' })).toBeInTheDocument();
    expect(within(sidebar()).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(sidebar()).getByText('Open on your network')).toBeInTheDocument();
    expect(within(sidebar()).getByText('42-abc1234 · web')).toBeInTheDocument();
    // No key, and the live data source: no X-Flights-Mode.
    expect(server.asked.every((each) => each.mode === undefined)).toBe(true);
    const sent = vi.mocked(fetch).mock.calls.map(([, init]) => JSON.stringify(init?.headers));
    expect(sent.filter((headers) => headers.includes('Authorization'))).toEqual([]);
    expect(server.events.map((each) => each.url)).toContain(
      `${location.origin}/api/events?mode=live`,
    );
    // The first render loads the Overview's code: slow on a busy machine.
  }, 20_000);

  // One page per test: each is a first visit, which loads that page's code
  // (the router splits each route into its own chunk), and on a busy CI
  // runner one page takes a few seconds. All seven in one test took 14-20 s
  // there, against its 20 s, and a timed-out run went on clicking in the next
  // test's page.
  it.each([
    ['Flights 1', 'Flights', '/'],
    ['Spend', 'Spend', '/'],
    ['Activity', 'Activity', '/'],
    ['Phones 2', 'Phones', '/'],
    ['Settings', 'Settings', '/'],
    ['UA 60 SFO → MEL', 'Flight', '/'],
    ['Overview', 'Overview', '/settings'],
  ] as const)('goes to the page from the sidebar’s %s', async (link, title, from) => {
    renderApp(from);
    // The badges (Flights 1, Phones 2) come with their own queries: wait for the link as named.
    const nav = await screen.findByRole('navigation', { name: 'Deplane Server' });
    fireEvent.click(await within(nav).findByRole('link', { name: link }));
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe(`${title} · Deplane Server`);
    });
  });

  it('has the tab bar’s five', async () => {
    renderApp();
    await screen.findByRole('heading', { level: 1, name: 'Overview' });
    expect(
      within(tabs())
        .getAllByRole('link')
        .map((each) => each.textContent),
    ).toEqual(['Overview', 'Flights', 'Spend', 'Phones', 'Settings']);
    fireEvent.click(within(tabs()).getByRole('link', { name: 'Spend' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Spend' })).toBeInTheDocument();
    expect(within(tabs()).getByRole('link', { name: 'Spend' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows the flight’s page by its id', async () => {
    renderApp('/flights/UAL60-KSFO-2026-11-27', flightsBackend().server);
    expect(await screen.findByRole('region', { name: 'UA 60 · SFO → MEL' })).toBeInTheDocument();
    expect(within(sidebar()).getByRole('link', { name: 'UA 60 SFO → MEL' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('asks the data source ?mode= names, and keeps it on every link', async () => {
    const { server, router } = renderApp('/?mode=preview');
    await screen.findByText('UA 60');
    // Keys, the setup and the viewer are the same in every data source: they always ask live.
    const sourced = server.asked.filter(
      (each) => !/^(?:Pair|SetupStatus|Viewer)/u.test(operation(each.query)),
    );
    expect(sourced.map((each) => each.mode)).toEqual(sourced.map(() => 'preview'));
    expect(server.events[0]?.url).toBe(`${location.origin}/api/events?mode=preview`);
    expect(within(sidebar()).getByText('42-abc1234 · web · preview')).toBeInTheDocument();
    fireEvent.click(within(sidebar()).getByRole('link', { name: 'Spend' }));
    await screen.findByRole('heading', { level: 1, name: 'Spend' });
    expect(router.state.location.search).toEqual({ mode: 'preview' });
  });

  it('reads again what the server says changed', async () => {
    const { server } = renderApp();
    await screen.findByText('Live');
    await waitFor(() => {
      expect(asked(server, 'TrackedFlights')).toHaveLength(1);
    });
    const usage = asked(server, 'UsageSummary').length;
    server.flights = [];
    server.events.at(-1)?.send('event: changed\ndata: {"topics":["flights","audit"]}\n\n');
    expect(await within(sidebar()).findByText('None tracked.')).toBeInTheDocument();
    expect(asked(server, 'TrackedFlights')).toHaveLength(2);
    expect(asked(server, 'UsageSummary')).toHaveLength(usage);
  });

  it('says when the server’s updates aren’t reaching it', async () => {
    const server = backend();
    server.eventsRefused = true;
    renderApp('/', server);
    // The toolbar's pill and the Overview's Server card; the verdict, and the
    // sidebar's box saying it, in the tone's colour and outlined.
    expect(await screen.findAllByText('Reconnecting…')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 2, name: 'Reconnecting' })).toBeInTheDocument();
    const box = within(sidebar()).getByRole('link', { name: 'Deplane Server, Reconnecting' });
    expect(box).toHaveClass('border-amber/35');
    expect(within(box).getByText('Reconnecting')).toHaveClass('text-amber');
  });

  it('pairs a phone on Phones: a link, its QR code and countdown, then who paired', async () => {
    const { server } = renderApp('/phones');
    fireEvent.change(await screen.findByLabelText('Device name'), {
      target: { value: ' kitchen ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Make a Pairing Link' }));
    const qr = await screen.findByTitle('Pairing QR code');
    expect(screen.getByText(/^Expires in (10:00|9:5\d)\. It works once\.$/u)).toBeInTheDocument();
    // On a computer, Open in Deplane is a small button after the QR code.
    const open = screen.getByRole('link', { name: 'Open in Deplane' });
    expect(open).toHaveAttribute('href', 'deplane://pair?code=K7QM-3XPD-9T4B');
    expect(qr.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('On this iPhone? Tap to connect.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeInTheDocument();
    // No code to type: it's only inside the link.
    expect(screen.queryByText('K7QM-3XPD-9T4B')).toBeNull();
    expect(asked(server, 'CreatePairing')[0]?.variables).toEqual({ name: 'kitchen' });

    server.redeemed = true;
    expect(
      await screen.findByText('Paired with Dale’s iPhone.', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
  });

  it('on an iPhone, puts Open in Deplane first on Phones, above the QR code', async () => {
    vi.spyOn(globalThis.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1',
    );
    renderApp('/phones');
    fireEvent.click(await screen.findByRole('button', { name: 'Make a Pairing Link' }));
    const open = await screen.findByRole('link', { name: 'Open in Deplane' });
    expect(open.getAttribute('href')).toMatch(/^deplane:\/\/pair\?/u);
    expect(screen.getByText('On this iPhone? Tap to connect.')).toBeInTheDocument();
    const qr = screen.getByTitle('Pairing QR code');
    expect(open.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lists the paired phones on Phones, and unpairs one once asked', async () => {
    const { server } = renderApp('/phones');
    expect(await screen.findByText('old')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unpair old' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Unpair old?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unpair' }));
    await waitFor(() => {
      expect(screen.queryByText('old')).toBeNull();
    });
    expect(asked(server, 'RevokePairedDevice').map((each) => each.variables)).toEqual([
      { keyId: 'k2' },
    ]);
  });

  it('says why a pairing link couldn’t be made', async () => {
    const server = backend();
    server.full = true;
    renderApp('/phones', server);
    fireEvent.click(await screen.findByRole('button', { name: 'Make a Pairing Link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This key already has 5 pairing codes waiting.',
    );
  });

  it('has a page for anything else', async () => {
    renderApp('/no/such/page');
    expect(await screen.findByText('Nothing here.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the Overview' })).toHaveAttribute('href', '/');
  });
});
