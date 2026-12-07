import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { reloadAuth } from '@/api/auth.ts';
import { makeRouter } from '@/router.tsx';
import { backend, NOW } from '@/test/backend.ts';

// Signing in, through the whole app (app.spec.tsx's way, fetch stubbed): with
// OPEN_ACCESS off, the backend's default, a request with no key (or a bad
// one) is a 401, and the page asks for a pairing code or a key instead of
// showing the app; the key it gets is kept in this browser and sent with
// every request after.

function renderApp(server: ReturnType<typeof backend>, path = '/') {
  vi.spyOn(globalThis, 'fetch').mockImplementation(server.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/** The backend with OPEN_ACCESS off: only these keys get in. */
function keyed(...keys: string[]) {
  const server = backend();
  server.keys = keys;
  return server;
}

/** The Authorization headers fetch was given, every request's. */
const sentAuthorization = () =>
  vi
    .mocked(fetch)
    // What api/graphql.ts, live/connection.ts and api/sign-in.ts send: plain objects.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    .mock.calls.map(([, init]) => (init?.headers ?? {}) as Record<string, string>)
    .map((headers) => headers['Authorization']);

const sidebar = () => screen.getByRole('navigation', { name: 'Deplane Server' });

describe('signing in', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    localStorage.clear();
    reloadAuth();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks for a pairing code when the server wants a key, then signs in with it and sends the key', async () => {
    const server = keyed();
    server.codes['K7QM-3XPD-9T4B'] = 'sk_browser';
    renderApp(server);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Deplane Server' })).toBeNull();
    // Where a code comes from: the first start's log, or a new one.
    expect(screen.getByText('docker compose logs deplane')).toBeInTheDocument();
    expect(
      screen.getByText('docker compose exec deplane /nodejs/bin/node dist/cli.js pair'),
    ).toBeInTheDocument();

    // The link as the first start prints it: the code is only inside it.
    fireEvent.change(screen.getByLabelText('Pairing link'), {
      target: { value: ' deplane://pair?code=K7QM-3XPD-9T4B&url=https%3A%2F%2Fx.example ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    // The app, with the key: kept in this browser and sent on every request after.
    expect(
      await within(await screen.findByRole('navigation', { name: 'Deplane Server' })).findByRole(
        'link',
        { name: 'UA 60 SFO → MEL' },
      ),
    ).toBeInTheDocument();
    expect(server.paired).toEqual([
      { code: 'K7QM-3XPD-9T4B', deviceName: 'Web browser', client: 'browser' },
    ]);
    expect(localStorage.getItem('deplane.apiKey')).toBe('sk_browser');
    await waitFor(() => {
      expect(server.events.length).toBeGreaterThan(0);
    });
    // Every request after the redeem (which sends none) has the key.
    const sent = sentAuthorization();
    const afterwards = sent.slice(sent.findLastIndex((each) => each === undefined) + 1);
    expect(afterwards.length).toBeGreaterThan(3);
    expect(new Set(afterwards)).toEqual(new Set(['Bearer sk_browser']));
    expect(within(sidebar()).getByText('42-abc1234 · web')).toBeInTheDocument();
  }, 20_000);

  it('on an iPhone, hands a typed code to the Deplane app instead, with no key in the link', async () => {
    vi.spyOn(globalThis.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
    );
    renderApp(keyed());
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    // Nothing to open until there's a link.
    expect(screen.queryByRole('link', { name: 'Open in Deplane' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Pairing link'), {
      target: { value: ' deplane://pair?code=K7QM-3XPD-9T4B ' },
    });
    expect(screen.getByRole('link', { name: 'Open in Deplane' })).toHaveAttribute(
      'href',
      `deplane://pair?code=K7QM-3XPD-9T4B&url=${encodeURIComponent(globalThis.location.origin)}`,
    );
    // Not for a pasted key.
    fireEvent.click(screen.getByRole('button', { name: 'Paste an API key instead' }));
    expect(screen.queryByRole('link', { name: 'Open in Deplane' })).toBeNull();
  });

  it('offers no Open in Deplane on a computer’s Sign in page', async () => {
    renderApp(keyed());
    fireEvent.change(await screen.findByLabelText('Pairing link'), {
      target: { value: 'deplane://pair?code=K7QM-3XPD-9T4B' },
    });
    expect(screen.queryByRole('link', { name: 'Open in Deplane' })).toBeNull();
  });

  it('says why a code didn’t work: wrong, expired or used; or too many tries', async () => {
    const server = keyed();
    renderApp(server);
    // A bare code still works, as before.
    fireEvent.change(await screen.findByLabelText('Pairing link'), {
      target: { value: 'AAAA-BBBB-CCCC' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByText(/^That code didn’t work/u)).toBeInTheDocument();
    expect(screen.getByLabelText('Pairing link')).toHaveAttribute('aria-invalid', 'true');

    server.pairLimited = true;
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByText(/^Too many wrong codes/u)).toBeInTheDocument();
    expect(localStorage.getItem('deplane.apiKey')).toBeNull();
  });

  it('takes a pasted API key instead, once the server accepts it', async () => {
    const server = keyed('sk_pasted');
    renderApp(server);
    fireEvent.click(await screen.findByRole('button', { name: 'Paste an API key instead' }));
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'sk_wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByText(/^That key wasn’t accepted/u)).toBeInTheDocument();
    // Still the Sign in page: a key that's only being tried isn't this browser's.
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'sk_pasted' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Overview' }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(localStorage.getItem('deplane.apiKey')).toBe('sk_pasted');
  }, 20_000);

  it('signs out from Settings, and back to Sign in', async () => {
    localStorage.setItem('deplane.apiKey', 'sk_browser');
    reloadAuth();
    const server = keyed('sk_browser');
    renderApp(server, '/settings');
    const access = await screen.findByRole('region', { name: 'Access' });
    expect(within(access).getByText('Sign-in needed')).toBeInTheDocument();
    fireEvent.click(await within(access).findByRole('button', { name: 'Sign Out' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem('deplane.apiKey')).toBeNull();
  });

  it('goes back to Sign in when its key stops working (revoked)', async () => {
    localStorage.setItem('deplane.apiKey', 'sk_revoked');
    reloadAuth();
    renderApp(keyed());
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(sentAuthorization()).toContain('Bearer sk_revoked');
    expect(localStorage.getItem('deplane.apiKey')).toBeNull();
  });

  it('needs no sign-in with open access, and offers no Sign Out without a key', async () => {
    renderApp(backend(), '/settings');
    const access = await screen.findByRole('region', { name: 'Access' });
    expect(await within(access).findByText('No sign-in')).toBeInTheDocument();
    expect(within(access).queryByRole('button', { name: 'Sign Out' })).toBeNull();
    expect(sentAuthorization().filter((each) => each !== undefined)).toEqual([]);
  });
});
