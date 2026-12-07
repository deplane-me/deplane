import { Injectable, Logger } from '@nestjs/common';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { previewSandboxes, sourced } from '../sourced/gate.js';
import { forgetPast } from './rate-limit.js';

// When each sandbox was last used (preview_sandboxes), for the idle
// sandboxes' cleanup (cleanup.service.ts): written by access/access.ts for
// every request with X-Deplane-Device, at most once a minute a sandbox, so a
// restart keeps it and a busy sandbox costs one small write a minute.

/** How often a sandbox's last use is written, at most. */
const EVERY_MS = 60_000;
/** The sandboxes this process remembers writing, at most (least recently written forgotten). */
const MAX_REMEMBERED = 100_000;

@Injectable()
export class SandboxSeen {
  private readonly logger = new Logger(SandboxSeen.name);
  /** When this process last wrote each sandbox's, by the real clock. */
  private readonly written = new Map<DataSource, number>();

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
  ) {}

  /** Notes the sandbox used now, unless it was in the last minute. Never throws: a request isn't refused for it. */
  async note(dataSource: DataSource): Promise<void> {
    const now = this.clock.now();
    const last = this.written.get(dataSource);
    if (last !== undefined && now.getTime() - last < EVERY_MS) {
      return;
    }
    this.written.delete(dataSource);
    this.written.set(dataSource, now.getTime());
    forgetPast(this.written, MAX_REMEMBERED);
    try {
      await sourced(this.database.db, dataSource)
        .insert(previewSandboxes)
        .values({ firstSeenAt: now, lastSeenAt: now })
        .onConflictDoUpdate({ target: previewSandboxes.dataSource, set: { lastSeenAt: now } });
    } catch (error) {
      this.written.delete(dataSource);
      this.logger.warn(`Couldn't note ${dataSource} used: ${String(error)}`);
    }
  }
}
