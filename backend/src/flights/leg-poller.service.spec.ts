import { Test } from '@nestjs/testing';

import { PollAudit } from '../audit/poll-audit.service.js';
import { Clock } from '../clock.js';
import { FlightsError } from '../errors.js';
import {
  ConditionsFetcher,
  FlightFollowUps,
  InboundService,
  LegPoller,
} from './polling.providers.js';
import { RefreshService } from './refresh.service.js';
import { FlightStore } from './store.js';
import { TrackingService } from './tracking.service.js';

// One poll, with what it calls stood in for: it plans the next poll, waits
// after a refusal for as long as the refusal says, and puts each poll in the
// audit trail. (The e2e tests poll for real.)
const NOW = new Date('2026-11-27T20:00:00Z');
const MINUTE = 60_000;
const DUE = { dueAt: NOW, reason: 'hourly' };
const done = () => Promise.resolve();

const LAST = new Date(NOW.getTime() - 60 * MINUTE);

async function legPoller(refresh: () => Promise<boolean>) {
  const tracker = {
    plan: vi.fn<(dataSource: string, legId: string, at: Date) => Promise<void>>(() =>
      Promise.resolve(),
    ),
    putOff: vi.fn<(dataSource: string, legId: string, ms: number, reason: string) => Promise<void>>(
      () => Promise.resolve(),
    ),
    lastPolledAt: () => Promise.resolve(LAST),
  };
  type Found = { id: string; legId: string; dataSource: string } | undefined;
  const record = vi.fn<(dataSource: string, legId: string) => Promise<Found>>((dataSource, legId) =>
    Promise.resolve({ id: 'X', legId, dataSource }),
  );
  const conditions = {
    fetchDue: vi.fn<(record: unknown, now: Date, last: Date | null) => Promise<void>>(done),
  };
  const audit = {
    poll: (_leg: unknown, fn: () => Promise<void>) => fn(),
    skipped: vi.fn<(dataSource: string, legId: string, due: unknown) => Promise<void>>(done),
    started: vi.fn<(leg: unknown, due: unknown, now: Date, state: unknown) => Promise<void>>(done),
    finished: vi.fn<(leg: unknown, result: Record<string, unknown>) => Promise<void>>(done),
  };
  const followUps = { after: vi.fn<(record: unknown, now: Date) => Promise<void>>(done) };
  const quiet = vi.fn<() => void>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      LegPoller,
      { provide: FlightFollowUps, useValue: followUps },
      { provide: Clock, useValue: Object.assign(new Clock(), { now: () => NOW }) },
      { provide: FlightStore, useValue: { record } },
      { provide: RefreshService, useValue: { refresh } },
      { provide: InboundService, useValue: { follow: () => Promise.resolve() } },
      { provide: TrackingService, useValue: tracker },
      { provide: PollAudit, useValue: audit },
      { provide: ConditionsFetcher, useValue: conditions },
    ],
  })
    .setLogger({ log: quiet, error: quiet, warn: quiet })
    .compile();
  return { service: moduleRef.get(LegPoller), tracker, record, audit, conditions, followUps };
}

describe('one poll', () => {
  it('asks, then plans the next poll, and says how it went', async () => {
    const { service, tracker, audit } = await legPoller(() => Promise.resolve(true));
    await service.poll('preview', 'leg-2', DUE);
    expect(tracker.plan).toHaveBeenCalledWith('preview', 'leg-2', NOW);
    expect(audit.started).toHaveBeenCalledWith(
      { dataSource: 'preview', legId: 'leg-2', flightId: 'X' },
      DUE,
      NOW,
      expect.anything(),
    );
    expect(audit.finished).toHaveBeenCalledWith(expect.anything(), { found: true });
  });

  it('starts its follow-ups (usual terminals, airports’ layouts) from the leg as just fetched', async () => {
    const { service, followUps } = await legPoller(() => Promise.resolve(true));
    await service.poll('preview', 'leg-2', DUE);
    expect(followUps.after).toHaveBeenCalledWith(expect.objectContaining({ legId: 'leg-2' }), NOW);
  });

  it('fetches the airports’ conditions the schedule wants, from the leg as just fetched', async () => {
    const { service, conditions } = await legPoller(() => Promise.resolve(true));
    await service.poll('preview', 'leg-2', DUE);
    // The poll before this one is what says which bands it's the first in.
    expect(conditions.fetchDue).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'X' }),
      NOW,
      LAST,
    );
  });

  it('skips a claimed leg that is gone, saying so', async () => {
    const { service, tracker, record, audit } = await legPoller(() => Promise.resolve(true));
    record.mockImplementationOnce(async () => {
      // Taken off since it was claimed: no record.
    });
    await service.poll('preview', 'leg-9', DUE);
    expect(tracker.plan).not.toHaveBeenCalled();
    expect(audit.skipped).toHaveBeenCalledWith('preview', 'leg-9', DUE);
  });

  it.each([
    ['BUDGET_EXHAUSTED', 360],
    ['RATE_LIMITED', 2],
    ['PROVIDER_UNAVAILABLE', 10],
  ] as const)('waits after %s for %i minutes', async (code, minutes) => {
    const { service, tracker, audit } = await legPoller(() =>
      Promise.reject(new FlightsError(code, 'no')),
    );
    await service.poll('live', 'leg-1', DUE);
    expect(tracker.putOff).toHaveBeenCalledWith(
      'live',
      'leg-1',
      minutes * MINUTE,
      `retrying after ${code}`,
    );
    expect(audit.finished).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ backoffMs: minutes * MINUTE }),
    );
  });

  it('waits as long as an hourly or daily cap says, but at least 5 minutes', async () => {
    const { service, tracker } = await legPoller(() =>
      Promise.reject(new FlightsError('BUDGET_EXHAUSTED', 'no', MINUTE)),
    );
    await service.poll('live', 'leg-1', DUE);
    expect(tracker.putOff).toHaveBeenCalledWith(
      'live',
      'leg-1',
      5 * MINUTE,
      'retrying after BUDGET_EXHAUSTED',
    );
  });

  it('waits 15 minutes after anything else', async () => {
    const { service, tracker } = await legPoller(() => Promise.reject(new Error('boom')));
    await service.poll('live', 'leg-1', DUE);
    expect(tracker.putOff).toHaveBeenCalledWith(
      'live',
      'leg-1',
      15 * MINUTE,
      'retrying after an error',
    );
  });
});
