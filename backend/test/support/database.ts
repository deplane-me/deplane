import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

import { oneQueryAtATime } from '../../src/pglite/server.js';

// The e2e tests' database: Postgres itself (compiled to WebAssembly, by
// PGlite), in the test process, behind a real Postgres socket. The app
// connects to it with DATABASE_URL like any other, so the tests run the same
// pg driver and the same migrations as production, without Docker. Each test
// file gets its own, empty.
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 0, maxConnections: 10 });
oneQueryAtATime(server, db);
await server.start();
const address = server.getServerConn();
process.env.DATABASE_URL = `postgres://postgres@${address}/postgres`;

// A connection the app closed just before is cleaned up on the next turn of
// the event loop (pglite-socket's close handler runs in a setImmediate, and
// reads the database): one turn first, or it reads a closed database and
// rejects unhandled. Seen with the Iroh e2e test (iroh.e2e-spec.ts).
afterAll(async () => {
  await server.stop();
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  await db.close();
});
