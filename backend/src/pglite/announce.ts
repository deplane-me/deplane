import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';

import { z } from 'zod';

import { isAlive, lockPid } from './lock.js';

/** In PGLITE_DIR, while a server runs: its pid and port, for the CLI (cli.ts). */
export const SERVER_FILE = 'server.json';

/** What server.json holds (server.ts writes it). */
export const ServerFile = z.object({
  pid: z.number().int().positive(),
  port: z.number().int().positive(),
});

/**
 * The port of the server that has the directory, if one is running and
 * answers: server.json's process is the lock's, alive, and its port takes a
 * connection. A server.json left by a killed one is ignored.
 */
export async function runningServer(dir: string): Promise<number | undefined> {
  let announced: z.infer<typeof ServerFile>;
  try {
    announced = ServerFile.parse(JSON.parse(readFileSync(join(dir, SERVER_FILE), 'utf8')));
  } catch {
    return undefined;
  }
  if (lockPid(dir) !== announced.pid || !isAlive(announced.pid)) {
    return undefined;
  }
  return (await answers(announced.port)) ? announced.port : undefined;
}

function answers(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ host: '127.0.0.1', port, timeout: 1000 });
    const end = (ok: boolean) => {
      socket.destroy();
      done(ok);
    };
    socket.once('connect', () => {
      end(true);
    });
    socket.once('error', () => {
      end(false);
    });
    socket.once('timeout', () => {
      end(false);
    });
  });
}
