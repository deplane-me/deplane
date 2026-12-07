import { randomBytes } from 'node:crypto';
import { createServer, type Server, type ServerResponse } from 'node:http';

import { pairingPage } from './page.js';
import type { CreatedPairing } from './pairing.service.js';
import type { PairingStatus } from './pairing.store.js';

/** How `cli pair --serve` ended. */
export type ServeEnd = 'redeemed' | 'expired' | 'stopped';

export interface ServeOptions {
  pairing: CreatedPairing;
  host: string;
  port: number;
  /** The code's status now (PairingService.status). */
  status: () => Promise<PairingStatus | null>;
  now: () => Date;
  /** How often the status is asked. */
  pollMs?: number;
  /** How long the page stays up after the redeem, so it can say "Paired with …". */
  graceMs?: number;
  /** The token in the page's path, off loopback; random unless a test gives one. */
  token?: string;
}

export interface Serving {
  /** The page's address, as bound (its path the token, off loopback). */
  url: string;
  /** Who redeemed it, once someone has. */
  pairedWith: () => string | null;
  /** Settles when it ends: redeemed (after the grace), expired, or stopped. */
  done: Promise<ServeEnd>;
  stop: () => void;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

/** Never cached, never framed, nothing loaded from anywhere. */
const HEADERS = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

function answer(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8` });
  res.end(body);
}

/**
 * `cli pair --serve`: a small temporary web server showing the pairing page
 * (page.ts), for a machine with no screen (a Pi), reached through
 * `ssh -L` or `kubectl port-forward`. On loopback (the default) the page is
 * at /; on any other host only at /<128-bit token>, and every other path is
 * a 404. It ends after the redeem (and a few seconds' grace), at expiry, or
 * when stopped (Ctrl-C).
 */
export async function servePairing(options: ServeOptions): Promise<Serving> {
  const { pairing, host, now } = options;
  const path = LOOPBACK.has(host) ? '/' : `/${options.token ?? randomBytes(16).toString('hex')}`;
  const state: { pairedWith: string | null } = { pairedWith: null };
  const server = createServer((req, res) => {
    const asked = new URL(req.url ?? '/', 'http://pair').pathname;
    if (req.method !== 'GET' || asked !== path) {
      answer(res, 404, 'text/plain', 'Not found\n');
      return;
    }
    answer(res, 200, 'text/html', pairingPage(pairing, { now: now(), ...state }));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, host, resolve);
  });
  const address = server.address();
  const bound = typeof address === 'object' && address !== null ? address.port : options.port;
  const shown = host.includes(':') ? `[${host}]` : host;
  const { done, finish } = watch(server, options, state);
  return {
    url: `http://${shown}:${bound}${path}`,
    pairedWith: () => state.pairedWith,
    done,
    stop: () => {
      finish('stopped');
    },
  };
}

/** Asks the code's status every pollMs; closes the server when it's redeemed (after the grace) or expired. */
function watch(server: Server, options: ServeOptions, state: { pairedWith: string | null }) {
  const { pairing, status, now, pollMs = 1000, graceMs = 5000 } = options;
  let resolve: ((end: ServeEnd) => void) | undefined;
  const done = new Promise<ServeEnd>((settle) => {
    resolve = settle;
  });
  let finished = false;
  const finish = (end: ServeEnd) => {
    if (finished) {
      return;
    }
    finished = true;
    clearInterval(timer);
    server.close();
    server.closeAllConnections();
    resolve?.(end);
  };
  const check = async () => {
    if (state.pairedWith !== null) {
      return;
    }
    const current = await status().catch(() => null);
    if (current !== null && current.redeemedAt !== null) {
      state.pairedWith = current.deviceName ?? 'a phone';
      setTimeout(() => {
        finish('redeemed');
      }, graceMs).unref();
    } else if (now() >= pairing.expiresAt) {
      finish('expired');
    }
  };
  const timer = setInterval(() => {
    void check();
  }, pollMs);
  return { done, finish };
}
