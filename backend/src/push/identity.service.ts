import { randomBytes } from 'node:crypto';

import { serverKeyOf, signedHeaders } from '@deplane/apns';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import { pushIdentity } from './push.table.js';

/**
 * This server's key at the push relay (push.table.ts' push_identity): read,
 * or made and stored the first time. Two pods starting together both insert
 * with ON CONFLICT DO NOTHING and read back the one that won. Its public key
 * is `pushRegistration.serverKey`, which the app binds its handles to; every
 * request to the relay is signed with it (relay/README.md, "Server
 * identity").
 */
@Injectable()
export class PushIdentity {
  private seedOnce: Promise<string> | undefined;

  constructor(private readonly database: Database) {}

  /** The public key, base64url: who this server is to the relay. */
  async publicKey(): Promise<string> {
    return serverKeyOf(await this.seed()).publicKey;
  }

  /** The headers that sign a request to the relay (Deplane-Server, -Timestamp, -Signature). */
  async sign(
    request: { method: string; path: string; body: string },
    now: Date,
  ): Promise<Record<string, string>> {
    return signedHeaders(await this.seed(), request, now.getTime() / 1000);
  }

  private seed(): Promise<string> {
    this.seedOnce ??= this.stored().catch((error: unknown) => {
      // Not kept: the next ask tries again.
      this.seedOnce = undefined;
      throw error;
    });
    return this.seedOnce;
  }

  private async stored(): Promise<string> {
    const db = this.database.db;
    await db
      .insert(pushIdentity)
      .values({ id: 1, secretKey: randomBytes(32).toString('hex') })
      .onConflictDoNothing();
    const [row] = await db.select().from(pushIdentity).where(eq(pushIdentity.id, 1));
    if (row === undefined) {
      throw new Error('The push identity was not stored');
    }
    return row.secretKey;
  }
}
