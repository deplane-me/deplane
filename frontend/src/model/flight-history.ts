import type { Tone } from '@/components/board/tone.ts';
import type { CallStatus } from '@/gql/graphql.ts';

import { price } from './text.ts';

// What happened to a flight, on its page: its changes (gates, times,
// phases) and the provider calls made for it, with what each cost.

/** A provider call, as the history reads it (GraphQL's ProviderCall). */
export interface CallLike {
  at: string;
  purpose: string;
  status: CallStatus;
  costUsd: number;
}

/** A change, as the history reads it (GraphQL's Change). */
export interface ChangeLike {
  at: string;
  field: string;
  text: string;
}

/** One line of what happened to the flight. */
export interface HistoryLine {
  key: string;
  at: Date;
  tone: Tone;
  text: string;
  /** "$0.005", "free", or "" for a change (the poll that found it has the cost). */
  cost: string;
  /** A change, or a call that failed: the lines that matter. */
  news: boolean;
}

const CALL_WORDS: Record<string, string> = {
  track: 'Polled the flight',
  refresh: 'Refreshed the flight',
  position: 'Looked up where it is',
};

/** A change's tone: a cancellation broken, a diversion or delay late, a phase ok, the rest air. */
function changeTone(change: ChangeLike): Tone {
  if (/cancel/iu.test(change.text)) {
    return 'broken';
  }
  if (/divert|delay|late/iu.test(change.text)) {
    return 'late';
  }
  return change.field.startsWith('phase') ? 'ok' : 'air';
}

function callLine(call: CallLike, index: number): HistoryLine {
  const words = CALL_WORDS[call.purpose] ?? `Asked the provider (${call.purpose})`;
  const failed = call.status === 'ERROR';
  let text = words;
  if (failed) {
    text = `${words}: it failed`;
  } else if (call.status === 'PENDING') {
    text = `${words}…`;
  }
  return {
    key: `call-${String(index)}`,
    at: new Date(call.at),
    tone: failed ? 'broken' : 'neutral',
    text,
    cost: call.costUsd === 0 ? 'free' : price(call.costUsd),
    news: failed,
  };
}

/**
 * What happened, newest first: its changes and the provider calls made for
 * it with what each cost. At one instant, the changes before the poll that
 * found them.
 */
export function historyLines(
  changes: readonly ChangeLike[],
  calls: readonly CallLike[],
): HistoryLine[] {
  const lines: HistoryLine[] = [
    ...changes.map((change, index) => ({
      key: `change-${String(index)}`,
      at: new Date(change.at),
      tone: changeTone(change),
      text: change.text,
      cost: '',
      news: true,
    })),
    ...calls.map((call, index) => callLine(call, index)),
  ];
  return lines.toSorted(
    (a, b) => b.at.getTime() - a.at.getTime() || Number(b.news) - Number(a.news),
  );
}

/** How many of the calls were polls of the flight itself (not its airports' delays). */
export const pollCount = (calls: readonly Pick<CallLike, 'purpose'>[]): number =>
  calls.filter((call) => call.purpose === 'track' || call.purpose === 'refresh').length;
