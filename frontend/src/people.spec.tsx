import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { type backend, NOW, operation } from '@/test/backend.ts';
import { INVITE_LINK, INVITE_SHARE_URL, peopleBackend } from '@/test/people-backend.ts';

// People through the whole app, fetch stubbed (test/people-backend.ts):
// inviting a friend, the invites and shares with who joined, the members
// with Remove, the friends' settings, and live updates on the `phones` topic.

function renderApp(path: string, stub = peopleBackend().stub) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return stub;
}

const asked = (stub: ReturnType<typeof backend>, name: string) =>
  stub.asked.filter((each) => operation(each.query) === name);

describe('People', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is in the sidebar, and in Settings for a phone', async () => {
    renderApp('/settings');
    const sidebar = await screen.findByRole('navigation', { name: 'Deplane Server' });
    expect(await within(sidebar).findByRole('link', { name: 'People' })).toHaveAttribute(
      'href',
      '/people',
    );
    expect(
      await screen.findByRole('link', { name: 'Invite friends, and see who’s on this server' }),
    ).toHaveAttribute('href', '/people');
  });

  it('invites a friend: the link to send, its QR code and Open in Deplane', async () => {
    const stub = renderApp('/people');
    const invite = await screen.findByRole('region', { name: 'Invite a friend' });
    expect(invite).toHaveTextContent(
      'Your friend gets their own account and flights on this server. The link works once, for 7 days.',
    );
    fireEvent.change(within(invite).getByLabelText('Their name'), { target: { value: ' Kim ' } });
    fireEvent.click(within(invite).getByRole('button', { name: 'Make an Invite Link' }));
    expect(await within(invite).findByText(INVITE_SHARE_URL)).toBeInTheDocument();
    expect(asked(stub, 'CreateInvite')[0]?.variables).toEqual({ name: 'Kim' });
    expect(within(invite).getByTitle('Invite QR code')).toBeInTheDocument();
    expect(within(invite).getByRole('link', { name: 'Open in Deplane' })).toHaveAttribute(
      'href',
      INVITE_LINK,
    );
    // The list is read again: the new invite shows there.
    await waitFor(() => {
      expect(asked(stub, 'Invites').length).toBeGreaterThan(1);
    });
  });

  it('copies the link to send', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderApp('/people');
    const invite = await screen.findByRole('region', { name: 'Invite a friend' });
    fireEvent.click(within(invite).getByRole('button', { name: 'Make an Invite Link' }));
    fireEvent.click(await within(invite).findByRole('button', { name: 'Copy Link' }));
    expect(await within(invite).findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(INVITE_SHARE_URL);
  });

  it('lists the invites and shares, who joined from each, and revokes an open one', async () => {
    const stub = renderApp('/people');
    const list = await screen.findByRole('region', { name: 'Invites and shares' });
    expect(await within(list).findByText('Invite for Kim')).toBeInTheDocument();
    expect(within(list).getByText('No one yet')).toBeInTheDocument();
    expect(within(list).getByText('UAL60 from KSFO, Nov 27, shared by Sam')).toBeInTheDocument();
    expect(within(list).getByText('Alex joined Nov 27')).toBeInTheDocument();
    expect(within(list).getByText(/Open until Nov 29 · 9 of 10 left/u)).toBeInTheDocument();
    expect(within(list).getByText('Sam joined Nov 25')).toBeInTheDocument();
    expect(within(list).getByText('Used')).toBeInTheDocument();
    // Open ones have Revoke; a used one doesn't.
    expect(within(list).getAllByRole('button', { name: /^Revoke /u })).toHaveLength(2);
    expect(within(list).queryByRole('button', { name: 'Revoke Invite for Sam' })).toBeNull();

    fireEvent.click(within(list).getByRole('button', { name: 'Revoke Invite for Kim' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Revoke this invite?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => {
      expect(asked(stub, 'RevokeInvite')[0]?.variables).toEqual({ id: 'i-open' });
    });
    expect(await within(list).findByText(/^Revoked/u)).toBeInTheDocument();
    expect(within(list).getAllByRole('button', { name: /^Revoke /u })).toHaveLength(1);
  });

  it('lists the members, and removes one after saying what that does', async () => {
    const stub = renderApp('/people');
    const members = await screen.findByRole('region', { name: 'Members' });
    expect(await within(members).findByText('Owner · 2 devices')).toBeInTheDocument();
    expect(within(members).getByText('Joined Nov 25 · 1 device')).toBeInTheDocument();
    expect(within(members).getByText('Removed Nov 26')).toBeInTheDocument();
    // Only Sam has Remove: not the owner, not Jo, removed already.
    expect(within(members).getAllByRole('button')).toHaveLength(1);

    fireEvent.click(within(members).getByRole('button', { name: 'Remove Sam' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove Sam?' });
    expect(dialog).toHaveTextContent('Their keys are revoked at once');
    expect(dialog).toHaveTextContent('their saved and followed flights');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(asked(stub, 'RemoveUser')[0]?.variables).toEqual({ id: 'u-sam' });
    });
    await waitFor(() => {
      expect(within(members).queryAllByRole('button')).toHaveLength(0);
    });
  });

  it('says why a member couldn’t be removed', async () => {
    const { stub, state } = peopleBackend();
    state.removeRefused = 'This member is already gone.';
    renderApp('/people', stub);
    const members = await screen.findByRole('region', { name: 'Members' });
    fireEvent.click(await within(members).findByRole('button', { name: 'Remove Sam' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove Sam?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This member is already gone.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
  });

  it('changes the friends’ settings: sharing at once, the limit when it’s left', async () => {
    const stub = renderApp('/people');
    const friends = await screen.findByRole('region', { name: 'Friends' });
    const toggle = await within(friends).findByRole('switch', {
      name: 'Friends can share their flights',
    });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(asked(stub, 'SetFriendSettings')[0]?.variables).toEqual({
        input: { friendsCanShare: false },
      });
    });
    expect(await within(friends).findByText('Saved.')).toBeInTheDocument();

    const limit = within(friends).getByLabelText('New accounts per flight share');
    expect(limit).toHaveValue('10');
    fireEvent.change(limit, { target: { value: '0' } });
    fireEvent.blur(limit);
    expect(await within(friends).findByText('A whole number from 1 to 100.')).toBeInTheDocument();
    expect(asked(stub, 'SetFriendSettings')).toHaveLength(1);
    fireEvent.change(limit, { target: { value: '25' } });
    fireEvent.submit(limit);
    await waitFor(() => {
      expect(asked(stub, 'SetFriendSettings')[1]?.variables).toEqual({
        input: { shareMaxUses: 25 },
      });
    });

    // A member's monthly budget: empty is an equal share.
    const budget = within(friends).getByLabelText('Monthly budget per member ($)');
    expect(budget).toHaveValue('');
    fireEvent.change(budget, { target: { value: '2.5' } });
    fireEvent.blur(budget);
    await waitFor(() => {
      expect(asked(stub, 'SetFriendSettings')[2]?.variables).toEqual({
        input: { memberMonthlyCapUsd: 2.5 },
      });
    });
  });

  it('shows a friend who joins at once: the phones topic', async () => {
    const { stub, join } = peopleBackend();
    renderApp('/people', stub);
    const members = await screen.findByRole('region', { name: 'Members' });
    expect(await within(members).findByText('Sam')).toBeInTheDocument();
    await waitFor(() => {
      expect(stub.events.length).toBeGreaterThan(0);
    });
    join('Kim');
    stub.events.at(-1)?.send('event: changed\ndata: {"topics":["phones"]}\n\n');
    expect(await within(members).findByText('Kim')).toBeInTheDocument();
  });
});

describe('People, where this browser can’t manage the server', () => {
  it('says so, and asks nothing', async () => {
    const { stub } = peopleBackend();
    stub.canManageServer = false;
    renderApp('/people', stub);
    expect(
      await screen.findByText('Only this server’s admin sees who’s on it.'),
    ).toBeInTheDocument();
    const sidebar = screen.getByRole('navigation', { name: 'Deplane Server' });
    expect(within(sidebar).queryByRole('link', { name: 'People' })).toBeNull();
    expect(
      ['People', 'Invites', 'FriendSettings'].filter((name) => asked(stub, name).length > 0),
    ).toEqual([]);
  });
});
