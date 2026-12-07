import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import { serverIdentity } from './server.table.js';

/**
 * This server's id (SERVERS-CONTRACT.md, `serverInfo.id`), from the database
 * (server.table.ts: read, or made the first time; two pods starting together
 * both insert with ON CONFLICT DO NOTHING and read back the one that won).
 * serverInfo answers it, `myFlights` carries it as `serverId`, and every
 * push carries it as `server` (apns.service.ts), so the app can tell which
 * server a saved copy or a push came from.
 */
@Injectable()
export class ServerId {
  private idOnce: Promise<string> | undefined;

  constructor(private readonly database: Database) {}

  /** The id, made once for this database and kept. */
  id(): Promise<string> {
    this.idOnce ??= this.stored().catch((error: unknown) => {
      // Not kept: the next ask tries again.
      this.idOnce = undefined;
      throw error;
    });
    return this.idOnce;
  }

  private async stored(): Promise<string> {
    const db = this.database.db;
    await db.insert(serverIdentity).values({ id: 1, serverId: randomUUID() }).onConflictDoNothing();
    const [row] = await db.select().from(serverIdentity).where(eq(serverIdentity.id, 1));
    if (row === undefined) {
      throw new Error('The server’s id was not stored');
    }
    return row.serverId;
  }
}
