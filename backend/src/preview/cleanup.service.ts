import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { MockClockService } from '../aeroapi-mock/clock.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { isSandbox, type DataSource } from '../data-source.js';
import type { Env } from '../env.js';
import { PreviewSeedService } from '../flights/preview-seed.service.js';
import { emptyDataSource, idleSandboxes, previewSandboxes, sourced } from '../sourced/gate.js';
import { isPreviewOnly } from './preview.js';

// The idle sandboxes' cleanup (docs/api.md, "Sandboxes"): on a Preview
// Server, every hour (jobs/jobs.ts's SANDBOX_SWEEP_TASK), each sandbox
// (`preview:<device>`) not used for PREVIEW_SANDBOX_IDLE_DAYS (by
// preview_sandboxes, seen.ts) is deleted whole, through the gate: its flights
// and everything under them, caches, provider calls, seeds, its phone with
// its Live Activities and outbox rows, its audit trail, its clock and its
// jobs. Only `preview:` data sources, never live, the mock or the shared
// preview. Off a Preview Server it does nothing. A device that comes back
// starts a fresh sandbox, seeded on its first request.

const DAY_MS = 24 * 60 * 60_000;

@Injectable()
export class SandboxCleanup {
  private readonly logger = new Logger(SandboxCleanup.name);
  private readonly enabled: boolean;
  private readonly idleDays: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly clocks: MockClockService,
    private readonly seed: PreviewSeedService,
  ) {
    this.enabled = isPreviewOnly(config);
    this.idleDays = config.get('PREVIEW_SANDBOX_IDLE_DAYS', { infer: true });
  }

  /** Deletes the sandboxes idle too long; the ones it deleted. */
  async sweep(): Promise<DataSource[]> {
    if (!this.enabled) {
      return [];
    }
    const before = new Date(this.clock.now().getTime() - this.idleDays * DAY_MS);
    const gone: DataSource[] = [];
    for (const sandbox of await idleSandboxes(this.database.db, before)) {
      if (isSandbox(sandbox) && (await this.remove(sandbox, before))) {
        gone.push(sandbox);
      }
    }
    if (gone.length > 0) {
      this.logger.log(
        `Deleted ${String(gone.length)} sandbox(es) unused for ${String(this.idleDays)} days`,
      );
    }
    return gone;
  }

  /** The sandbox deleted, unless it was used since it was found idle. */
  private async remove(sandbox: DataSource, before: Date): Promise<boolean> {
    const removed = await this.database.db.transaction(async (tx) => {
      const [seen] = await sourced(tx, sandbox)
        .select({ at: previewSandboxes.lastSeenAt })
        .from(previewSandboxes);
      if (seen !== undefined && seen.at >= before) {
        return false;
      }
      await emptyDataSource(tx, sandbox, new Set());
      await this.clocks.realTime(tx, sandbox);
      return true;
    });
    if (removed) {
      this.seed.forget(sandbox);
    }
    return removed;
  }
}
