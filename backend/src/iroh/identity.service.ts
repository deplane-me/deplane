import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import { irohIdentity } from './iroh.table.js';

/**
 * The backend's Iroh secret key, from its database (iroh.table.ts): read, or
 * made and stored the first time. Two pods starting together (a rollout's
 * surge) both insert with ON CONFLICT DO NOTHING and both read back the one
 * that won, so they never end up with different identities.
 *
 * An Ed25519 secret key is any 32 random bytes, so making one needs no Iroh:
 * the native module loads only where an endpoint is bound or a ticket made.
 */
@Injectable()
export class IrohIdentity {
  constructor(private readonly database: Database) {}

  /** The secret key's 32 bytes, as Iroh takes them (an array of numbers). */
  async secretKey(): Promise<number[]> {
    const db = this.database.db;
    await db
      .insert(irohIdentity)
      .values({ id: 1, secretKey: randomBytes(32).toString('hex') })
      .onConflictDoNothing();
    const [row] = await db.select().from(irohIdentity).where(eq(irohIdentity.id, 1));
    if (row === undefined) {
      throw new Error('The Iroh identity was not stored');
    }
    return [...Buffer.from(row.secretKey, 'hex')];
  }
}
