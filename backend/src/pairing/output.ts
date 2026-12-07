import { ZodError } from 'zod';

import { FlightsError } from '../errors.js';
import { DataDirInUse } from '../pglite/lock.js';
import { isoSeconds } from '../time.js';
import type { PairedDevice } from './devices.service.js';
import type { CreatedPairing } from './pairing.service.js';
import type { PairingStatus } from './pairing.store.js';

// How `cli pair`, `cli pairing status` and `cli devices` print: for a person
// (prose, a QR code), or with --json for a program (the Mac app that runs the
// backend and shows the QR code itself): one JSON line on stdout and nothing
// else there, diagnostics on stderr. Imports nothing that reads the
// environment: cli.ts loads it before the database is started.

/** Where a pairing command prints: what it answers to `out` (stdout), the rest to `err` (stderr). */
export interface PairOutput {
  out: (line: string) => void;
  err: (line: string) => void;
}

export const CONSOLE: PairOutput = {
  out: (line) => {
    console.log(line);
  },
  err: (line) => {
    console.error(line);
  },
};

/** The commands that take --json. */
const PAIRING_COMMANDS = ['pair', 'pairing', 'devices'] as const;
export type PairingCommand = (typeof PAIRING_COMMANDS)[number];

export const isPairingCommand = (command: string | undefined): command is PairingCommand =>
  PAIRING_COMMANDS.some((each) => each === command);

/** `cli pair --json`: the code just made, as createPairing answers it. */
export const pairingJson = (created: CreatedPairing) => ({
  id: created.id,
  code: created.code,
  link: created.link,
  ticket: created.ticket,
  url: created.url,
  expiresAt: isoSeconds(created.expiresAt),
});

/** `cli pairing status <id> --json`: as GraphQL's `pairing(id)`. */
export const statusJson = (status: PairingStatus) => ({
  id: status.id,
  expiresAt: isoSeconds(status.expiresAt),
  redeemedAt: status.redeemedAt === null ? null : isoSeconds(status.redeemedAt),
  deviceName: status.deviceName,
});

/** `cli devices --json`: one of GraphQL's `pairedDevices`, without `current` (the CLI has no key). */
export const deviceJson = (device: PairedDevice) => ({
  keyId: device.keyId,
  name: device.name,
  createdAt: isoSeconds(device.createdAt),
  lastUsedAt: device.lastUsedAt === null ? null : isoSeconds(device.lastUsedAt),
});

/** What went wrong, for a program: a code it can switch on and a sentence it can show. */
export function errorJson(error: unknown): { error: string; message: string } {
  if (error instanceof FlightsError) {
    return { error: error.code, message: error.message };
  }
  if (error instanceof DataDirInUse) {
    return { error: 'DATABASE_LOCKED', message: error.message };
  }
  if (error instanceof ZodError || isParseArgsError(error)) {
    return { error: 'BAD_INPUT', message: messageOf(error) };
  }
  const message = messageOf(error);
  if (message.startsWith('Config validation error')) {
    return { error: 'CONFIG_INVALID', message };
  }
  return { error: 'INTERNAL', message };
}

/** The exit status for an error code: 2 for a wrong command line (as `cli pglite` does), else 1. */
export const exitCodeOf = (code: string): number => (code === 'BAD_INPUT' ? 2 : 1);

const isParseArgsError = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  typeof error.code === 'string' &&
  error.code.startsWith('ERR_PARSE_ARGS_');

function messageOf(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues
      .map((issue) =>
        issue.path.length === 0 ? issue.message : `--${issue.path.join('.')}: ${issue.message}`,
      )
      .join('; ');
  }
  return error instanceof Error ? error.message : String(error);
}

const STDOUT: PairOutput = {
  out: (line) => {
    process.stdout.write(`${line}\n`);
  },
  err: (line) => {
    process.stderr.write(`${line}\n`);
  },
};

/**
 * Runs a command for a program (--json): its one answer on stdout, an error
 * as `{"error","message"}` there too. Anything else that would print to
 * stdout meanwhile (a console.log, a library's notice) goes to stderr, so the
 * line on stdout is all a program reads. Returns the exit status.
 */
export async function runJson(
  work: (output: PairOutput) => Promise<void>,
  output: PairOutput = STDOUT,
): Promise<number> {
  const saved = { log: console.log, info: console.info, warn: console.warn, debug: console.debug };
  const aside = (...args: unknown[]) => {
    output.err(args.map(String).join(' '));
  };
  Object.assign(console, { log: aside, info: aside, warn: aside, debug: aside });
  try {
    await work(output);
    return 0;
  } catch (error) {
    const answer = errorJson(error);
    output.out(JSON.stringify(answer));
    return exitCodeOf(answer.error);
  } finally {
    Object.assign(console, saved);
  }
}

/**
 * Runs a command for a person: an error we expect (a wrong id, a wrong
 * option, the data in use) as its sentence on stderr, anything else thrown
 * as it is. Returns the exit status.
 */
export async function runPlain(
  work: (output: PairOutput) => Promise<void>,
  output: PairOutput = CONSOLE,
): Promise<number> {
  try {
    await work(output);
    return 0;
  } catch (error) {
    const answer = errorJson(error);
    if (answer.error === 'INTERNAL' || answer.error === 'CONFIG_INVALID') {
      throw error;
    }
    output.err(answer.message);
    return exitCodeOf(answer.error);
  }
}
