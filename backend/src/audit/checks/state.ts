import type { TimeField, Times } from '../../providers/observation.js';
import { minutes } from '../../time.js';
import {
  type Check,
  finding,
  type Finding,
  IngestDetail,
  nameOf,
  ofKind,
  parse,
  timesOf,
  type TrailEvent,
} from './shared.js';

// Whether each ingest moved the flight's state in a way a flight can move.

const RANK: Partial<Record<string, number>> = {
  scheduled: 0,
  departed: 1,
  en_route: 2,
  landed: 3,
  arrived: 4,
};

const ACTUALS = ['actualOut', 'actualOff', 'actualOn', 'actualIn'] as const;
const ORDER: [TimeField, TimeField][] = [
  ['actualOut', 'actualOff'],
  ['actualOff', 'actualOn'],
  ['actualOn', 'actualIn'],
];

/** The actual times' problems: in the future, moved or withdrawn, out of order. */
function actualProblems(name: string, event: TrailEvent, after: Times, before: Times | null) {
  const out: Finding[] = [];
  for (const field of ACTUALS) {
    const now = after[field];
    if (now !== null && now.getTime() > event.at.getTime() + minutes(5)) {
      const message = `${nameOf(field)} ${now.toISOString()} is in the future (observed ${event.at.toISOString()})`;
      out.push(finding(name, 'certain', message, [event]));
    }
    const was = before?.[field] ?? null;
    if (was !== null && now?.getTime() !== was.getTime()) {
      const message = `${nameOf(field)} ${now === null ? 'withdrawn' : 'moved'}: ${was.toISOString()} → ${now?.toISOString() ?? 'null'}`;
      out.push(finding(name, 'look', message, [event]));
    }
  }
  for (const [first, second] of ORDER) {
    const [a, b] = [after[first], after[second]];
    if (a !== null && b !== null && a > b) {
      const message = `${nameOf(first)} ${a.toISOString()} is after ${nameOf(second)} ${b.toISOString()}`;
      out.push(finding(name, 'certain', message, [event]));
    }
  }
  return out;
}

export const transitions: Check = {
  name: 'transitions',
  rule: 'A phase only moves forward (scheduled → departed → en route → landed → arrived; cancelled and diverted from anywhere; cancelled back to scheduled is “no longer cancelled”): back to scheduled from landed or arrived is certain, any other step back worth a look. An actual time is never in the future when it’s observed (5 minutes’ slack), gate out comes before wheels off, wheels off before wheels on, wheels on before gate in, and an actual time that moves or vanishes is worth a look.',
  run(events) {
    return ofKind(events, 'ingest').flatMap((event) => {
      const detail = parse(IngestDetail, event);
      if (detail === undefined) {
        return [];
      }
      const out: Finding[] = [];
      const from = RANK[detail.phase.before ?? ''];
      const to = RANK[detail.phase.after];
      if (from !== undefined && to !== undefined && to < from) {
        const message = `Phase went back: ${detail.phase.before ?? ''} → ${detail.phase.after}`;
        out.push(finding(this.name, to === 0 && from >= 3 ? 'certain' : 'look', message, [event]));
      }
      const before = detail.before === null ? null : timesOf(detail.before);
      return [...out, ...actualProblems(this.name, event, timesOf(detail.after), before)];
    });
  },
};
