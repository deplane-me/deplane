import { isPreview } from '../../data-source.js';
import { type PollSchedule, SHIPPED_SCHEDULE } from '../../flights/poll-schedule.js';
import { nextPoll } from '../../flights/polling.js';
import { isEndpoint, priceOf } from '../../providers/usage/prices.js';
import { minutes } from '../../time.js';
import {
  CallDetail,
  type Check,
  type CheckContext,
  FinishedDetail,
  finding,
  type Finding,
  ofKind,
  parse,
  PlannedDetail,
  StartedDetail,
  timesOf,
  type TrailEvent,
} from './shared.js';

// Whether the flight was polled when polling.ts said, and each call cost
// what the price list says.

const SLACK_MS = minutes(3);

/**
 * A plan that isn't what polling.ts gives for the inputs it was made from,
 * under the schedule the app runs on. A plan made under another version of
 * the table (or before tables had one) can't be worked out again: skipped.
 */
function misplanned(name: string, event: TrailEvent, schedule: PollSchedule): Finding | undefined {
  const detail = parse(PlannedDetail, event);
  if (detail?.input === undefined || detail.schedule !== schedule.version) {
    return undefined;
  }
  const { input } = detail;
  const again = nextPoll(
    {
      phase: input.phase,
      times: timesOf(input.times, false),
      now: new Date(input.now),
      lastPolledAt: input.lastPolledAt === null ? null : new Date(input.lastPolledAt),
    },
    schedule,
  );
  const at = again.at?.toISOString() ?? null;
  if (at === detail.at && again.reason === detail.rule && again.band === detail.band) {
    return undefined;
  }
  const message = `Planned ${String(detail.at)} (${detail.rule}); schedule ${schedule.version} says ${String(at)} (${again.reason})`;
  return finding(name, 'certain', message, [event]);
}

/** A poll's start against the plan before it and the poll before that. */
function mistimed(
  name: string,
  event: TrailEvent,
  plan: Plan | undefined,
  last: TrailEvent | undefined,
) {
  const detail = parse(StartedDetail, event);
  const out: Finding[] = [];
  const late = detail?.lateMs ?? null;
  // A plan made after its own time (one last look at a flight long in) is owed from when it was made.
  const owed = plan === undefined ? null : owedAt(plan);
  const overdue = owed === null ? late : Math.min(late ?? 0, event.at.getTime() - owed);
  if (late !== null && late < 0) {
    out.push(finding(name, 'certain', 'Polled before it was due', [event]));
  } else if (late !== null && overdue !== null && overdue > SLACK_MS) {
    const message = `Polled ${String(Math.round(late / 60_000))} min after it was due`;
    out.push(finding(name, 'look', message, [event, plan?.event]));
  }
  const due = detail?.dueAt ?? null;
  const planned = plan?.at ?? null;
  if (planned !== null && due !== null && Math.abs(Date.parse(due) - Date.parse(planned)) > 1000) {
    const message = `Due ${due}, but the last plan said ${planned} (a poll that died under its lease?)`;
    out.push(finding(name, 'look', message, [plan?.event, event]));
  }
  if (last !== undefined && event.at.getTime() - last.at.getTime() < 60_000) {
    out.push(finding(name, 'look', 'Two polls within a minute', [last, event]));
  }
  return out;
}

interface Plan {
  event: TrailEvent;
  at: string | null;
}

/** When a plan's poll is owed: its time, or when it was made if that's later; null when polling stopped. */
const owedAt = (plan: Plan): number | null =>
  plan.at === null ? null : Math.max(Date.parse(plan.at), plan.event.at.getTime());

/** One leg's polls against its plans, in order. */
function legCadence(name: string, mine: TrailEvent[], context: CheckContext): Finding[] {
  const out: Finding[] = [];
  let plan: Plan | undefined;
  let last: TrailEvent | undefined;
  let saved = true;
  const schedule = context.schedule ?? SHIPPED_SCHEDULE;
  for (const event of mine) {
    if (event.kind === 'flight.removed' || event.kind === 'flight.saved') {
      saved = event.kind === 'flight.saved';
    } else if (event.kind === 'poll.planned') {
      out.push(...[misplanned(name, event, schedule)].filter((each) => each !== undefined));
      plan = { event, at: parse(PlannedDetail, event)?.at ?? null };
    } else if (event.kind === 'poll.started') {
      out.push(...mistimed(name, event, plan, last));
      last = event;
      plan = undefined;
    }
  }
  const owed = plan === undefined ? null : owedAt(plan);
  if (saved && plan !== undefined && owed !== null && owed + SLACK_MS < context.until.getTime()) {
    const message = `A poll was planned for ${String(plan.at)} and none ran by ${context.until.toISOString()}`;
    out.push(finding(name, 'look', message, [plan.event]));
  }
  return out;
}

export const pollCadence: Check = {
  name: 'poll-cadence',
  rule: 'Each plan is what polling.ts gives for the state it was made from, under the schedule table the app runs on (a plan made under another version of the table is not checked). Each poll runs when the plan before it said: never before it was due, at most 3 minutes after (the job worker looks every few seconds); a plan whose time passed with no poll, the flight still saved, is a gap; two polls of a flight within a minute are bunching.',
  run(events, context) {
    const legs = new Set(events.flatMap((each) => (each.legId === null ? [] : [each.legId])));
    return [...legs].flatMap((legId) =>
      legCadence(
        this.name,
        events.filter((each) => each.legId === legId),
        context,
      ),
    );
  },
};

export const pollOutcome: Check = {
  name: 'poll-outcome',
  rule: 'A poll the budget or the rate limit refused, that failed at the provider or found nothing, is worth a look: the flight was on stored data meanwhile. One that threw an error of the app’s own is certain.',
  run(events) {
    return ofKind(events, 'poll.finished').flatMap((event) => {
      const detail = parse(FinishedDetail, event);
      if (detail === undefined || detail.outcome === 'ok') {
        return [];
      }
      const message = `Poll ${detail.outcome}${detail.code === undefined ? '' : ` (${detail.code})`}`;
      return [
        finding(this.name, detail.outcome === 'error' ? 'certain' : 'look', message, [event]),
      ];
    });
  },
};

// The purposes only a poll may spend on: a flight's own state, its airports'
// conditions, its position. Searches and reference lookups are the user's
// own asking, and a save's first look is a search.
const POLL_ONLY = new Set(['track', 'refresh', 'conditions', 'position']);

export const readPaid: Check = {
  name: 'read-paid',
  rule: 'Reads answer only from what is stored: a provider call for a flight’s state, an airport’s conditions or a position is made by a poll (or a saved leg’s one look for its usual terminals, a job of its own), so it names its leg and shares that poll’s or look’s correlation id. One that doesn’t was a page load that paid.',
  run(events) {
    const polls = new Set(
      [...ofKind(events, 'poll.started'), ...ofKind(events, 'usual.looked')].map(
        (event) => event.correlationId,
      ),
    );
    return ofKind(events, 'provider.call').flatMap((event) => {
      const purpose = parse(CallDetail, event)?.purpose;
      if (purpose === undefined || !POLL_ONLY.has(purpose)) {
        return [];
      }
      if (event.legId !== null && polls.has(event.correlationId)) {
        return [];
      }
      const message = `A ${purpose} call (${String(event.detail.endpoint)}) outside any poll: a read that paid`;
      return [finding(this.name, 'certain', message, [event])];
    });
  },
};

/** What a settled call should have cost, or a finding when its endpoint has no price. */
function priced(name: string, event: TrailEvent): Finding | undefined {
  const detail = parse(CallDetail, event);
  if (detail === undefined) {
    return undefined;
  }
  if (!isEndpoint(detail.endpoint)) {
    return finding(name, 'certain', `${detail.endpoint} isn’t in the price list`, [event]);
  }
  const free = detail.status !== 'ok' || isPreview(event.dataSource);
  const expected = free ? 0 : priceOf(detail.endpoint, detail.pages);
  if (Math.abs(expected - detail.costUsd) <= 0.000_05) {
    return undefined;
  }
  const message = `${detail.endpoint} cost $${detail.costUsd.toFixed(4)}; the price list says $${expected.toFixed(4)}`;
  return finding(name, 'certain', message, [event]);
}

export const cost: Check = {
  name: 'cost',
  rule: 'A provider call that succeeded costs the price list’s fee (prices.ts) times its result sets, nothing in a preview data source; a failed one costs nothing; a poll’s cost is the sum of its calls’.',
  run(events) {
    const calls = ofKind(events, 'provider.call').map((event) => priced(this.name, event));
    const polls = ofKind(events, 'poll.finished').map((event) => {
      const detail = parse(FinishedDetail, event);
      const sum = detail?.calls.reduce((total, call) => total + call.costUsd, 0) ?? 0;
      const wrong = detail !== undefined && Math.abs(sum - detail.costUsd) > 0.000_05;
      return wrong
        ? finding(this.name, 'certain', 'The poll’s cost isn’t its calls’ sum', [event])
        : undefined;
    });
    return [...calls, ...polls].filter((each) => each !== undefined);
  },
};

// A saved leg's one look for the terminals its number usually uses
// (flights/usual-terminal.service.ts): it costs money, so it's decided once
// and made at most once, one page at a time.

/** The events of a kind, by leg. */
function byLeg(events: Parameters<Check['run']>[0], kind: string) {
  const legs = new Map<string, typeof events>();
  for (const event of ofKind(events, kind)) {
    const key = `${event.dataSource}:${event.legId ?? ''}`;
    legs.set(key, [...(legs.get(key) ?? []), event]);
  }
  return legs;
}

export const usualOnce: Check = {
  name: 'usual-once',
  rule: 'Whether a saved leg gets its look for the terminals its number usually uses is decided once; the look succeeds at most once, and each try is one call of one page.',
  run(events) {
    const out: Finding[] = [];
    for (const decided of byLeg(events, 'usual.decided').values()) {
      if (decided.length > 1) {
        out.push(finding(this.name, 'certain', 'Decided more than once', decided));
      }
    }
    for (const looked of byLeg(events, 'usual.looked').values()) {
      const found = looked.filter((event) => event.detail.error === undefined);
      if (found.length > 1) {
        out.push(finding(this.name, 'certain', 'Looked up more than once', found));
      }
    }
    const looks = new Set(ofKind(events, 'usual.looked').map((event) => event.correlationId));
    const byLook = new Map<string, typeof events>();
    for (const call of ofKind(events, 'provider.call')) {
      if (looks.has(call.correlationId)) {
        byLook.set(call.correlationId, [...(byLook.get(call.correlationId) ?? []), call]);
      }
    }
    for (const made of byLook.values()) {
      const pages = made.reduce((sum, event) => sum + (parse(CallDetail, event)?.pages ?? 0), 0);
      if (made.length > 1 || pages > 1) {
        const message = `A look made ${String(made.length)} call(s), ${String(pages)} page(s)`;
        out.push(finding(this.name, 'certain', message, made));
      }
    }
    return out;
  },
};
