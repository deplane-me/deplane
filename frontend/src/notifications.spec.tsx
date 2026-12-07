import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, operation } from '@/test/backend.ts';

// Settings' Notifications card through the whole app, with the network
// stubbed (test/backend.ts) and pushSettings answered as each test says.

const OURS = {
  mode: 'RELAY',
  topic: 'me.deplane.app',
  relayUrl: 'https://relay.deplane.me',
  ours: true,
  relay: {
    reachable: true,
    servesTopic: true,
    topics: ['me.deplane.app'],
    version: '7-abc1234',
    error: null,
  },
  notifiableDevices: 1,
};

function renderSettings(pushSettings: unknown, tests: unknown = []) {
  const stub = backend();
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) =>
    operation(asked.query) === 'PushSettings'
      ? { data: { pushSettings } }
      : operation(asked.query) === 'SendTestNotifications'
        ? { data: { sendTestNotifications: tests } }
        : fallback(asked);
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: ['/settings'] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return screen.findByRole('region', { name: 'Notifications' });
}

describe('Settings’ Notifications', () => {
  it('says pushes go through our relay, that it keeps nothing, and that it answers', async () => {
    const card = await renderSettings(OURS);
    expect(await within(card).findByText('Deplane push relay (ours)')).toBeInTheDocument();
    expect(within(card).getByText('https://relay.deplane.me')).toBeInTheDocument();
    expect(within(card).getByText('me.deplane.app')).toBeInTheDocument();
    expect(within(card).getByText('Reachable · 7-abc1234')).toBeInTheDocument();
    expect(
      within(card).getByText(
        /The App Store Deplane app only receives notifications sent through our relay\. Nothing but the notification passes through it; it keeps nothing\. Set by the server’s environment: with nothing set, our relay\. PUSH=off turns pushes off/u,
      ),
    ).toBeInTheDocument();
    // Read-only: nothing to change here, only a test to send.
    expect(within(card).queryByRole('textbox')).toBeNull();
    expect(
      within(card)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['Send a Test']);
  });

  it('says when your own relay can’t be reached', async () => {
    const card = await renderSettings({
      ...OURS,
      topic: 'com.example.mine',
      relayUrl: 'http://relay.home:8080',
      ours: false,
      relay: {
        ...OURS.relay,
        reachable: false,
        servesTopic: false,
        topics: [],
        version: null,
        error: 'connect ECONNREFUSED',
      },
    });
    expect(await within(card).findByText('Your own relay')).toBeInTheDocument();
    expect(within(card).getByText('Not reachable (connect ECONNREFUSED)')).toBeInTheDocument();
    expect(
      within(card).getByText(
        /Apple only delivers to an app from the key of the team that signed it/u,
      ),
    ).toBeInTheDocument();
  });

  it('says when pushes are off', async () => {
    const card = await renderSettings({
      mode: 'OFF',
      topic: 'me.deplane.app',
      relayUrl: null,
      ours: false,
      relay: null,
    });
    expect(await within(card).findByText('Off')).toBeInTheDocument();
    expect(
      within(card).getByText(/No notifications or Live Activity updates\./u),
    ).toBeInTheDocument();
    expect(within(card).queryByText('me.deplane.app')).toBeNull();
    expect(within(card).getByText('Pushes are off.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Send a Test' })).toBeDisabled();
  });

  it('sends a test to every phone and says how each went, then waits a moment', async () => {
    const card = await renderSettings({ ...OURS, notifiableDevices: 2 }, [
      { deviceId: '1', name: 'Dale’s iPhone', sent: true, reason: null },
      { deviceId: '2', name: 'Dale’s iPad', sent: false, reason: 'BadDeviceToken' },
    ]);
    expect(
      await within(card).findByText('Sends a test notification to 2 phones.'),
    ).toBeInTheDocument();
    const button = within(card).getByRole('button', { name: 'Send a Test' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(
      await within(card).findByText('Sent to Dale’s iPhone · Dale’s iPad: BadDeviceToken'),
    ).toBeInTheDocument();
    // The relay limits its tests: not straight away again.
    expect(within(card).getByRole('button', { name: 'Send a Test' })).toBeDisabled();
  });

  it('can’t send a test when the relay doesn’t answer or no phone has notifications on', async () => {
    const card = await renderSettings({
      ...OURS,
      relay: { ...OURS.relay, reachable: false, error: 'timeout' },
    });
    expect(await within(card).findByText('The relay isn’t reachable.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Send a Test' })).toBeDisabled();
  });

  it('can’t send a test with no phones', async () => {
    const card = await renderSettings({ ...OURS, notifiableDevices: 0 });
    expect(await within(card).findByText('No phones with notifications on.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Send a Test' })).toBeDisabled();
  });
});
