import { type SQL, sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { runUsersCommand } from '../src/users/cli.js';
import { atClock, startApp, type TestApp } from './support/app.js';
import { type Member, member } from './support/members.js';

// `cli users` (src/users/cli.ts, docs/server.md "Who owns this server"): who
// owns the server, fixed from the command line. The case it's for: the
// owner's phone joined the server as a member (it redeemed the owner's own
// invite), so the app hides what's the owner's. `make-owner` swaps the
// roles, keeping one owner; `--merge` folds the member into the owner. A
// change without --yes writes nothing.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const UA60 = 'UAL60-KSFO-2026-11-27';
const AA100 = 'AAL100-KJFK-2026-11-27';
const UA2012 = 'UAL2012-KEWR-2026-11-27';
const ADD = 'mutation($id: ID!) { addFlight(id: $id) { id } }';
const SHARE_WITH =
  'mutation($id: ID!, $users: [ID!]!) { shareFlightWith(flightId: $id, userIds: $users) { name } }';
const VIEWER = '{ viewer { userId name role canManageServer } }';
const MINE = '{ myFlights { flights { id } } }';
const FRIENDS = '{ friendsFlights { flight { id } sharedBy { name } } }';

interface Viewer {
  viewer: { userId: string; name: string; role: string; canManageServer: boolean };
}

/** The ids of the flights a key's myFlights lists, sorted. */
const ids = async (gql: Member['gql']) =>
  (await gql<{ myFlights: { flights: { id: string }[] } }>(MINE)).data.myFlights.flights
    .map((flight) => flight.id)
    .toSorted();

describe('cli users (e2e)', () => {
  let t: TestApp;
  let phone: Member;
  let out: string[];
  let err: string[];

  beforeEach(async () => {
    t = await startApp();
    // The owner's phone, a member by mistake, and someone else.
    phone = await member(t, 'Dale');
    out = [];
    err = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      out.push(line);
    });
    vi.spyOn(console, 'error').mockImplementation((line: string) => {
      err.push(line);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await t.close();
  });

  const cli = (...args: string[]) => atClock(t.clock, () => runUsersCommand(args));
  const rows = async (query: SQL): Promise<Record<string, unknown>[]> =>
    (await t.app.get(Database).db.execute(query)).rows;
  const roles = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      (await rows(sql`select id, role, disabled_at from users`)).map((row) => [
        String(row.id),
        `${String(row.role)}${row.disabled_at === null ? '' : ' disabled'}`,
      ]),
    );
  const kinds = async () =>
    (await rows(sql`select kind from audit_events where kind like 'user.%' order by id`)).map(
      (row) => row.kind,
    );

  it('lists everyone: role, name, saved flights and live keys, the owner first', async () => {
    await phone.gql(ADD, { id: UA60 });
    expect(await cli('list')).toBe(0);
    const text = out.join('\n');
    expect(text.indexOf('owner')).toBeLessThan(text.indexOf('member'));
    expect(text).toContain(`${phone.userId.slice(0, 8)}  member  Dale`);
    expect(text).toContain('1 saved flight(s), 1 live key(s)');
    expect(text).toContain(`key ${phone.keyId.slice(0, 8)}  phone: Dale`);
    // The test's own key has no user: the owner's.
    expect(text).toContain('app  (no user: the owner’s)');
  });

  it('writes nothing without --yes, and says what it would do', async () => {
    await phone.gql(ADD, { id: UA60 });
    const before = await roles();
    expect(await cli('make-owner', 'Dale', '--merge')).toBe(0);
    expect(await cli('make-owner', phone.userId)).toBe(0);
    expect(await cli('rename', 'Owner', 'Dale')).toBe(0);
    expect(await cli('disable', 'Dale')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Dry run: nothing was changed');
    expect(text).toContain('merged into Owner');
    expect(text).toContain('After (with --yes):');
    expect(await roles()).toEqual(before);
    expect(await rows(sql`select name from users where id = ${t.ownerId}`)).toEqual([
      { name: 'Owner' },
    ]);
    expect(await ids(phone.gql)).toEqual([UA60]);
    expect(await kinds()).toEqual([]);
  });

  it('makes a member the owner and the owner a member, keeping one owner', async () => {
    await t.gql(ADD, { id: UA60 });
    await phone.gql(ADD, { id: AA100 });
    expect(await cli('make-owner', phone.userId.slice(0, 8), '--yes')).toBe(0);
    expect(await roles()).toEqual({ [t.ownerId]: 'member', [phone.userId]: 'owner' });
    expect(await rows(sql`select count(*)::int as n from users where role = 'owner'`)).toEqual([
      { n: 1 },
    ]);
    // The phone is the owner now, at once (the running server reads the owner each time).
    const asPhone = await phone.gql<Viewer>(VIEWER);
    expect(asPhone.data.viewer).toMatchObject({ role: 'OWNER', canManageServer: true });
    // A key with no user goes with the role; flights stay whose they were.
    expect((await t.gql<Viewer>(VIEWER)).data.viewer.userId).toBe(phone.userId);
    expect(await ids(phone.gql)).toEqual([AA100]);
    expect(await rows(sql`select user_id from saved_flights order by user_id`)).toHaveLength(2);
    expect(await kinds()).toEqual(['user.owner_changed']);
    expect(out.join('\n')).toContain('Before:');
  });

  it('merges the member into the owner: keys, saved flights and follows, skipping duplicates, then disables them', async () => {
    const ana = await member(t, 'Ana');
    await t.gql(ADD, { id: UA60 });
    await phone.gql(ADD, { id: UA60 });
    await phone.gql(ADD, { id: AA100 });
    // Ana shares UA 2012 with both: the owner's follow is there already.
    await ana.gql(ADD, { id: UA2012 });
    await ana.gql(SHARE_WITH, { id: UA2012, users: [phone.userId, t.ownerId] });
    // The phone shared AA 100 with Ana: hers to follow, now the owner's flight.
    await phone.gql(SHARE_WITH, { id: AA100, users: [ana.userId] });

    expect(await cli('make-owner', 'Dale', '--merge', '--yes')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Saved flights: 1 moved, 1 the owner had already.');
    expect(text).toContain('Followed flights: 0 moved, 1 left');
    expect(text).toContain('Keys moved: 1');

    expect(await roles()).toEqual({
      [t.ownerId]: 'owner',
      [phone.userId]: 'member disabled',
      [ana.userId]: 'member',
    });
    // The phone's key is the owner's now: the owner's flights, and the owner's rights.
    expect((await phone.gql<Viewer>(VIEWER)).data.viewer).toMatchObject({
      userId: t.ownerId,
      canManageServer: true,
    });
    expect(await ids(phone.gql)).toEqual([AA100, UA60]);
    expect(await ids(t.gql)).toEqual([AA100, UA60]);
    expect(await rows(sql`select 1 from saved_flights where user_id = ${phone.userId}`)).toEqual(
      [],
    );
    expect(await rows(sql`select 1 from followed_flights where user_id = ${phone.userId}`)).toEqual(
      [],
    );
    // The owner still follows Ana's flight, shared by Ana; Ana's follow of AA 100 is the owner's share.
    expect((await t.gql(FRIENDS)).data).toEqual({
      friendsFlights: [{ flight: { id: UA2012 }, sharedBy: { name: 'Ana' } }],
    });
    expect((await ana.gql(FRIENDS)).data).toEqual({
      friendsFlights: [{ flight: { id: AA100 }, sharedBy: { name: 'Owner' } }],
    });
    expect(await kinds()).toContain('user.merged');
  });

  it('moves a follow the owner hasn’t, with who shared it', async () => {
    const ana = await member(t, 'Ana');
    await ana.gql(ADD, { id: UA2012 });
    await ana.gql(SHARE_WITH, { id: UA2012, users: [phone.userId] });
    expect(await cli('make-owner', 'Dale', '--merge', '--yes')).toBe(0);
    expect(out.join('\n')).toContain('Followed flights: 1 moved, 0 left');
    expect((await t.gql(FRIENDS)).data).toEqual({
      friendsFlights: [{ flight: { id: UA2012 }, sharedBy: { name: 'Ana' } }],
    });
  });

  it('renames, disables and enables, recording each', async () => {
    expect(await cli('rename', t.ownerId, 'Dale', '--yes')).toBe(0);
    expect(await rows(sql`select name from users where id = ${t.ownerId}`)).toEqual([
      { name: 'Dale' },
    ]);
    // Two users are "Dale" now: a name that's more than one is refused.
    expect(await cli('disable', 'dale', '--yes')).toBe(1);
    expect(err.join('\n')).toContain('More than one user is "dale"');
    expect(await cli('disable', phone.userId, '--yes')).toBe(0);
    expect((await phone.gql(VIEWER)).errors).toBeDefined();
    expect(await cli('enable', phone.userId, '--yes')).toBe(0);
    expect((await phone.gql<Viewer>(VIEWER)).data.viewer.userId).toBe(phone.userId);
    expect(await kinds()).toEqual(['user.renamed', 'user.disabled', 'user.enabled']);
  });

  it('refuses unknown users, the owner, a disabled user, and a wrong command line', async () => {
    expect(await cli('make-owner', 'Nobody', '--yes')).toBe(1);
    expect(err.join('\n')).toContain('No user is "Nobody"');
    expect(await cli('make-owner', 'Owner', '--yes')).toBe(1);
    expect(err.join('\n')).toContain('is the owner already');
    expect(await cli('disable', 'Owner', '--yes')).toBe(1);
    expect(await cli('disable', 'Dale', '--yes')).toBe(0);
    expect(await cli('make-owner', 'Dale', '--yes')).toBe(1);
    expect(await cli('make-owner', 'Dale', '--merge', '--yes')).toBe(1);
    expect(err.join('\n')).toContain('is disabled');
    expect(await cli('rename', 'Dale', '   ', '--yes')).toBe(1);
    expect(await cli('rename', 'Dale')).toBe(2);
    expect(await cli('nonsense')).toBe(2);
    expect(await cli()).toBe(2);
    expect(await roles()).toEqual({ [t.ownerId]: 'owner', [phone.userId]: 'member disabled' });
  });
});
