import { parseArgs } from 'node:util';

import { z } from 'zod';

import { Clock } from '../clock.js';
import { withApp } from './cli-app.js';
import { runDevices, runPairingStatus } from './lookup-cli.js';
import { CONSOLE, type PairingCommand, pairingJson, type PairOutput } from './output.js';
import { type CreatedPairing, PairingService } from './pairing.service.js';
import { servePairing, type ServeEnd, type ServeOptions } from './serve.js';
import { pairingText } from './text.js';

const Args = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    serve: z.boolean(),
    port: z.coerce.number().int().min(0).max(65_535),
    host: z.string().min(1),
    json: z.boolean(),
  })
  .refine((args) => !(args.json && args.serve), {
    message: '--json and --serve don’t go together: with --json, show the code yourself',
  });

/** For tests: how long --serve waits between looks at the code, and after the redeem. */
interface ServeTimings {
  pollMs?: number;
  graceMs?: number;
  /** Called once the page is up, with its address (the tests fetch it). */
  onServing?: (url: string) => void;
}

/**
 * `cli pair`, `cli pairing status <id>` and `cli devices` (lookup-cli.ts),
 * each with --json for a program (output.ts). What cli.ts runs once the
 * database is started.
 */
export async function runPairingCommand(
  command: PairingCommand,
  args: string[],
  output: PairOutput = CONSOLE,
): Promise<void> {
  if (command === 'pair') {
    await runPair(args, output);
  } else if (command === 'pairing') {
    await runPairingStatus(args, output);
  } else {
    await runDevices(args, output);
  }
}

/**
 * `cli pair [--name <device>] [--serve [--port 8099] [--host 127.0.0.1]] [--json]`,
 * against DATABASE_URL: makes a pairing code (PAIRING-CONTRACT.md, "CLI"),
 * with no key behind it, and prints its link, the grouped code, when it
 * expires and a QR code, to this terminal only (never the server's logs).
 * The link holds no key: the phone redeems the code for its own. With
 * --serve, a temporary web page shows the same (serve.ts) until it's used.
 * With --json, only `{id, code, link, ticket, url, expiresAt}`, one line on
 * stdout, for a program to show (not with --serve).
 */
export async function runPair(
  args: string[],
  output = CONSOLE,
  timings: ServeTimings = {},
): Promise<ServeEnd | undefined> {
  const { values } = parseArgs({
    args,
    options: {
      name: { type: 'string' },
      serve: { type: 'boolean', default: false },
      port: { type: 'string', default: '8099' },
      host: { type: 'string', default: '127.0.0.1' },
      json: { type: 'boolean', default: false },
    },
  });
  const options = Args.parse(values);
  const end = await withApp(options.json, async (app) => {
    const pairing = app.get(PairingService);
    const clock = app.get(Clock);
    const created = await pairing.create({
      kind: 'cli',
      name: options.name ?? null,
      createdByKeyId: null,
    });
    if (options.json) {
      // Not with --serve (Args), so this is all.
      output.out(JSON.stringify(pairingJson(created)));
    } else {
      const { qr, lines } = pairingText(created, clock.now());
      output.err(qr);
      lines.forEach((line) => {
        output.err(line);
      });
      output.out(created.link);
    }
    return options.serve
      ? serve(created, { ...options, ...timings }, output, {
          status: () => pairing.status(created.id),
          now: () => clock.now(),
        })
      : undefined;
  });
  return end;
}

async function serve(
  created: CreatedPairing,
  options: z.infer<typeof Args> & ServeTimings,
  output: PairOutput,
  ask: Pick<ServeOptions, 'status' | 'now'>,
): Promise<ServeEnd> {
  const serving = await servePairing({ pairing: created, ...options, ...ask });
  const port = new URL(serving.url).port;
  output.err(`The pairing page: ${serving.url} (until it's used or expires; Ctrl-C to stop).`);
  if (new URL(serving.url).pathname === '/') {
    output.err('It listens on this machine only. From your computer:');
    output.err(`  kubectl -n deplane port-forward deploy/deplane ${port}:${port}`);
    output.err(`  ssh -L ${port}:127.0.0.1:${port} <this machine>`);
    output.err(`then open http://localhost:${port}/`);
  } else {
    output.err('Anyone who has that whole address can see the code: keep it to yourself.');
  }
  options.onServing?.(serving.url);
  const stop = () => {
    serving.stop();
  };
  process.once('SIGINT', stop);
  try {
    const end = await serving.done;
    output.err(
      end === 'redeemed'
        ? `Paired with ${serving.pairedWith() ?? 'a phone'}.`
        : end === 'expired'
          ? 'The code expired. Run `cli pair` again for another.'
          : 'Stopped. The code still works until it expires.',
    );
    return end;
  } finally {
    process.off('SIGINT', stop);
  }
}
