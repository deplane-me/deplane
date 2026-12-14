import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { JobTasks } from './tasks.service.js';
import { JobWorker } from './worker.service.js';

// The worker's wiring, with Graphile and the tasks stood in for: what starts
// where, what it hands Graphile, and runDue's passes. tasks.service.spec.ts
// has what each task does; the e2e tests (test/jobs.e2e-spec.ts and the
// others' poll and send) run the real thing.
const graphile = vi.hoisted(() => ({
  runMigrations: vi.fn<(options: unknown) => Promise<void>>(() => Promise.resolve()),
  run: vi.fn<(options: unknown) => Promise<{ stop: () => Promise<void> }>>(),
  runOnce: vi.fn<(options: unknown) => Promise<void>>(() => Promise.resolve()),
}));
vi.mock('graphile-worker', async (actual) => ({
  ...(await actual<typeof import('graphile-worker')>()),
  ...graphile,
}));
vi.mock('./jobs.js', async (actual) => ({
  ...(await actual<typeof import('./jobs.js')>()),
  reconcile: vi.fn<() => Promise<number>>(() => Promise.resolve(2)),
}));

type Tasks = Record<string, (payload: unknown, helpers: { job: Job }) => Promise<void>>;
interface Job {
  id: string;
  attempts: number;
}
// The helpers Graphile hands each task: the job, its id and attempt.
const helpers = { job: { id: '1', attempts: 1 } };
// What runDue's look for free jobs finds: none, unless a test says.
let free: unknown[] = [];
// What the worker handed Graphile, as the stand-in got it.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const tasksOf = (call: unknown) => (call as { taskList: Tasks }).taskList;

async function worker(env: Record<string, unknown>) {
  const stop = vi.fn<() => Promise<void>>(() => Promise.resolve());
  graphile.run.mockResolvedValue({ stop });
  const poll = vi.fn<(payload: unknown) => Promise<boolean>>(() => Promise.resolve(true));
  const tasks = {
    workerStarted: vi.fn<() => void>(),
    checkLayouts: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
    catchUpUsual: vi.fn<() => Promise<boolean>>(() => Promise.resolve(false)),
    handlers: () => ({
      'poll-leg': poll,
      'send-push': () => Promise.resolve(true),
      'start-window': () => Promise.resolve(false),
      tidy: () => Promise.resolve(true),
    }),
  };
  const quiet = vi.fn<() => void>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      JobWorker,
      { provide: ConfigService, useValue: { get: (name: string) => env[name] } },
      { provide: Database, useValue: { db: { execute: () => Promise.resolve({ rows: free }) } } },
      {
        provide: Clock,
        useValue: Object.assign(new Clock(), { now: () => new Date('2026-11-27T20:00:00Z') }),
      },
      { provide: JobTasks, useValue: tasks },
    ],
  })
    .setLogger({ log: quiet, error: quiet, warn: quiet, debug: quiet })
    .compile();
  return { service: moduleRef.get(JobWorker), stop, poll, tasks };
}

const on = { POLLER: 'on', DATABASE_URL: 'postgres://x@localhost/x', POLL_EVERY_SECONDS: 5 };

describe('the job worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    free = [];
  });

  it('migrates, makes sure of every row’s job, then runs a worker, stopped with the app', async () => {
    const { service, stop, tasks } = await worker(on);
    await service.onModuleInit();
    expect(graphile.runMigrations).toHaveBeenCalledTimes(1);
    await service.onApplicationBootstrap();
    expect(tasks.workerStarted).toHaveBeenCalledTimes(1);
    // The airports' layouts missing or old get their fetch at start.
    expect(tasks.checkLayouts).toHaveBeenCalledTimes(1);
    // And legs saved before usual-terminal decisions were made on saving get theirs.
    expect(tasks.catchUpUsual).toHaveBeenCalledTimes(1);
    expect(graphile.run).toHaveBeenCalledWith(
      expect.objectContaining({
        useNodeTime: true,
        noPreparedStatements: true,
        concurrency: 2,
        pollInterval: 5000,
      }),
    );
    expect(Object.keys(tasksOf(graphile.run.mock.calls[0]?.[0]))).toEqual([
      'poll-leg',
      'send-push',
      'start-window',
      'tidy',
    ]);
    await service.beforeApplicationShutdown();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('migrates but runs no worker where POLLER=off, and does nothing with no database', async () => {
    const off = await worker({ ...on, POLLER: 'off' });
    await off.service.onModuleInit();
    await off.service.onApplicationBootstrap();
    expect(graphile.runMigrations).toHaveBeenCalledTimes(1);
    expect(graphile.run).not.toHaveBeenCalled();
    await off.service.beforeApplicationShutdown();
    const none = await worker({ ...on, DATABASE_URL: undefined });
    await none.service.onModuleInit();
    await none.service.onApplicationBootstrap();
    expect(graphile.runMigrations).toHaveBeenCalledTimes(1);
    expect(graphile.run).not.toHaveBeenCalled();
    await none.service.beforeApplicationShutdown();
  });

  it('runs one task’s due jobs once, counting those that did their work', async () => {
    const { service, poll } = await worker(on);
    await service.onModuleInit();
    poll.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    free = [{ '?column?': 1 }];
    graphile.runOnce.mockImplementationOnce(async (options) => {
      const tasks = tasksOf(options);
      expect(Object.keys(tasks)).toEqual(['poll-leg']);
      await tasks['poll-leg']?.({ dataSource: 'live', legId: 'a' }, helpers);
      await tasks['poll-leg']?.({ dataSource: 'live', legId: 'b' }, helpers);
      free = [];
    });
    expect(await service.runDue('poll-leg')).toBe(1);
    // Nothing left free: no second run.
    expect(graphile.runOnce).toHaveBeenCalledTimes(1);
    await service.beforeApplicationShutdown();
  });

  it('runs nothing when no job is due and free', async () => {
    const { service } = await worker(on);
    await service.onModuleInit();
    expect(await service.runDue('send-push')).toBe(0);
    expect(graphile.runOnce).not.toHaveBeenCalled();
    await service.beforeApplicationShutdown();
  });

  it('runs again while a job is due and free, as when another run held the queue', async () => {
    const { service, poll } = await worker(on);
    await service.onModuleInit();
    free = [{ '?column?': 1 }];
    graphile.runOnce
      .mockImplementationOnce(() => Promise.resolve())
      .mockImplementationOnce(async (options) => {
        free = [];
        await tasksOf(options)['poll-leg']?.({ dataSource: 'live', legId: 'a' }, helpers);
      });
    expect(await service.runDue('poll-leg')).toBe(1);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(graphile.runOnce).toHaveBeenCalledTimes(2);
    await service.beforeApplicationShutdown();
  });
});
