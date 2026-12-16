import { sql } from 'drizzle-orm';

import { Database } from '../../src/core/database/index.js';
import type { ApnsStub } from './apns-stub.js';
import type { TestApp } from './app.js';
import {
  ACTIVITY,
  ALERTS,
  PHONE,
  redrawDue,
  register,
  reportActivity,
  send,
  startDue,
  startedFlight,
  STARTS,
  stateOf,
} from './push.js';
import { addFlight } from './queries.js';

// One flight's day in the preview data source, as the audit trail tests run it: UA
// 2012 from Newark, saved five hours before; the fake delays it (known 3
// hours out), moves it to another gate an hour out, flies it and brings it
// to the gate. A phone takes alerts and Live Activities, reports the activity
// the push-to-start began, and reports what it saw of every push.

export const UA2012 = 'UAL2012-KEWR-2026-11-27';
const LAST = new Date('2026-11-28T06:00:00Z');

/** The preview's next poll due, in any of its flights. */
async function nextDue(t: TestApp): Promise<Date | null> {
  const result = await t.app
    .get(Database)
    .db.execute<{ at: Date | string | null }>(
      sql`select min(next_poll_at) as at from tracking where data_source = 'preview'`,
    );
  const at = result.rows[0]?.at ?? null;
  return at === null ? null : new Date(at);
}

/** What the phone says it saw of the pushes the stub has taken since `from`. */
async function phoneSaw(t: TestApp, stub: ApnsStub, from: number): Promise<void> {
  const at = t.clock.now().toISOString();
  const events = stub.pushes.slice(from).flatMap((push, index): Record<string, unknown>[] => {
    const id = `00000000-0000-4000-8000-${String(from + index).padStart(12, '0')}`;
    // A silent refresh shows nothing: the phone sees its alerts.
    if (push.token === ALERTS && push.headers['apns-push-type'] === 'alert') {
      const flightId = typeof push.body.flightId === 'string' ? push.body.flightId : null;
      return [{ id, kind: 'push_received', at, flightId, notificationId: flightId }];
    }
    if (push.token === ACTIVITY && push.body.aps.event === 'update') {
      const { observedAt } = stateOf(push);
      // The app says what an activity shows once per observedAt: a redraw shows nothing new.
      const shown = stub.pushes
        .slice(0, from + index)
        .findLast((each) => each.token === ACTIVITY && each.body.aps.event === 'update');
      if (shown !== undefined && stateOf(shown).observedAt === observedAt) {
        return [];
      }
      return [
        {
          id,
          kind: 'activity_updated',
          at,
          flightId: UA2012,
          event: 'update',
          // As the app sends it: the content state's seconds as an instant.
          observedAt: new Date(Number(observedAt) * 1000).toISOString(),
        },
      ];
    }
    return [];
  });
  if (events.length === 0) {
    return;
  }
  const answer = await t.preview<{ reportClientEvents: { accepted: number } }>(
    `mutation($d: ID!, $e: [ClientEventInput!]!) {
      reportClientEvents(deviceId: $d, events: $e) { accepted rejected { index reason } }
    }`,
    { d: PHONE, e: events },
  );
  if (answer.data.reportClientEvents.accepted !== events.length) {
    throw new Error(`The phone's events weren't all kept: ${JSON.stringify(answer)}`);
  }
}

const REDRAW_STEP_MS = 5 * 60_000;

/** The redraw job and the worker every 5 minutes until `due`, as the minute's cron would run them. */
async function redrawUntil(t: TestApp, stub: ApnsStub, due: Date): Promise<void> {
  for (
    let at = t.clock.now().getTime() + REDRAW_STEP_MS;
    at < due.getTime();
    at += REDRAW_STEP_MS
  ) {
    t.clock.set(new Date(at));
    if ((await redrawDue(t)) > 0) {
      const before = stub.pushes.length;
      await send(t);
      await phoneSaw(t, stub, before);
    }
  }
}

/** The day: the poller, the start window and the worker at each poll due, until it's over. */
export async function flyUa2012(t: TestApp, stub: ApnsStub): Promise<void> {
  await register(t.preview, { startToken: STARTS, liveActivities: true });
  await addFlight({ ...t, gql: t.preview }, UA2012);
  let reported = false;
  for (let step = 0; step < 120; step += 1) {
    const due = await nextDue(t);
    if (due === null || due > LAST) {
      return;
    }
    // Between polls, the minute's redraw (every 5 minutes here is enough to
    // see one every 10): an activity in the air with nothing sent is drawn again.
    await redrawUntil(t, stub, due);
    // A poll runs a little after it's due (the job worker looks every few seconds).
    t.clock.set(new Date(Math.max(t.clock.now().getTime(), due.getTime() + 30_000)));
    await t.poll();
    await startDue(t);
    const before = stub.pushes.length;
    await send(t);
    // The preview's flights already on their way start too: the phone reports UA 2012's.
    if (!reported && stub.to(STARTS).some((push) => startedFlight(push) === UA2012)) {
      await reportActivity(t.preview, UA2012);
      reported = true;
      await send(t);
    }
    await phoneSaw(t, stub, before);
  }
}
