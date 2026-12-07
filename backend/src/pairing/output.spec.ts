import { parseArgs } from 'node:util';

import { z } from 'zod';

import { badInput, FlightsError, notFound } from '../errors.js';
import { DataDirInUse } from '../pglite/lock.js';
import { runPair } from './cli.js';
import { runPairingStatus } from './lookup-cli.js';
import {
  deviceJson,
  errorJson,
  exitCodeOf,
  isPairingCommand,
  type PairOutput,
  pairingJson,
  runJson,
  runPlain,
  statusJson,
} from './output.js';

const EXPIRES = new Date('2026-11-27T20:10:00.250Z');

/** An output that keeps what's printed. */
function captured(): PairOutput & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    out: (line) => {
      stdout.push(line);
    },
    err: (line) => {
      stderr.push(line);
    },
  };
}

describe('the pairing commands’ JSON', () => {
  it('gives a new code as createPairing does, instants to the second', () => {
    expect(
      pairingJson({
        id: 'id',
        code: 'K7QM-3XPD-9T4B',
        link: 'deplane://pair?code=K7QM-3XPD-9T4B',
        ticket: null,
        url: null,
        expiresAt: EXPIRES,
      }),
    ).toEqual({
      id: 'id',
      code: 'K7QM-3XPD-9T4B',
      link: 'deplane://pair?code=K7QM-3XPD-9T4B',
      ticket: null,
      url: null,
      expiresAt: '2026-11-27T20:10:00Z',
    });
  });

  it('gives a status with nulls until it’s redeemed', () => {
    expect(
      statusJson({ id: 'id', expiresAt: EXPIRES, redeemedAt: null, deviceName: null }),
    ).toEqual({ id: 'id', expiresAt: '2026-11-27T20:10:00Z', redeemedAt: null, deviceName: null });
    expect(
      statusJson({
        id: 'id',
        expiresAt: EXPIRES,
        redeemedAt: new Date('2026-11-27T20:03:00Z'),
        deviceName: 'iPad',
      }),
    ).toMatchObject({ redeemedAt: '2026-11-27T20:03:00Z', deviceName: 'iPad' });
  });

  it('gives a device without `current`', () => {
    const device = {
      keyId: 'k',
      name: 'phone: iPad',
      createdAt: EXPIRES,
      lastUsedAt: null,
      current: false,
      paired: true,
    };
    expect(deviceJson(device)).toEqual({
      keyId: 'k',
      name: 'phone: iPad',
      createdAt: '2026-11-27T20:10:00Z',
      lastUsedAt: null,
    });
    expect(deviceJson({ ...device, lastUsedAt: EXPIRES }).lastUsedAt).toBe('2026-11-27T20:10:00Z');
  });

  it('knows its commands', () => {
    expect(
      ['pair', 'pairing', 'devices', 'api-keys', undefined].map((command) =>
        isPairingCommand(command),
      ),
    ).toEqual([true, true, true, false, false]);
  });
});

/** What parseArgs throws for an option it doesn't know. */
function parseError(): unknown {
  try {
    parseArgs({ args: ['--nope'], options: {} });
  } catch (error) {
    return error;
  }
  throw new Error('parseArgs took --nope');
}

describe('a pairing command’s error, for a program', () => {
  it('has a code to switch on and a sentence', () => {
    expect(errorJson(notFound('No such code.'))).toEqual({
      error: 'NOT_FOUND',
      message: 'No such code.',
    });
    expect(errorJson(new FlightsError('RATE_LIMITED', 'Wait.')).error).toBe('RATE_LIMITED');
    const locked = errorJson(new DataDirInUse('/data', 42));
    expect(locked.error).toBe('DATABASE_LOCKED');
    expect(locked.message).toContain('in use by process 42');
    const unknown = errorJson(parseError());
    expect(unknown.error).toBe('BAD_INPUT');
    expect(unknown.message).toContain('--nope');
    const zod = errorJson(z.object({ port: z.number() }).safeParse({ port: 'x' }).error);
    expect(zod.error).toBe('BAD_INPUT');
    expect(zod.message).toMatch(/^--port: /u);
    expect(errorJson(z.string().safeParse(1).error).message).not.toContain('--');
    expect(errorJson(new Error('Config validation error: PGLITE_DIR')).error).toBe(
      'CONFIG_INVALID',
    );
    expect(errorJson(new Error('boom'))).toEqual({ error: 'INTERNAL', message: 'boom' });
    expect(errorJson('thrown')).toEqual({ error: 'INTERNAL', message: 'thrown' });
  });

  it('exits 2 for a wrong command line, else 1', () => {
    expect(exitCodeOf('BAD_INPUT')).toBe(2);
    expect(exitCodeOf('NOT_FOUND')).toBe(1);
  });
});

describe('runJson', () => {
  it('leaves stdout to the answer: anything else printed goes to stderr', async () => {
    const output = captured();
    const log = console.log;
    const status = await runJson((o) => {
      console.log('a notice', 3);
      console.warn('a warning');
      o.out('{"ok":true}');
      return Promise.resolve();
    }, output);
    expect(status).toBe(0);
    expect(output.stdout).toEqual(['{"ok":true}']);
    expect(output.stderr).toEqual(['a notice 3', 'a warning']);
    expect(console.log).toBe(log);
  });

  it('answers an error as one JSON line, with its exit status', async () => {
    const output = captured();
    await expect(
      runJson(() => Promise.reject(badInput('Usage: cli pairing status <id> [--json]')), output),
    ).resolves.toBe(2);
    expect(output.stdout.map((line) => JSON.parse(line) as unknown)).toEqual([
      { error: 'BAD_INPUT', message: 'Usage: cli pairing status <id> [--json]' },
    ]);
  });
});

describe('runPlain', () => {
  it('says an expected error in a sentence on stderr', async () => {
    const output = captured();
    await expect(runPlain(() => Promise.reject(notFound('No such code.')), output)).resolves.toBe(
      1,
    );
    expect(output).toMatchObject({ stdout: [], stderr: ['No such code.'] });
    await expect(runPlain(() => Promise.resolve(), output)).resolves.toBe(0);
  });

  it('throws anything else as it is', async () => {
    await expect(runPlain(() => Promise.reject(new Error('boom')), captured())).rejects.toThrow(
      'boom',
    );
  });
});

describe('the pairing commands’ arguments', () => {
  it('refuses --json with --serve, before touching the database', async () => {
    const error: unknown = await runPair(['--json', '--serve'], captured()).catch(
      (thrown: unknown) => thrown,
    );
    const answer = errorJson(error);
    expect(answer.error).toBe('BAD_INPUT');
    expect(answer.message).toContain('--json and --serve');
  });

  it('wants `status <id>` after `pairing`', async () => {
    for (const args of [[], ['status'], ['show', 'x'], ['status', 'a', 'b']]) {
      await expect(runPairingStatus(args, captured())).rejects.toThrow(
        'Usage: cli pairing status <id> [--json]',
      );
    }
  });
});
