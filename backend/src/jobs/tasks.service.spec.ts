import { Test } from '@nestjs/testing';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { PollerService } from '../flights/poller.service.js';
import { SearchCache } from '../flights/search-cache.js';
import {
  CheckinReminder,
  LeaveAlerts,
  LiveActivityRedrawer,
  LiveActivityStarter,
} from '../push/minute-jobs.js';
import { PushSender } from '../push/sender.service.js';
import { RetentionService } from '../retention/retention.service.js';
import { LAYOUT_JOBS, reconcile, rescheduleDataSource } from './jobs.js';
import { JobTasks } from './tasks.service.js';

// What each job does, with what it calls stood in for: each task's payload
// to what does the work, and the minute's tasks never throwing. The e2e
// tests (test/jobs.e2e-spec.ts) run them on a real queue.
vi.mock('./jobs.js', async (actual) => ({
  ...(await actual<typeof import('./jobs.js')>()),
  reconcile: vi.fn<() => Promise<number>>(() => Promise.resolve(2)),
  freeStuck: vi.fn<() => Promise<string[]>>(() => Promise.resolve(['gone-pod'])),
  rescheduleDataSource: vi.fn<() => Promise<number>>(() => Promise.resolve(3)),
}));

async function tasks(configured = true) {
  const poller = {
    pollLeg: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
    lookUsual: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
  };
  const sender = {
    configured,
    sendQueued: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
    sweep: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    observe: vi.fn<() => void>(),
  };
  const starter = { startDue: vi.fn<() => Promise<number>>(() => Promise.resolve(1)) };
  const redrawer = { redrawDue: vi.fn<() => Promise<number>>(() => Promise.resolve(0)) };
  const checkins = { remindDue: vi.fn<() => Promise<number>>(() => Promise.resolve(0)) };
  const leaves = { alertDue: vi.fn<() => Promise<number>>(() => Promise.resolve(0)) };
  const cache = { sweep: vi.fn<() => Promise<void>>(() => Promise.resolve()) };
  const retention = {
    pruneTrail: vi.fn<() => Promise<number>>(() => Promise.resolve(0)),
    sweepQuietly: vi.fn<(by: string) => Promise<boolean>>(() => Promise.resolve(true)),
  };
  const sandboxes = {
    sweep: vi.fn<() => Promise<string[]>>(() => Promise.resolve(['preview:a'])),
  };
  const layouts = {
    scheduleDue: vi.fn<() => Promise<string[]>>(() => Promise.resolve(['KJFK'])),
    refresh: vi.fn<(icao: string) => Promise<boolean>>(() => Promise.resolve(true)),
  };
  const quiet = vi.fn<() => void>();
  const clock = Object.assign(new Clock(), { now: () => new Date('2026-11-27T20:00:00Z') });
  const moduleRef = await Test.createTestingModule({
    providers: [
      JobTasks,
      { provide: Database, useValue: { db: {} } },
      { provide: Clock, useValue: clock },
      { provide: PollerService, useValue: poller },
      { provide: PushSender, useValue: sender },
      { provide: LiveActivityStarter, useValue: starter },
      { provide: LiveActivityRedrawer, useValue: redrawer },
      { provide: CheckinReminder, useValue: checkins },
      { provide: LeaveAlerts, useValue: leaves },
      { provide: SearchCache, useValue: cache },
      { provide: RetentionService, useValue: retention },
      { provide: LAYOUT_JOBS, useValue: layouts },
    ],
  })
    // The one left, SandboxCleanup (the hourly sweep's).
    .useMocker(() => sandboxes)
    .setLogger({ log: quiet, error: quiet, warn: quiet, debug: quiet })
    .compile();
  const service = moduleRef.get(JobTasks);
  return {
    service,
    handlers: service.handlers(),
    clock,
    poller,
    sender,
    starter,
    redrawer,
    checkins,
    leaves,
    cache,
    retention,
    sandboxes,
    layouts,
    quiet,
  };
}

describe('the jobs’ tasks', () => {
  it('hands each task’s payload to what does the work', async () => {
    const { handlers, poller, sender, starter, redrawer, checkins, leaves, cache, retention } =
      await tasks();
    expect(await handlers['poll-leg']?.({ dataSource: 'preview', legId: 'leg-1' })).toBe(true);
    expect(poller.pollLeg).toHaveBeenCalledWith('preview', 'leg-1');
    expect(await handlers['usual-terminal']?.({ dataSource: 'live', legId: 'leg-2' })).toBe(true);
    expect(poller.lookUsual).toHaveBeenCalledWith('live', 'leg-2');
    expect(await handlers['send-push']?.({ id: 7 })).toBe(true);
    expect(sender.sendQueued).toHaveBeenCalledWith(7);
    expect(await handlers['start-window']?.(null)).toBe(true);
    expect(starter.startDue).toHaveBeenCalledTimes(1);
    // The redraw: false when nothing was due, true when one was written.
    expect(await handlers['redraw-activities']?.(null)).toBe(false);
    redrawer.redrawDue.mockResolvedValueOnce(2);
    expect(await handlers['redraw-activities']?.(null)).toBe(true);
    // The check-in reminders: the same.
    expect(await handlers['checkin-reminders']?.(null)).toBe(false);
    checkins.remindDue.mockResolvedValueOnce(1);
    expect(await handlers['checkin-reminders']?.(null)).toBe(true);
    // And the leave alerts.
    expect(await handlers['leave-alerts']?.(null)).toBe(false);
    leaves.alertDue.mockResolvedValueOnce(1);
    expect(await handlers['leave-alerts']?.(null)).toBe(true);
    expect(await handlers.tidy?.(null)).toBe(true);
    expect(cache.sweep).toHaveBeenCalledTimes(1);
    expect(sender.sweep).toHaveBeenCalledTimes(1);
    expect(retention.pruneTrail).toHaveBeenCalledTimes(1);
    expect(await handlers['flightaware-retention']?.({})).toBe(true);
    expect(retention.sweepQuietly).toHaveBeenLastCalledWith('start');
    expect(
      await handlers['flightaware-retention']?.({ _cron: { ts: '2026-12-06T04:43:00Z' } }),
    ).toBe(true);
    expect(retention.sweepQuietly).toHaveBeenLastCalledWith('daily');
  });

  it('sweeps the idle sandboxes every hour, and never fails for it', async () => {
    const { handlers, sandboxes, quiet } = await tasks();
    expect(await handlers['sweep-sandboxes']?.(null)).toBe(true);
    sandboxes.sweep.mockResolvedValueOnce([]);
    expect(await handlers['sweep-sandboxes']?.(null)).toBe(false);
    sandboxes.sweep.mockRejectedValueOnce(new Error('the database went away'));
    expect(await handlers['sweep-sandboxes']?.(null)).toBe(false);
    expect(quiet).toHaveBeenCalled();
  });

  it('fetches an airport’s layout, and queues those due without ever failing for it', async () => {
    const { handlers, layouts, quiet } = await tasks();
    expect(await handlers['refresh-airport-layout']?.({ icao: 'KJFK' })).toBe(true);
    expect(layouts.refresh).toHaveBeenCalledWith('KJFK');
    expect(await handlers['check-airport-layouts']?.({})).toBe(true);
    layouts.scheduleDue.mockResolvedValueOnce([]);
    expect(await handlers['check-airport-layouts']?.({})).toBe(false);
    layouts.scheduleDue.mockRejectedValueOnce(new Error('the database went away'));
    expect(await handlers['check-airport-layouts']?.({})).toBe(false);
    expect(quiet).toHaveBeenCalled();
    // A fetch that fails fails its job, which Graphile tries again.
    layouts.refresh.mockRejectedValueOnce(new Error('Overpass answered 504'));
    await expect(handlers['refresh-airport-layout']?.({ icao: 'KJFK' })).rejects.toThrow('504');
  });

  it('fails a job whose payload isn’t its task’s, so Graphile says so', async () => {
    const { handlers, poller } = await tasks();
    expect(() => handlers['poll-leg']?.({ legId: 'leg-1' })).toThrow(/dataSource/u);
    expect(poller.pollLeg).not.toHaveBeenCalled();
  });

  it('never fails the minute’s tasks: they run again in a minute', async () => {
    const { handlers, starter, redrawer, checkins, leaves, cache, quiet } = await tasks();
    leaves.alertDue.mockRejectedValueOnce(new Error('the database went away'));
    expect(await handlers['leave-alerts']?.(null)).toBe(false);
    starter.startDue.mockRejectedValueOnce(new Error('the database went away'));
    checkins.remindDue.mockRejectedValueOnce(new Error('the database went away'));
    expect(await handlers['checkin-reminders']?.(null)).toBe(false);
    redrawer.redrawDue.mockRejectedValueOnce(new Error('the database went away'));
    expect(await handlers['redraw-activities']?.(null)).toBe(false);
    cache.sweep.mockRejectedValueOnce(new Error('the database went away'));
    expect(await handlers['start-window']?.(null)).toBe(false);
    expect(await handlers.tidy?.(null)).toBe(true);
    expect(quiet).toHaveBeenCalled();
  });

  it('leaves a data source on its own time out of reconcile, and reschedules its jobs by its clock', async () => {
    const { handlers, clock } = await tasks();
    const warp = { anchorReal: Date.parse('2026-11-27T20:00:00Z'), anchorWorld: 0, speed: 60 };
    clock.setWarp('mock', warp);
    try {
      expect(await handlers.tidy?.(null)).toBe(true);
      expect(vi.mocked(reconcile)).toHaveBeenLastCalledWith(expect.anything(), ['mock']);
      const last = vi.mocked(rescheduleDataSource).mock.lastCall;
      expect(last?.[1]).toBe('mock');
      // An hour of the data source's time is a minute of real time at 60×.
      expect(last?.[2](new Date(3_600_000)).toISOString()).toBe('2026-11-27T20:01:00.000Z');
    } finally {
      clock.setWarp('mock', null);
    }
  });

  it('starts the outbox’s gauges where a worker runs, if pushes are configured', async () => {
    const pushing = await tasks(true);
    pushing.service.workerStarted();
    expect(pushing.sender.observe).toHaveBeenCalledTimes(1);
    const not = await tasks(false);
    not.service.workerStarted();
    expect(not.sender.observe).not.toHaveBeenCalled();
  });
});
