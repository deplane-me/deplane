import request from 'supertest';

import { startApp, type TestApp } from './support/app.js';
import { asKey, member, type Member, trialMember } from './support/members.js';
import { outcomes, rootFields, sender } from './support/schema-fields.js';

// What a trial may use (TRIAL_FIELDS, src/users/member-guard.ts): every Query
// and Mutation field of the schema as served is called with a trial's key.
// Each is in one of the lists below, so a field added later fails here until
// someone decides: ALLOWED (and TRIAL_FIELDS), or refused on purpose.
vi.hoisted(() => {
  process.env.TRIAL = 'on';
  process.env.RATE_LIMIT_PER_MINUTE = '10000';
});

const DEVICE = '14379373bafb116ad14b757a3cd2bdc9';

/** Their own few flights, their phone, and what the server is. */
const ALLOWED = [
  'Mutation.addFlight',
  'Mutation.endLiveActivity',
  'Mutation.registerDevice',
  'Mutation.registerLiveActivity',
  'Mutation.removeDevice',
  'Mutation.removeFlight',
  'Mutation.reportClientEvents',
  'Mutation.sendTestNotification',
  'Mutation.setDeviceNotify',
  'Mutation.testNotification',
  'Query.airportConditions',
  'Query.flight',
  'Query.flightsByNumber',
  'Query.myFlights',
  'Query.myUsage',
  'Query.pushRegistration',
  'Query.pushStatus',
  'Query.serverInfo',
  'Query.viewer',
];

/** A member's, not a trial's: another phone, friends, sharing, and the dear search. */
const MEMBERS_ONLY = [
  'Mutation.createPairing',
  'Mutation.followSharedFlight',
  'Mutation.revokeInvite',
  'Mutation.setFlightForFriend',
  'Mutation.shareFlight',
  'Mutation.shareFlightWith',
  'Mutation.unfollowFlight',
  'Mutation.unshareFlightWith',
  'Query.flightsByRoute',
  'Query.friendsFlights',
  'Query.pairing',
  'Query.people',
];

/** The admin's: refused every member, a trial too. */
const ADMINS = [
  'Mutation.createInvite',
  'Mutation.removeUser',
  'Mutation.renameUser',
  'Mutation.resetMockWorld',
  'Mutation.revokePairedDevice',
  'Mutation.sendTestNotifications',
  'Mutation.setFlightAwareKey',
  'Mutation.setFriendSettings',
  'Mutation.setMockClock',
  'Mutation.setSpendCaps',
  'Mutation.startMockJourney',
  'Mutation.testFlightAwareKey',
  'Query.auditChecks',
  'Query.auditTimeline',
  'Query.auditWindow',
  'Query.dailyActivity',
  'Query.flightAwareSettings',
  'Query.friendSettings',
  'Query.invites',
  'Query.iroh',
  'Query.latestAuditEvents',
  'Query.mockClock',
  'Query.mockScenarios',
  'Query.pairedDevices',
  'Query.pushSettings',
  'Query.setupStatus',
  'Query.spendCaps',
  'Query.telemetry',
  'Query.usage',
  'Query.users',
];

const byName = (a: string, b: string) => a.localeCompare(b);

describe('a trial’s fields (e2e)', () => {
  let t: TestApp;
  let trial: Member;

  beforeEach(async () => {
    t = await startApp();
    trial = await trialMember(t);
  });

  afterEach(async () => {
    await t.close();
  });

  it('are the ones listed, and every other one is refused on purpose', async () => {
    const send = sender(t, { Authorization: `Bearer ${trial.key}` });
    const fields = await rootFields(send, DEVICE);
    const answered = await outcomes(send, fields);
    const refused = Object.keys(answered).filter((name) => answered[name] === 'FORBIDDEN');
    const allowed = Object.keys(answered).filter((name) => answered[name] !== 'FORBIDDEN');
    expect(allowed.toSorted(byName)).toEqual(ALLOWED);
    expect(refused.toSorted(byName)).toEqual([...MEMBERS_ONLY, ...ADMINS].toSorted(byName));
    expect(Object.values(answered)).not.toContain('INTERNAL_SERVER_ERROR');
  });

  it('are refused before anything is asked, saved or made, and say so in a trial’s words', async () => {
    const before = await t.calls();
    const route = await trial.gql(
      '{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id } }',
    );
    expect(route.errors?.[0]).toMatchObject({
      message: 'This isn’t part of trying real flights.',
      extensions: { code: 'FORBIDDEN' },
    });
    expect(await t.calls()).toBe(before);
    // In the preview too, where the flights are free but the friends aren't.
    const preview = await asKey(t, trial.key, 'preview')('{ people { id } }');
    expect(preview.errors?.[0]?.extensions.code).toBe('FORBIDDEN');
  });

  it('don’t manage the server, nor its keys and mock over REST', async () => {
    const { data } = await trial.gql<{ viewer: unknown }>(
      '{ viewer { role canManageServer canShareFlights } }',
    );
    expect(data.viewer).toEqual({ role: 'MEMBER', canManageServer: false, canShareFlights: false });
    const get = async (path: string) =>
      (await request(t.app.getHttpServer()).get(path).set('Authorization', `Bearer ${trial.key}`))
        .status;
    expect(await get('/api/api-keys')).toBe(403);
    expect(await get('/api/aeroapi-mock/flights')).toBe(403);
  });

  it('leave a trial out of the people a flight can be shared with', async () => {
    const sam = await member(t, 'Sam');
    const people = await t.gql<{ people: { id: string }[] }>('{ people { id } }');
    expect(people.data.people).toEqual([{ id: sam.userId }]);
    await t.gql('mutation { addFlight(id: "UAL60-KSFO-2026-11-27") { id } }');
    const shared = await t.gql(
      'mutation($to: [ID!]!) { shareFlightWith(flightId: "UAL60-KSFO-2026-11-27", userIds: $to) { id } }',
      { to: [trial.userId] },
    );
    expect(shared.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
  });
});
