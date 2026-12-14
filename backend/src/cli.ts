import { isPairingCommand, type PairOutput, runJson, runPlain } from './pairing/output.js';
import { closeServed } from './pglite/served.js';
import { environment, startCliDatabase } from './pglite/start.js';

// Admin tasks from the command line, against DATABASE_URL. For what the API
// can't do for itself: the first key, the one that can create the others.
//
//   npm run cli -- api-keys create --name admin --scope api-keys:manage
//   kubectl exec -n <app> deploy/<app> -- /nodejs/bin/node dist/cli.js \
//     api-keys create --name admin --scope api-keys:manage
//
// (In the cluster the image has no shell or npm, but node runs it.)
//
// And, with no database, what a flight costs under the poll schedule
// (schedule.ts): `npm run schedule -- --hours 5.5`; and the AeroAPI mock beside
// captured FlightAware answers: `npm run cli -- mock-compare <captures dir>`;
// and the mock's invariants over the real answers the database kept:
// `npm run cli -- conformance [--days 30] [--json]`.
//
// And a one-time pairing code for a phone (pairing/cli.ts), its link and a
// QR code, with no key in it: `npm run cli -- pair`, or in the cluster
// `kubectl exec -it -n deplane deploy/deplane -- /nodejs/bin/node dist/cli.js pair`.
// `pair --serve` shows it on a temporary web page too (a headless Pi).
// `pairing status <id>` says whether it's been used, and `devices` lists the
// paired devices. With --json, each prints one JSON line for a program (the
// Mac app that runs the backend and shows the QR code itself).
//
// And who owns the server (users/cli.ts): `users list`, and `users
// make-owner <user> [--merge] [--yes]` for a phone that joined its owner's own
// server as a member; `users rename`, `users disable|enable`.
//
// And an airport's layout from OpenStreetMap, judged as a server would
// (airport-layouts/cli.ts): `layouts check KJFK KLAX`; and every airport this
// server has checked: `layouts list`.
//
// With DATABASE=pglite (pglite/start.ts), each command uses the running
// server's database (PGLITE_DIR/server.json), or opens PGLITE_DIR itself
// when no server has it. `pglite restore <backup>` puts a backup back, with
// the server stopped (docs/server.md, "Run it without Postgres").
//
// The modules are imported after the database is started: ConfigModule reads
// DATABASE_URL when it's imported.
const [command, ...rest] = process.argv.slice(2);
if (command === 'schedule') {
  const { scheduleReport } = await import('./schedule.js');
  console.log(scheduleReport(rest));
} else if (command === 'mock-compare') {
  // The AeroAPI mock beside captured FlightAware answers (aeroapi-mock/TEST-PLAN.md, level 5).
  const { compareCaptures } = await import('./aeroapi-mock/compare.js');
  console.log(compareCaptures(rest[0] ?? '.'));
} else if (command === 'conformance') {
  // The invariants over FlightAware's real answers (aeroapi-mock/TEST-PLAN.md, level 6).
  await startCliDatabase();
  const { default: pg } = await import('pg');
  const { conformanceReport } = await import('./aeroapi-mock/conformance.js');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    console.log(await conformanceReport(client, rest));
  } finally {
    await client.end();
    await closeServed();
  }
} else if (
  command === 'layouts' &&
  ['list', 'matches', 'census', 'sheet'].includes(rest[0] ?? '')
) {
  // What this server has: every airport checked, how flights match them, a
  // census of the layouts, a sheet of them (airport-layouts/list-cli.ts).
  await startCliDatabase();
  try {
    const { runLayoutsDbCommand } = await import('./airport-layouts/list-cli.js');
    process.exitCode = await runLayoutsDbCommand(rest);
  } finally {
    await closeServed();
  }
} else if (command === 'layouts') {
  // An airport's layout from OpenStreetMap, summed up and judged
  // (`layouts check <ICAO...>`: airport-layouts/cli.ts). No database.
  const { runLayoutsCommand } = await import('./airport-layouts/cli.js');
  process.exitCode = await runLayoutsCommand(rest);
} else if (command === 'pglite') {
  await pglite(rest);
} else if (command === 'flightaware') {
  // FlightAware's raw data cleared now: `flightaware sweep` (the daily job's
  // work) or `flightaware purge` (all of it, for a server that stops using
  // FlightAware). retention/cli.ts; docs/flightaware-data.md.
  await startCliDatabase();
  try {
    const { runFlightAwareCommand } = await import('./retention/cli.js');
    process.exitCode = await runFlightAwareCommand(rest);
  } finally {
    await closeServed();
  }
} else if (command === 'users') {
  // Who owns the server, and the users' names and whether they're disabled:
  // `users list`, `users make-owner <user> [--merge]`, `users rename`,
  // `users disable|enable`; a change is a dry run without --yes (users/cli.ts;
  // docs/server.md, "Who owns this server").
  await startCliDatabase();
  try {
    const { runUsersCommand } = await import('./users/cli.js');
    process.exitCode = await runUsersCommand(rest);
  } finally {
    await closeServed();
  }
} else if (isPairingCommand(command)) {
  // `pair`, `pairing status <id>`, `devices`; with --json, one JSON line on
  // stdout (an error too), for a program (pairing/output.ts).
  const work = async (output: PairOutput) => {
    await startCliDatabase();
    try {
      const { runPairingCommand } = await import('./pairing/cli.js');
      await runPairingCommand(command, rest, output);
    } finally {
      await closeServed();
    }
  };
  const status = await (rest.includes('--json') ? runJson(work) : runPlain(work));
  // --serve's server is closed by now; nothing else should hold the process.
  // But stdout first: to a pipe on macOS (the Mac app reading --json) it's
  // written asynchronously, and exit would cut it off.
  await new Promise((resolve) => {
    process.stdout.write('', resolve);
  });
  process.exit(status);
} else {
  await startCliDatabase();
  try {
    const { runApiKeysCli } = await import('./core/api-keys/index.js');
    const { ScopeSchema } = await import('./api-keys/api-key.js');
    const { EnvSchema } = await import('./env.js');
    await runApiKeysCli({ envSchema: EnvSchema, scopes: ScopeSchema });
  } finally {
    await closeServed();
  }
}

async function pglite([verb, file]: string[]): Promise<void> {
  const { pgliteEnv } = await import('./pglite/start.js');
  const env = pgliteEnv({ DATABASE: 'pglite', ...environment() });
  if (verb !== 'restore' || file === undefined || env === undefined) {
    console.error('Usage: cli pglite restore <backup.tar.gz>   (with the server stopped)');
    process.exitCode = 2;
    return;
  }
  const { restore } = await import('./pglite/restore.js');
  const { aside } = await restore(env.PGLITE_DIR, file);
  console.error(
    `Restored ${env.PGLITE_DIR} from ${file}.` +
      (aside === undefined ? '' : ` The data it had is in ${aside}: delete it once you're happy.`),
  );
}
