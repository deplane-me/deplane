import request from 'supertest';
import { z } from 'zod';

import { runPairingCommand } from '../src/pairing/cli.js';
import { type PairingCommand, runJson } from '../src/pairing/output.js';
import { startApp, type TestApp } from './support/app.js';

// The pairing commands' --json (src/pairing/output.ts), as a program (the
// Mac app, platforms/macos/) reads them: one JSON line on stdout, the shapes
// its decoder (App/Models/CLIOutput.swift) expects, an error as
// {"error","message"} with a non-zero exit. In PGlite mode, through the
// running server and on the directory: test/pglite.e2e-spec.ts.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.PUBLIC_URL = 'https://deplane.example.com/';
});

const Instant = z.iso.datetime();

const Created = z.strictObject({
  id: z.uuid(),
  code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/u),
  link: z.string().startsWith('deplane://pair?'),
  ticket: z.string().nullable(),
  url: z.string().nullable(),
  expiresAt: Instant,
});
const Status = z.strictObject({
  id: z.uuid(),
  expiresAt: Instant,
  redeemedAt: Instant.nullable(),
  deviceName: z.string().nullable(),
});
const Devices = z.array(
  z.strictObject({
    keyId: z.string(),
    name: z.string(),
    createdAt: Instant,
    lastUsedAt: Instant.nullable(),
  }),
);
const Failure = z.strictObject({ error: z.string(), message: z.string() });

/** `cli <command> <args>`, as cli.ts runs it with --json: its exit status, its stdout and stderr. */
async function cli(command: PairingCommand, args: string[]) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const status = await runJson((output) => runPairingCommand(command, args, output), {
    out: (line) => {
      stdout.push(line);
    },
    err: (line) => {
      stderr.push(line);
    },
  });
  return { status, stdout, stderr };
}

/** The one line a --json command printed, parsed. */
function answerOf(stdout: string[]): unknown {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout.join(''));
}

describe('the pairing commands’ --json (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('makes a code, says when it’s redeemed, and lists the device', async () => {
    const made = await cli('pair', ['--json', '--name', 'kitchen iPad']);
    expect(made.status).toBe(0);
    expect(made.stderr).toEqual([]);
    const pairing = Created.parse(answerOf(made.stdout));
    expect(new URL(pairing.link).searchParams.get('code')).toBe(pairing.code);
    expect(pairing.url).toBe('https://deplane.example.com');

    const waiting = await cli('pairing', ['status', pairing.id, '--json']);
    expect(waiting.status).toBe(0);
    expect(Status.parse(answerOf(waiting.stdout))).toEqual({
      id: pairing.id,
      expiresAt: pairing.expiresAt,
      redeemedAt: null,
      deviceName: null,
    });

    const redeem = await request(t.app.getHttpServer())
      .post('/api/pair')
      .send({ code: pairing.code, deviceName: 'iPad' })
      .expect(200);
    const { keyId } = z.object({ keyId: z.string() }).parse(redeem.body);

    const redeemed = Status.parse(
      answerOf((await cli('pairing', ['status', pairing.id, '--json'])).stdout),
    );
    expect(redeemed.deviceName).toBe('iPad');
    expect(redeemed.redeemedAt).not.toBeNull();

    const devices = await cli('devices', ['--json']);
    expect(devices.status).toBe(0);
    const listed = Devices.parse(answerOf(devices.stdout));
    expect(listed.find((device) => device.keyId === keyId)?.name).toBe('phone: iPad');
  });

  it('answers a failure as one JSON line too, with a non-zero exit', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'not-an-id']) {
      const unknown = await cli('pairing', ['status', id, '--json']);
      expect(unknown.status).toBe(1);
      const failure = Failure.parse(answerOf(unknown.stdout));
      expect(failure.error).toBe('NOT_FOUND');
      expect(failure.message).toContain(id);
    }
    const serve = await cli('pair', ['--json', '--serve']);
    expect(serve.status).toBe(2);
    const refused = Failure.parse(answerOf(serve.stdout));
    expect(refused.error).toBe('BAD_INPUT');
    expect(refused.message).toContain('--serve');
    const usage = await cli('pairing', ['status', '--json']);
    expect(usage.status).toBe(2);
    expect(Failure.parse(answerOf(usage.stdout)).error).toBe('BAD_INPUT');
  });
});
