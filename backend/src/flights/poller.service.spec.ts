import { Test } from '@nestjs/testing';

import type { Due } from '../audit/poll-audit.service.js';
import { Database } from '../core/database/index.js';
import { LegPoller } from './leg-poller.service.js';
import { PollerService } from './poller.service.js';
import { FlightStore } from './store.js';
import { TrackingService } from './tracking.service.js';
import { UsualTerminalService } from './usual-terminal.service.js';

// A leg's poll job, with what it calls stood in for: it polls only what the
// tracking row's claim says is due, saying when it was due and why.
// (leg-poller.service.spec.ts is one poll; the e2e tests poll for real.)
const NOW = new Date('2026-11-27T20:00:00Z');

async function poller(claimed: Due | null) {
  const tracker = {
    claim: vi.fn<(dataSource: string, legId: string, leaseMs: number) => Promise<Due | null>>(() =>
      Promise.resolve(claimed),
    ),
  };
  const legs = { poll: vi.fn<(dataSource: string, legId: string, due: Due) => Promise<void>>() };
  const record = { id: 'X', legId: 'leg-3' };
  const usual = {
    look: vi.fn<(dataSource: string, legId: string, found: unknown) => Promise<boolean>>(() =>
      Promise.resolve(true),
    ),
  };
  const moduleRef = await Test.createTestingModule({
    providers: [
      PollerService,
      { provide: LegPoller, useValue: legs },
      { provide: TrackingService, useValue: tracker },
      { provide: FlightStore, useValue: { record: () => Promise.resolve(record) } },
      // The catch-up's query is the e2e test's (test/usual-terminal.e2e-spec.ts).
      { provide: Database, useValue: { db: {} } },
      { provide: UsualTerminalService, useValue: usual },
    ],
  }).compile();
  return { service: moduleRef.get(PollerService), tracker, legs, usual, record };
}

describe('a leg’s poll job', () => {
  it('polls a leg the row says is due, in its data source, saying when it was due and why', async () => {
    const { service, tracker, legs } = await poller({ dueAt: NOW, reason: 'hourly' });
    expect(await service.pollLeg('preview', 'leg-1')).toBe(true);
    expect(tracker.claim).toHaveBeenCalledWith('preview', 'leg-1', 180_000);
    expect(legs.poll).toHaveBeenCalledWith('preview', 'leg-1', { dueAt: NOW, reason: 'hourly' });
  });

  it('polls nothing when the row says it isn’t due, or isn’t tracked', async () => {
    const { service, legs } = await poller(null);
    expect(await service.pollLeg('live', 'leg-2')).toBe(false);
    expect(legs.poll).not.toHaveBeenCalled();
  });

  it('runs a leg’s look for its usual terminals with its stored record', async () => {
    const { service, usual, record } = await poller(null);
    expect(await service.lookUsual('live', 'leg-3')).toBe(true);
    expect(usual.look).toHaveBeenCalledWith('live', 'leg-3', record);
  });
});
