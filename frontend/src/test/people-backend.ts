import { type Asked, backend, NOW, operation } from './backend.ts';

// The backend for People (people.spec.tsx): backend()'s, with the owner's
// people, invites and shares, and friends' settings answered beside it, and
// what the page does to them kept.

const at = (days: number) => new Date(NOW + days * 86_400_000).toISOString();

export const INVITE_LINK =
  'deplane://pair?code=K7QM-3XPD-9T4B&invite=1&url=https%3A%2F%2Fdeplane.example.com';
export const INVITE_SHARE_URL =
  'https://deplane.me/join#code=K7QM-3XPD-9T4B&invite=1&url=https%3A%2F%2Fdeplane.example.com';

const member = (id: string, name: string, joined: number, removed: number | null = null) => ({
  id,
  name,
  role: 'MEMBER',
  createdAt: at(joined),
  removedAt: removed === null ? null : at(removed),
  deviceCount: removed === null ? 1 : 0,
});

const OPEN = {
  id: 'i-open',
  kind: 'INVITE',
  name: 'Kim' as string | null,
  flightId: null as string | null,
  createdBy: { name: 'Owner' },
  createdAt: at(-1),
  expiresAt: at(6),
  revokedAt: null as string | null,
  maxUses: 1,
  uses: 0,
  open: true,
  redemptions: [] as { user: { name: string }; redeemedAt: string; newUser: boolean }[],
};

/** The owner, Sam (a member), Jo (removed); an open invite, Sam's share, Sam's used invite. */
export function peopleBackend() {
  const stub = backend();
  let users = [
    {
      id: 'u-owner',
      name: 'Owner',
      role: 'OWNER',
      createdAt: at(-30),
      removedAt: null,
      deviceCount: 2,
    },
    member('u-sam', 'Sam', -3),
    member('u-jo', 'Jo', -9, -2),
  ];
  let invites = [
    OPEN,
    {
      ...OPEN,
      id: 'i-share',
      kind: 'SHARE',
      name: null,
      flightId: 'UAL60-KSFO-2026-11-27',
      createdBy: { name: 'Sam' },
      createdAt: at(-2),
      expiresAt: at(1),
      maxUses: 10,
      uses: 1,
      redemptions: [{ user: { name: 'Alex' }, redeemedAt: at(-1), newUser: true }],
    },
    {
      ...OPEN,
      id: 'i-used',
      name: 'Sam',
      createdAt: at(-4),
      expiresAt: at(3),
      uses: 1,
      open: false,
      redemptions: [{ user: { name: 'Sam' }, redeemedAt: at(-3), newUser: true }],
    },
  ];
  const settings = { friendsCanShare: true, shareMaxUses: 10, memberMonthlyCapUsd: null };
  const state = {
    /** removeUser answers this error instead. */
    removeRefused: null as string | null,
  };
  const removeUser = ({ variables }: Asked) => {
    users = users.map((each) =>
      each.id === variables?.['id'] ? { ...each, removedAt: at(0), deviceCount: 0 } : each,
    );
    return { data: { removeUser: true } };
  };
  const answers: Record<string, (asked: Asked) => unknown> = {
    People: () => ({ data: { users } }),
    Invites: () => ({ data: { invites } }),
    FriendSettings: () => ({ data: { friendSettings: settings } }),
    CreateInvite: () => ({
      data: {
        createInvite: {
          id: 'i-new',
          code: 'K7QM-3XPD-9T4B',
          link: INVITE_LINK,
          shareUrl: INVITE_SHARE_URL,
          expiresAt: at(7),
        },
      },
    }),
    RevokeInvite: ({ variables }) => {
      invites = invites.map((each) =>
        each.id === variables?.['id'] ? { ...each, open: false, revokedAt: at(0) } : each,
      );
      return { data: { revokeInvite: true } };
    },
    RemoveUser: (asked) =>
      state.removeRefused === null
        ? removeUser(asked)
        : { data: null, errors: [{ message: state.removeRefused }] },
    SetFriendSettings: ({ variables }) => {
      Object.assign(settings, variables?.['input']);
      return { data: { setFriendSettings: settings } };
    },
  };
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) => {
    const answer = answers[operation(asked.query)];
    if (answer === undefined) {
      return fallback(asked);
    }
    stub.asked.push(asked);
    return answer(asked);
  };
  return {
    stub,
    state,
    /** A friend joins: a new member. */
    join: (name: string) => {
      users = [...users, member(`u-${name}`, name, 0)];
    },
  };
}
