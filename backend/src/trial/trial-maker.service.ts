import { Injectable } from '@nestjs/common';
import { and, count, eq, gt, sql } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { Database } from '../core/database/index.js';
import { pairedKeyName } from '../pairing/code.js';
import { type MadeKey, UserKeys } from '../users/user-keys.js';
import { users } from '../users/users.table.js';
import { DAY } from './new-trials.js';

/** A trial just started: its key, shown only now, and who it is. */
export interface StartedTrial extends MadeKey {
  user: { id: string; name: string; role: 'MEMBER' };
}

/** What a trial with no device name is called on the owner's People page. */
const NO_NAME = 'Trial';

/** Makes a trial's user and key, up to so many a day (trials.service.ts says who may). */
@Injectable()
export class TrialMaker {
  constructor(
    private readonly database: Database,
    private readonly keys: UserKeys,
    private readonly trail: AuditTrail,
  ) {}

  /**
   * The user and their key, in one transaction; undefined when the day's
   * `perDay` new trials are used up. They're counted from the users
   * themselves, removed ones too, behind a lock, so neither a restart nor
   * trials starting at once let more through.
   */
  async make(
    deviceName: string | null,
    now: Date,
    perDay: number,
  ): Promise<StartedTrial | undefined> {
    const name = deviceName ?? NO_NAME;
    const made = await this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('trials_new'))`);
      const [today] = await tx
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.trial, true), gt(users.createdAt, new Date(now.getTime() - DAY))));
      if ((today?.n ?? 0) >= perDay) {
        return null;
      }
      const id = await this.keys.newMember(tx, name, { trial: true, createdAt: now });
      const key = await this.keys.newKey(tx, id, pairedKeyName(deviceName));
      return { ...key, user: { id, name, role: 'MEMBER' as const } };
    });
    if (made === null) {
      return undefined;
    }
    await this.trail.record({
      kind: 'trial.started',
      summary: `Trial started: ${name} (key ${made.keyId})`,
      detail: { userId: made.user.id, keyId: made.keyId },
    });
    return made;
  }
}
