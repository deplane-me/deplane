import { setTimeout as sleep } from 'node:timers/promises';

import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { asKey, type Member, member } from './support/members.js';
import { hex, register, reportActivity, send } from './support/push.js';

// Each user's pushes and events are their own (docs/DESIGN.md, "Users"): a
// flight's alerts, refreshes and Live Activities go only to the devices of
// the users who saved it, and GET /api/events tells a user only of their own
// flights (a member of nothing else). The owner, Sam and Ana each have a
// phone; the owner and Sam save UA 2012, Ana AA 100.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const UA2012 = 'UAL2012-KEWR-2026-11-27';
const AA100 = 'AAL100-KJFK-2026-11-27';
const ADD = 'mutation($id: ID!) { addFlight(id: $id) { id } }';
const REMOVE = 'mutation($id: ID!) { removeFlight(id: $id) }';

/** Each one's phone: its device id and alert token, Live Activity token. */
const PHONES = {
  owner: { deviceId: 'owner-phone', alerts: hex('a1'), activity: hex('c1') },
  sam: { deviceId: 'sam-phone', alerts: hex('a2'), activity: hex('c2') },
  ana: { deviceId: 'ana-phone', alerts: hex('a3'), activity: hex('c3') },
};

const Changed = z.object({ topics: z.array(z.string()) });

/** Every topic of every `changed` event in a stream's text. */
const topics = (text: string) =>
  [...text.matchAll(/data: (\{.*\})\n\n/gu)].flatMap(
    ([, data]) => Changed.parse(JSON.parse(data ?? '{}')).topics,
  );

describe('each user’s pushes and events (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;
  let sam: Member;
  let ana: Member;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
    sam = await member(t, 'Sam');
    ana = await member(t, 'Ana');
    for (const [gql, phone] of [
      [t.gql, PHONES.owner],
      [sam.gql, PHONES.sam],
      [ana.gql, PHONES.ana],
    ] as const) {
      await register(gql, { deviceId: phone.deviceId, apnsToken: phone.alerts });
    }
  });

  afterEach(async () => {
    await t.close();
  });

  it('alerts and refreshes only the devices of the users who saved the flight, from one poll', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    await t.gql(ADD, { id: UA2012 });
    await sam.gql(ADD, { id: UA2012 });
    await ana.gql(ADD, { id: AA100 });
    await send(t);
    stub.reset();
    // UA 2012 late, with a gate: one poll of it for both its savers.
    t.clock.set('2026-11-27T19:30:00Z');
    const polled = await t.poll();
    expect(polled).toBeGreaterThan(0);
    await send(t);
    // The alert and the refresh, to the owner's phone and Sam's.
    expect(stub.alerts(PHONES.owner.alerts)).toHaveLength(1);
    expect(stub.alerts(PHONES.sam.alerts)).toHaveLength(1);
    expect(stub.to(PHONES.owner.alerts)).toHaveLength(2);
    expect(stub.to(PHONES.sam.alerts)).toHaveLength(2);
    // Nothing of UA 2012 to Ana's (AA 100 may have news of its own).
    const anaGot = stub.to(PHONES.ana.alerts).map((push) => JSON.stringify(push.body));
    expect(anaGot.filter((body) => body.includes(UA2012))).toEqual([]);
    // UA 2012 was polled once for both of them.
    const started = await t.app
      .get(Database)
      .db.execute<{ n: number }>(
        sql`select count(*)::int as n from audit_events where kind = 'poll.started' and flight_id = ${UA2012}`,
      );
    expect(started.rows[0]?.n).toBe(1);
  });

  it('ends only the remover’s Live Activity when a flight is still saved by another', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    await t.gql(ADD, { id: UA2012 });
    await sam.gql(ADD, { id: UA2012 });
    await reportActivity(t.gql, UA2012, PHONES.owner.activity, PHONES.owner.deviceId);
    await reportActivity(sam.gql, UA2012, PHONES.sam.activity, PHONES.sam.deviceId);
    await send(t);
    stub.reset();
    await sam.gql(REMOVE, { id: UA2012 });
    await send(t);
    expect(stub.events(PHONES.sam.activity)).toEqual(['end']);
    expect(stub.events(PHONES.owner.activity)).toEqual([]);
    // A Live Activity a member reports for a flight they never saved ends at once.
    stub.reset();
    await reportActivity(ana.gql, UA2012, PHONES.ana.activity, PHONES.ana.deviceId);
    await send(t);
    expect(stub.events(PHONES.ana.activity)).not.toContain('update');
  });

  describe('GET /api/events', () => {
    let base: string;
    let aborting: AbortController;

    beforeEach(async () => {
      await t.app.listen(0, '127.0.0.1');
      base = await t.app.getUrl();
      aborting = new AbortController();
    });

    afterEach(() => {
      aborting.abort();
    });

    /** A stream with `key`: its text, read in the background. */
    const listen = async (key: string) => {
      const response = await fetch(`${base}/api/events`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: aborting.signal,
      });
      const heard = { text: '' };
      const body = response.body;
      if (body === null) {
        throw new Error('No body');
      }
      const reader = body.getReader();
      const decoder = new TextDecoder();
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) {
              return;
            }
            heard.text += decoder.decode(value, { stream: true });
          }
        } catch {
          // Aborted at the test's end.
        }
      })();
      return heard;
    };
    it('tells each user of their own flights only, and a member nothing of the server', async () => {
      const samHears = await listen(sam.key);
      const anaHears = await listen(ana.key);
      const ownerHears = await listen(t.key);
      await sleep(100);
      await sam.gql(ADD, { id: UA2012 });
      await sleep(700);
      expect(topics(samHears.text)).toContain('flights');
      expect(topics(anaHears.text)).toEqual([]);
      // The owner hears the trail (audit, usage), not Sam's flight.
      expect(topics(ownerHears.text)).toContain('audit');
      expect(topics(ownerHears.text)).not.toContain('flights');
      // Ana's own save: hers, and never the owner's topics.
      await asKey(t, ana.key)(ADD, { id: AA100 });
      await sleep(700);
      expect([...new Set(topics(anaHears.text))]).toEqual(['flights']);
    });
  });
});
