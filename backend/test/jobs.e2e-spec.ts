import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { reconcile, rescheduleDataSource } from '../src/jobs/jobs.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { JobWorker } from '../src/jobs/worker.service.js';
import { hours, minutes } from '../src/time.js';
import { atClock, startApp, type TestApp } from './support/app.js';
import { addFlight } from './support/queries.js';

// The background work as Graphile Worker jobs (src/jobs/), end to end on the
// fake provider: two workers at once (as a rollout runs the old pod and the
// new) never poll a leg twice; a leg's job follows its plan and goes when it
// stops being tracked; a job a dead worker held is freed, and a row with no
// job (planned before jobs, or by a pod on older code) gets one.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  // The two workers look for due jobs every second, not every five.
  process.env.POLL_EVERY_SECONDS = '1';
});

const FLIGHTS = ['UAL60-KSFO-2026-11-27', 'TAP202-KEWR-2026-11-27', 'UAL2111-KSFO-2026-11-27'];

describe('background jobs (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const rows = async <T>(query: ReturnType<typeof sql>) =>
    (await t.app.get(Database).db.execute<T & Record<string, unknown>>(query)).rows;

  /** Each saved leg's poll.started events so far, by flight id. */
  const started = async () =>
    Object.fromEntries(
      (
        await rows<{ id: string; n: number }>(sql`
          select flight_id as id, count(*)::int as n from audit_events
          where kind = 'poll.started' group by flight_id`)
      ).map((row) => [row.id, row.n]),
    );

  /** The poll jobs waiting, by key, with when they're due. */
  const pollJobs = () =>
    rows<{ key: string; run_at: Date; locked_at: Date | null }>(
      sql`select key, run_at, locked_at from graphile_worker.jobs where task_identifier = 'poll-leg' order by key`,
    );

  const legOf = async (id: string) =>
    (
      await rows<{ id: string }>(
        sql`select leg_id as id from audit_events where flight_id = ${id} and leg_id is not null limit 1`,
      )
    )[0]?.id;

  /** The data source's one leg its owner saved (not a preview seed's), and its next poll. */
  const planOf = async (dataSource: string) => {
    const [plan] = await rows<{ leg_id: string; next_poll_at: Date }>(sql`
      select leg_id, next_poll_at from tracking where data_source = ${dataSource} and leg_id in
        (select leg_id from saved_flights where data_source = ${dataSource} and seeded_on is null)`);
    if (plan === undefined) {
      throw new Error(`${dataSource} isn’t tracking the flight`);
    }
    return plan;
  };

  it('runs each due poll once, with two workers taking jobs from one database', async () => {
    for (const id of FLIGHTS) {
      await addFlight(t, id);
    }
    t.clock.advance(hours(5));
    const before = await t.calls();
    const worker = t.app.get(JobWorker);
    await atClock(t.clock, async () => {
      const both = [await worker.start(), await worker.start()];
      try {
        // Until every leg has been polled and planned past the clock (or
        // finished: no job).
        await vi.waitFor(
          async () => {
            expect(Object.keys(await started())).toHaveLength(FLIGHTS.length);
            for (const job of await pollJobs()) {
              expect(job.locked_at).toBeNull();
              expect(new Date(job.run_at).getTime()).toBeGreaterThan(t.clock.now().getTime());
            }
          },
          { timeout: 30_000, interval: 100 },
        );
      } finally {
        await Promise.all(both.map((runner) => runner.stop()));
      }
    });
    expect(await started()).toEqual(Object.fromEntries(FLIGHTS.map((id) => [id, 1])));
    // Each poll finished once, and nothing is left due.
    const [finished] = await rows<{ n: number }>(
      sql`select count(*)::int as n from audit_events where kind = 'poll.finished'`,
    );
    expect(finished?.n).toBe(FLIGHTS.length);
    expect(await t.calls()).toBeGreaterThan(before);
    expect(await t.poll()).toBe(0);
  }, 60_000);

  it('keeps a leg’s job at its planned poll, and drops it when the leg is taken off', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    const leg = await legOf('UAL60-KSFO-2026-11-27');
    const [planned] = await rows<{ next_poll_at: Date }>(
      sql`select next_poll_at from tracking where leg_id = ${leg}`,
    );
    expect(await pollJobs()).toEqual([
      { key: `poll:live:${leg}`, run_at: planned?.next_poll_at, locked_at: null },
    ]);
    await t.gql('mutation { removeFlight(id: "UAL60-KSFO-2026-11-27") }');
    expect(await pollJobs()).toEqual([]);
  });

  it('frees a job a worker took and never finished, and polls it once', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    t.clock.advance(hours(5));
    // As a pod killed mid-poll leaves it: its job held, its row not leased.
    await t.app
      .get(Database)
      .db.execute(
        sql`update graphile_worker._private_jobs set locked_at = ${t.clock.now()}, locked_by = 'gone-pod'`,
      );
    expect(await t.poll()).toBe(0);
    const tasks = t.app.get(JobTasks);
    t.clock.advance(minutes(9));
    await tasks.tidy();
    expect(await t.poll()).toBe(0);
    t.clock.advance(minutes(2));
    await tasks.tidy();
    expect(await t.poll()).toBe(1);
    expect(await started()).toEqual({ 'UAL60-KSFO-2026-11-27': 1 });
  });

  it('gives a row planned without a job its job, at the row’s time', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    await addFlight(t, 'TAP202-KEWR-2026-11-27');
    // As the tables were before jobs, or as a pod on older code leaves them.
    await t.app.get(Database).db.execute(sql`truncate graphile_worker._private_jobs`);
    t.clock.advance(hours(5));
    expect(await t.poll()).toBe(0);
    await t.app.get(JobTasks).tidy();
    expect(await t.poll()).toBe(2);
    // Its jobs are there again; a second tidy changes nothing.
    const jobs = await pollJobs();
    await t.app.get(JobTasks).tidy();
    expect(await pollJobs()).toEqual(jobs);
  });

  it('times a data source on its own clock’s jobs by it, and leaves it out of reconcile', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    await t.preview('mutation($id: ID!) { addFlight(id: $id) { id } }', {
      id: 'UAL60-KSFO-2026-11-27',
    });
    const db = t.app.get(Database).db;
    const [preview, live] = [await planOf('preview'), await planOf('live')];
    // The preview data source on its own time from here: its time is the real time now, running 60×.
    const now = t.clock.now().getTime();
    t.clock.setWarp('preview', { anchorReal: now, anchorWorld: now, speed: 60 });
    try {
      await db.execute(sql`truncate graphile_worker._private_jobs`);
      // reconcile alone: live's job at its row's time, nothing for the preview's.
      expect(await reconcile(db, t.clock.ownTimeDataSources())).toBe(1);
      expect((await pollJobs()).map((job) => job.key)).toEqual([`poll:live:${live.leg_id}`]);
      // The tidy gives the preview's leg its job when the real clock reaches its row's time.
      await t.app.get(JobTasks).tidy();
      const due = now + (new Date(preview.next_poll_at).getTime() - now) / 60;
      const jobs = Object.fromEntries(
        (await pollJobs()).map((job) => [job.key, new Date(job.run_at).getTime()]),
      );
      expect(jobs).toMatchObject({
        [`poll:live:${live.leg_id}`]: new Date(live.next_poll_at).getTime(),
        [`poll:preview:${preview.leg_id}`]: due,
      });
      // Already right: nothing to write again.
      expect(await rescheduleDataSource(db, 'preview', (at) => t.clock.realAt('preview', at))).toBe(
        0,
      );
      // The data source's clock changes speed: its jobs (the seed's flights' too) move with it.
      t.clock.setWarp('preview', { anchorReal: now, anchorWorld: now, speed: 120 });
      expect(
        await rescheduleDataSource(db, 'preview', (at) => t.clock.realAt('preview', at)),
      ).toBeGreaterThan(0);
      const [moved] = await rows<{ run_at: Date }>(
        sql`select run_at from graphile_worker.jobs where key = ${`poll:preview:${preview.leg_id}`}`,
      );
      expect(new Date(String(moved?.run_at)).getTime()).toBe(
        now + (new Date(preview.next_poll_at).getTime() - now) / 120,
      );
    } finally {
      t.clock.setWarp('preview', null);
    }
  });

  it('puts back a job that wakes before its row is due, and polls the leg then', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    const leg = await legOf('UAL60-KSFO-2026-11-27');
    // As a pod on older code would leave it: the row planned on, the job not.
    await t.app
      .get(Database)
      .db.execute(
        sql`update graphile_worker._private_jobs set run_at = ${t.clock.now()} where key = ${`poll:live:${leg}`}`,
      );
    expect(await t.poll()).toBe(0);
    const [job] = await pollJobs();
    const [row] = await rows<{ next_poll_at: Date }>(
      sql`select next_poll_at from tracking where leg_id = ${leg}`,
    );
    expect(job?.run_at).toEqual(row?.next_poll_at);
    t.clock.set(new Date(String(job?.run_at)));
    expect(await t.poll()).toBe(1);
  });
});
