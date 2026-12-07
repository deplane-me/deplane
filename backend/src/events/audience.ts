import { Injectable } from '@nestjs/common';

import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { watchersOf } from '../sourced/gate.js';
import { Users } from '../users/users.service.js';
import type { Audience } from './change-feed.js';

/**
 * Who a change to a flight is told to on GET /api/events (docs/DESIGN.md,
 * "Users"): the users who have its leg saved, and the user whose key made
 * the change (who may just have taken it off). A change about no leg and by
 * no key is everyone's. Read from the pool, after the change's transaction
 * (PGlite serves one session: it waits for the commit).
 */
@Injectable()
export class FlightsAudience {
  constructor(
    private readonly database: Database,
    private readonly users: Users,
  ) {}

  async of(
    dataSource: DataSource,
    about: { legId: string | null; apiKeyId: string | null },
  ): Promise<Audience> {
    if (about.legId === null && about.apiKeyId === null) {
      return undefined;
    }
    const savers =
      about.legId === null ? [] : await watchersOf(this.database.db, dataSource, [about.legId]);
    const changer = about.apiKeyId === null ? [] : [(await this.users.ofKey(about.apiKeyId)).id];
    return new Set([...savers.map((row) => row.userId), ...changer]);
  }
}
