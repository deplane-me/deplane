import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, NOW, ONLY_ADMIN, operation } from '@/test/backend.ts';

// What the web UI shows where the server says this browser can't manage it
// (viewer.canManageServer false: a Preview Server, which answers FORBIDDEN to
// every admin field; a member, a friend the owner invited, refused all but
// their own flights and devices): no build, no spend, no activity, and none
// of their queries sent. Through the whole app, fetch stubbed (test/backend.ts).

/** The admin queries: the server's info, the spend, the paired devices, the audit trail. */
const ADMIN = ['Server', 'UsageSummary', 'SpendDetail', 'PairedDevices', 'OverviewActivity'];

/** What a member may ask (test/backend.ts answers the rest FORBIDDEN, as the backend does). */
const A_MEMBERS = [
  'Viewer',
  'TrackedFlights',
  'OverviewFlights',
  'FlightList',
  'FlightDetail',
  'FlightCalls',
  'CreatePairing',
  'PairingStatus',
];

function renderApp(path: string, canManageServer: boolean, role: 'OWNER' | 'MEMBER' = 'OWNER') {
  const server = backend();
  server.canManageServer = canManageServer;
  server.role = role;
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
const names = (server: ReturnType<typeof backend>) =>
  new Set(server.asked.map((each) => operation(each.query)));
/** What a member's session asked that the backend would refuse them. */
const refused = (server: ReturnType<typeof backend>) =>
  [...names(server)].filter((name) => !A_MEMBERS.includes(name));
const linkNames = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole('link')
    .map((each) => each.textContent);

describe('a server this browser can’t manage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides the build, the spend and the activity, and never asks for them', async () => {
    const { server } = renderApp('/', false);
    expect(await screen.findByText('UA 60')).toBeInTheDocument();
    expect(await screen.findByText('Running')).toBeInTheDocument();
    // The sidebar: no Spend, no Activity, no footer; the status box without the build.
    expect(within(sidebar()).queryByRole('link', { name: 'Activity' })).toBeNull();
    expect(within(sidebar()).queryByRole('link', { name: 'Spend' })).toBeNull();
    expect(within(sidebar()).queryByText('Open on your network')).toBeNull();
    expect(within(sidebar()).queryByText(/ · web$/u)).toBeNull();
    const box = within(sidebar()).getByRole('link', { name: /^Deplane Server,/u });
    expect(box.getAttribute('title')).not.toContain('42-abc1234');
    expect(linkNames(tabs())).toEqual(['Overview', 'Flights', 'Phones', 'Settings']);
    // The Overview: no spend panel, no polls card, no LATELY.
    expect(screen.queryByRole('link', { name: 'Spend & caps →' })).toBeNull();
    expect(screen.queryByText('Polls today')).toBeNull();
    expect(screen.queryByText('Lately')).toBeNull();
    expect(names(server)).toContain('Viewer');
    expect(ADMIN.filter((name) => names(server).has(name))).toEqual([]);
  }, 20_000);

  it('says Activity isn’t shared, and doesn’t ask the audit trail', async () => {
    const { server } = renderApp('/activity', false);
    expect(await screen.findByText('This server doesn’t share what it does.')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect([...ADMIN, 'AuditFeed'].filter((name) => names(server).has(name))).toEqual([]);
  });
});

describe('a member: a friend the owner invited', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sees their own flights, no admin anywhere, and nothing refused', async () => {
    const { server, router } = renderApp('/', true, 'MEMBER');
    expect(await screen.findByText('UA 60')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(within(sidebar()).queryByRole('link', { name: 'Activity' })).toBeNull();
    expect(within(sidebar()).queryByRole('link', { name: 'Spend' })).toBeNull();
    expect(within(sidebar()).queryByRole('link', { name: 'People' })).toBeNull();
    expect(within(sidebar()).queryByText('Open on your network')).toBeNull();
    // The status box says the server's there, never "Checking…" for what a member isn't told.
    expect(
      await within(sidebar()).findByRole('link', { name: 'Deplane Server, Connected' }),
    ).toBeInTheDocument();
    expect(linkNames(tabs())).toEqual(['Overview', 'Flights', 'Phones', 'Settings']);
    // The Overview: their flights; no cards about the server, no spend, no setup.
    expect(screen.queryByRole('region', { name: 'At a glance' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Spend & caps →' })).toBeNull();
    expect(screen.queryByText('Lately')).toBeNull();

    // Settings: the theme, and who they're signed in as.
    await router.navigate({ to: '/settings' });
    expect(await screen.findByRole('radio', { name: 'Light' })).toBeInTheDocument();
    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Spend caps' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Server' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'People' })).toBeNull();

    // Phones: another phone of their own, and no one's keys.
    await router.navigate({ to: '/phones' });
    expect(
      await screen.findByRole('region', { name: 'Pair another phone of yours' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Paired phones' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'API keys · not phones' })).toBeNull();

    // The admin's pages, reached by their address, say they aren't shared.
    await router.navigate({ to: '/people' });
    expect(
      await screen.findByText('Only this server’s admin sees who’s on it.'),
    ).toBeInTheDocument();
    await router.navigate({ to: '/spend' });
    expect(
      await screen.findByText('This server doesn’t share what it spends.'),
    ).toBeInTheDocument();
    await router.navigate({ to: '/activity' });
    expect(await screen.findByText('This server doesn’t share what it does.')).toBeInTheDocument();

    expect(screen.queryByText(ONLY_ADMIN)).toBeNull();
    expect(refused(server)).toEqual([]);
    expect(names(server)).not.toContain('SetupStatus');
  }, 30_000);
});

describe('a server this browser manages', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the build, the spend and the activity as before', async () => {
    const { server } = renderApp('/', true);
    expect(await screen.findByText('UA 60')).toBeInTheDocument();
    expect(await within(sidebar()).findByText('42-abc1234 · web')).toBeInTheDocument();
    expect(within(sidebar()).getByRole('link', { name: 'Activity' })).toBeInTheDocument();
    expect(within(sidebar()).getByRole('link', { name: 'Spend' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Spend & caps →' })).toBeInTheDocument();
    expect(screen.getByText('Polls today')).toBeInTheDocument();
    expect(linkNames(tabs())).toEqual(['Overview', 'Flights', 'Spend', 'Phones', 'Settings']);
    await waitFor(() => {
      expect(ADMIN.filter((name) => names(server).has(name))).toEqual(ADMIN);
    });
  }, 20_000);

  it('shows the Activity feed and asks the audit trail', async () => {
    const { server } = renderApp('/activity', true);
    expect(await screen.findByText('Polling')).toBeInTheDocument();
    await waitFor(() => {
      expect(names(server)).toContain('AuditFeed');
    });
    expect(screen.queryByText('This server doesn’t share what it does.')).toBeNull();
  });
});
