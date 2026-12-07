import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

import { SERVER_FILE } from './announce.js';
import { lockDataDir } from './lock.js';

/** In PGLITE_DIR: Postgres's own files. */
export const PGDATA = 'pgdata';

/** PGlite, served on a local Postgres socket. */
export interface Served {
  db: PGlite;
  /** postgres://postgres@127.0.0.1:<port>/postgres */
  url: string;
  port: number;
  /** Stops the socket, closes PGlite (which flushes it) and lets go of the lock. */
  close: () => Promise<void>;
}

/** A Postgres URL to a PGlite socket on this machine. */
export const socketUrl = (port: number): string =>
  `postgres://postgres@127.0.0.1:${String(port)}/postgres`;

/**
 * Opens PGLITE_DIR's database for this process alone (lock.ts) and serves it
 * on 127.0.0.1, on a port the system picks, so the app connects to it with
 * DATABASE_URL as to any Postgres: drizzle, the migrations and Graphile
 * Worker unchanged. (The port is the system's pick but for a test's
 * restart, which needs the same URL.) With `announce`, the port goes in server.json while it
 * runs, so the CLI can use this process's server rather than open the data
 * itself (which the lock refuses while this one has it).
 */
export async function serveDataDir(
  dir: string,
  { announce = false, port: listen = 0 } = {},
): Promise<Served> {
  const lock = lockDataDir(dir);
  let db: PGlite | undefined;
  try {
    db = await PGlite.create({ dataDir: join(dir, PGDATA) });
    // The app's pool, Graphile Worker's and a CLI beside them.
    const server = new PGLiteSocketServer({
      db,
      host: '127.0.0.1',
      port: listen,
      maxConnections: 100,
    });
    oneQueryAtATime(server, db);
    await server.start();
    const port = Number(server.getServerConn().split(':').pop());
    const serverFile = join(dir, SERVER_FILE);
    if (announce) {
      writeFileSync(serverFile, `${JSON.stringify({ pid: process.pid, port })}\n`);
    }
    const opened = db;
    return {
      db: opened,
      url: socketUrl(port),
      port,
      close: async () => {
        if (announce) {
          rmSync(serverFile, { force: true });
        }
        await server.stop();
        // A connection closed just now is cleaned up on the next turns of the
        // event loop (pglite-socket's close handler runs in a setImmediate,
        // and may roll a transaction back): let it, before PGlite closes.
        for (let turn = 0; turn < 3; turn += 1) {
          await new Promise((resolve) => {
            setImmediate(resolve);
          });
        }
        await opened.close();
        lock.release();
      },
    };
  } catch (error) {
    await db?.close().catch(() => null);
    lock.release();
    throw error;
  }
}

interface Queue {
  lastHandlerId: number | null;
  enqueue: (
    handlerId: number,
    message: Uint8Array,
    onData: (data: Uint8Array) => void,
  ) => Promise<number>;
  clearQueueForHandler: (handlerId: number) => void;
}

/**
 * PGlite is one session, and its socket server queues each protocol message
 * on its own: outside a transaction, one connection's Parse and Bind can
 * have another's between them, which replaces the unnamed statement ("bind
 * message supplies 1 parameters, but prepared statement requires 3"). The
 * app's few concurrent queries rarely met it; Graphile Worker's runs beside
 * them (two polls at once, two workers) do. So a query (a simple Query, or
 * Parse up to Sync) is let through whole before another connection's starts,
 * as a real Postgres keeps each connection's session apart. Inside a
 * transaction the server already serves only its connection.
 *
 * It reaches into the server's private queue: if a new pglite-socket moves
 * it, this throws at startup rather than corrupting queries later.
 */
export function oneQueryAtATime(socket: PGLiteSocketServer, db: PGlite): void {
  // The server's queue, which it keeps private.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const queue = (socket as unknown as { queryQueue?: Queue }).queryQueue;
  if (queue === undefined || typeof queue.enqueue !== 'function') {
    throw new Error("pglite-socket's query queue isn't where it was: check oneQueryAtATime");
  }
  const enqueue = queue.enqueue.bind(queue);
  const turns = new Turns((handlerId) => db.isInTransaction() && queue.lastHandlerId === handlerId);
  queue.enqueue = async (handlerId, message, onData) => {
    const type = String.fromCodePoint(message[0] ?? 0);
    if (!WITHIN.has(type) && !ENDS.has(type)) {
      return enqueue(handlerId, message, onData);
    }
    await turns.take(handlerId);
    try {
      return await enqueue(handlerId, message, onData);
    } finally {
      if (ENDS.has(type)) {
        turns.release(handlerId);
      }
    }
  };
  // A connection gone mid-query (a CLI's Ctrl-C) mustn't hold the others up.
  const clear = queue.clearQueueForHandler.bind(queue);
  queue.clearQueueForHandler = (handlerId) => {
    clear(handlerId);
    turns.release(handlerId);
  };
}

// Parse, Bind, Describe, Execute, Close, Flush: within a query. Sync ends
// one; a simple Query is one.
const WITHIN = new Set(['P', 'B', 'D', 'E', 'C', 'H']);
const ENDS = new Set(['S', 'Q']);

/** Whose query it is: one connection's at a time, the others waiting. */
class Turns {
  private owner: number | null = null;
  private waiting: (() => void)[] = [];

  /** `inTransaction`: the connection whose transaction is open goes anyway. */
  constructor(private readonly inTransaction: (handlerId: number) => boolean) {}

  async take(handlerId: number): Promise<void> {
    while (this.owner !== null && this.owner !== handlerId && !this.inTransaction(handlerId)) {
      await new Promise<void>((resolve) => {
        this.waiting.push(resolve);
      });
    }
    this.owner ??= handlerId;
  }

  release(handlerId: number): void {
    if (this.owner !== handlerId) {
      return;
    }
    this.owner = null;
    const woken = this.waiting;
    this.waiting = [];
    for (const wake of woken) {
      wake();
    }
  }
}
