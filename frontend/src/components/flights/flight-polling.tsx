import { useQuery } from '@tanstack/react-query';

import { flightCalls } from '@/api/flights.ts';
import { useMode } from '@/api/use-mode.ts';
import { Panel } from '@/components/board/panel.tsx';
import { TimeFigure } from '@/components/board/time-figure.tsx';
import { useNow } from '@/live/hooks.ts';
import { pollCount } from '@/model/flight-history.ts';
import { type FlightLike, nextPollLine } from '@/model/flights.ts';
import { countdown } from '@/model/overview.ts';
import { ago, money, price } from '@/model/text.ts';

/** "next in 4 min" as a sentence: "Next in 4 min." */
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/** What it cost: "$0.12", "$0.005", "$0.00". */
const spentText = (usd: number) => (usd === 0 ? money(0) : price(usd));

/** "1 call", "12 calls". */
const callsText = (count: number) => (count === 1 ? '1 call' : `${String(count)} calls`);

/** When it was last asked about: "Last asked 3 min ago." */
const askedLine = (observedAt: string | null | undefined, now: Date) =>
  observedAt === null || observedAt === undefined
    ? 'Never asked yet.'
    : `Last asked ${ago(new Date(observedAt), now)}.`;

/** When it's polled next (counting down), how many polls there have been, and what all its calls cost. */
export function FlightPolling({ flight }: { flight: FlightLike & { observedAt?: string | null } }) {
  const now = useNow(1000);
  const calls = useQuery(flightCalls(useMode(), flight.id)).data;
  const known = calls !== undefined && calls !== null;
  const next =
    flight.nextPollAt === null || flight.nextPollAt === undefined
      ? null
      : new Date(flight.nextPollAt);
  return (
    <Panel eyebrow="Polling this flight" className="flex-[1_1_320px] self-start">
      <div className="grid grid-cols-3 gap-2.5">
        <TimeFigure
          label="Next poll"
          value={countdown(next, now)}
          tone={next === null ? 'neutral' : 'late'}
        />
        <TimeFigure label="Polls" value={known ? String(pollCount(calls.calls)) : '—'} />
        <TimeFigure label="Cost so far" value={known ? spentText(calls.spend.spentUsd) : '—'} />
      </div>
      <p className="m-0 text-note text-dim">
        {next === null
          ? 'Not polling: it has finished, or isn’t tracked.'
          : sentence(nextPollLine(flight, now))}{' '}
        {askedLine(flight.observedAt, now)}
        {known ? ` ${callsText(calls.spend.calls)} to the provider in all.` : ''}
      </p>
    </Panel>
  );
}
