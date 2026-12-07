import { Injectable } from '@nestjs/common';
import { and, count, eq, gt, isNotNull, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';

import { Database } from '../core/database/index.js';
import { hashCode } from './code.js';
import type { RefusalReason } from './pairing-audit.service.js';
import { pairingCodes } from './pairing.table.js';

/** Unredeemed rows are deleted this long after they expire. */
const KEEP_EXPIRED_MS = 7 * 24 * 60 * 60_000;

export interface PairingStatus {
  id: string;
  expiresAt: Date;
  redeemedAt: Date | null;
  deviceName: string | null;
}

const unredeemedAt = (now: Date) =>
  and(isNull(pairingCodes.redeemedAt), gt(pairingCodes.expiresAt, now));

/** The pairing_codes table's queries (pairing.table.ts). Times are the app's clock's, given. */
@Injectable()
export class PairingStore {
  constructor(private readonly database: Database) {}

  async insert(values: typeof pairingCodes.$inferInsert) {
    const [row] = await this.database.db.insert(pairingCodes).values(values).returning();
    if (row === undefined) {
      throw new Error('The pairing code was not stored');
    }
    return row;
  }

  /** A key's codes still waiting. */
  async open(keyId: string, now: Date): Promise<number> {
    const [row] = await this.database.db
      .select({ n: count() })
      .from(pairingCodes)
      .where(and(eq(pairingCodes.createdByKeyId, keyId), unredeemedAt(now)));
    return row?.n ?? 0;
  }

  async status(id: string): Promise<PairingStatus | null> {
    if (!z.uuid().safeParse(id).success) {
      return null;
    }
    const [row] = await this.database.db
      .select({
        id: pairingCodes.id,
        expiresAt: pairingCodes.expiresAt,
        redeemedAt: pairingCodes.redeemedAt,
        deviceName: pairingCodes.deviceName,
      })
      .from(pairingCodes)
      .where(eq(pairingCodes.id, id));
    return row ?? null;
  }

  /**
   * Claims a code: sets redeemed_at in the one statement that checks it's
   * unused and unexpired, so of two claims of one code exactly one gets its
   * id back.
   */
  async claim(code: string, now: Date, deviceName: string | null): Promise<string | undefined> {
    const [row] = await this.database.db
      .update(pairingCodes)
      .set({ redeemedAt: now, deviceName })
      .where(and(eq(pairingCodes.codeHash, hashCode(code)), unredeemedAt(now)))
      .returning({ id: pairingCodes.id });
    return row?.id;
  }

  /** The keys redeems made: the phones'. */
  async redeemedKeyIds(): Promise<Set<string>> {
    const rows = await this.database.db
      .select({ keyId: pairingCodes.redeemedKeyId })
      .from(pairingCodes)
      .where(isNotNull(pairingCodes.redeemedKeyId));
    return new Set(rows.flatMap((row) => (row.keyId === null ? [] : [row.keyId])));
  }

  async setRedeemedKey(id: string, keyId: string): Promise<void> {
    await this.database.db
      .update(pairingCodes)
      .set({ redeemedKeyId: keyId })
      .where(eq(pairingCodes.id, id));
  }

  /** For the trail only: why a code didn't claim. */
  async whyRefused(code: string | null, now: Date): Promise<RefusalReason> {
    if (code === null) {
      return 'malformed';
    }
    const [row] = await this.database.db
      .select({ redeemedAt: pairingCodes.redeemedAt, expiresAt: pairingCodes.expiresAt })
      .from(pairingCodes)
      .where(eq(pairingCodes.codeHash, hashCode(code)));
    if (row === undefined) {
      return 'unknown';
    }
    if (row.redeemedAt !== null) {
      return 'used';
    }
    // Unused and unexpired, yet not claimed: another redeem's, just now.
    return row.expiresAt <= now ? 'expired' : 'used';
  }

  /** Ends every unredeemed bootstrap code now. */
  async cancelBootstrap(now: Date): Promise<void> {
    await this.database.db
      .update(pairingCodes)
      .set({ expiresAt: now })
      .where(and(eq(pairingCodes.kind, 'bootstrap'), unredeemedAt(now)));
  }

  async everRedeemed(): Promise<boolean> {
    const rows = await this.database.db
      .select({ id: pairingCodes.id })
      .from(pairingCodes)
      .where(isNotNull(pairingCodes.redeemedAt))
      .limit(1);
    return rows.length > 0;
  }

  /** Unredeemed codes a week past their expiry. */
  async prune(now: Date): Promise<void> {
    await this.database.db
      .delete(pairingCodes)
      .where(
        and(
          isNull(pairingCodes.redeemedAt),
          lt(pairingCodes.expiresAt, new Date(now.getTime() - KEEP_EXPIRED_MS)),
        ),
      );
  }
}
