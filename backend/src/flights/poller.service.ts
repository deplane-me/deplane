import { Injectable } from '@nestjs/common';

import { LegPoller } from './leg-poller.service.js';
import { type DataSource, FlightStore } from './store.js';
import { TrackingService } from './tracking.service.js';
import { UsualTerminalService } from './usual-terminal.service.js';

const MINUTE = 60_000;
// How long a claimed leg's next_poll_at is moved on while its poll runs.
const LEASE_MS = 3 * MINUTE;

/**
 * One saved leg's poll job (jobs/worker.service.ts runs it, the leg's
 * `poll-leg` job: jobs/jobs.ts). The job only wakes a worker: the tracking
 * row says whether the leg is due (TrackingService.claim, which leases it,
 * as the poller that scanned the table did), so a job run early, or a leg a
 * pod on older code polled, is put back to when the row says; then the leg
 * is polled (leg-poller.service.ts: asks the provider, records the answer,
 * follows the inbound aircraft near departure, plans the next poll from
 * polling.ts, which schedules the next job). Every data source's legs are jobs in
 * one queue; each is polled in its own data source, with that data source's provider
 * (the preview's: the fake, whatever FLIGHT_PROVIDER).
 */
@Injectable()
export class PollerService {
  constructor(
    private readonly legs: LegPoller,
    private readonly tracker: TrackingService,
    private readonly store: FlightStore,
    private readonly usual: UsualTerminalService,
  ) {}

  /** The leg's poll, if it's due. Whether it was polled. */
  async pollLeg(dataSource: DataSource, legId: string): Promise<boolean> {
    const due = await this.tracker.claim(dataSource, legId, LEASE_MS);
    if (due === null) {
      return false;
    }
    await this.legs.poll(dataSource, legId, due);
    return true;
  }

  /** The leg's one look for its usual terminals (its `usual-terminal` job), if it's still waiting for it. */
  async lookUsual(dataSource: DataSource, legId: string): Promise<boolean> {
    return this.usual.look(dataSource, legId, await this.store.record(dataSource, legId));
  }
}
