import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { lifeOf } from './flights/poll-life.js';
import { scheduleFrom } from './flights/poll-schedule.js';
import { emptyTimes } from './providers/observation.js';
import { days, hours, minutes } from './time.js';

// What a flight costs under the poll schedule, poll by poll: to cost a
// change to the table before it ships. Nothing is asked of any provider, and
// no database is needed (cli.ts runs it).
//
//   npm run schedule -- --hours 5.5                    # 5.5 h gate to gate, saved 10 days out
//   npm run schedule -- --hours 12 --saved 0.125       # saved 3 hours before
//   npm run schedule -- --hours 3 --schedule new.json  # a proposed table (partial, merged over the shipped one)
//   npm run schedule -- --hours 3 --json               # every poll and call, as JSON
//
// POLL_SCHEDULE_JSON is read as the app reads it, unless --schedule is given.
// Taxiing takes 15 minutes out and 8 in; its plane comes in an hour before
// it leaves; it's on time.

/** The plan and cost of a flight as `args` describe it, as text (or JSON). */
export function scheduleReport(args: string[], json = process.env.POLL_SCHEDULE_JSON): string {
  const { values } = parseArgs({
    args,
    options: {
      hours: { type: 'string', default: '3' },
      saved: { type: 'string', default: '10' },
      schedule: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
  });
  const length = Number(values.hours);
  const savedDays = Number(values.saved);
  if (!(length > 0.5) || !(savedDays >= 0)) {
    throw new TypeError(
      '--hours is the flight’s length gate to gate (over 0.5), --saved how many days before it was saved',
    );
  }
  const schedule = scheduleFrom(
    values.schedule === undefined ? json : readFileSync(values.schedule, 'utf8'),
  );
  const out = new Date('2026-12-12T16:00:00Z');
  const at = (ms: number) => new Date(out.getTime() + ms);
  const times = {
    ...emptyTimes(),
    scheduledOut: out,
    scheduledOff: at(minutes(15)),
    scheduledOn: at(hours(length) - minutes(8)),
    scheduledIn: at(hours(length)),
  };
  const life = lifeOf(times, schedule, { savedAt: at(-days(savedDays)) });
  if (values.json) {
    return JSON.stringify(life, null, 2);
  }
  const offset = (when: Date) => {
    const ms = when.getTime() - out.getTime();
    const total = Math.round(Math.abs(ms) / 60_000);
    return `T${ms < 0 ? '-' : '+'}${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, '0')}`;
  };
  return [
    `Schedule ${schedule.version}: a ${String(length)} h flight, saved ${String(savedDays)} days out (T is its departure)`,
    `${'When'.padEnd(9)} ${'Due by'.padEnd(17)} ${'Cost'.padEnd(6)}  Asks for`,
    ...life.polls.map(
      (poll) =>
        `${offset(poll.at).padEnd(9)} ${poll.band.padEnd(17)} $${poll.costUsd.toFixed(3)}  ${poll.calls.map((call) => call.what).join(', ')}`,
    ),
    `${String(life.polls.length)} polls, ${String(life.calls)} calls, $${life.costUsd.toFixed(3)}`,
  ].join('\n');
}
