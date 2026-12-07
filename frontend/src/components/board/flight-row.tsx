import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/lib/utils.ts';

import { StatusTag } from './status-tag.tsx';
import type { Tone } from './tone.ts';

type FlightRowProps = {
  code: string;
  from: string;
  to: string;
  tone: Tone;
  status: string;
  time: string;
  cost?: string;
  /** A second line on the right instead of a cost: "next in 4 min". */
  note?: string;
  /** The day it leaves, after the route, where two rows would read the same. */
  day?: string;
  href?: string;
} & Omit<ComponentPropsWithRef<'a'>, 'children'>;

/**
 * A tracked flight: number, route, status tag, its time on the right and,
 * optionally, what it cost (or a note, the next poll) under it. In `Panel
 * rows`; with `href` the whole row is a link to the flight, and any other
 * anchor props pass through, so a router can wrap it (`createLink`).
 */
export function FlightRow({
  code,
  from,
  to,
  tone,
  status,
  time,
  cost,
  note,
  day,
  href,
  className: extra,
  ...anchor
}: FlightRowProps) {
  const className = cn(
    'grid grid-cols-[76px_minmax(0,1fr)_auto] items-center gap-md px-lg py-[11px] text-text no-underline',
    href !== undefined && 'hover:bg-raised',
    extra,
  );
  const under = cost ?? note;
  const content = (
    <>
      <span className="font-mono text-code">{code}</span>
      <span className="flex min-w-0 flex-col gap-[3px]">
        <span className="truncate font-mono text-time">
          {from} → {to}
          {day === undefined ? null : <span className="text-dim"> · {day}</span>}
        </span>
        <StatusTag tone={tone}>{status}</StatusTag>
      </span>
      <span className="flex flex-col items-end gap-[3px] font-mono text-time text-dim tabular-nums">
        <span>{time}</span>
        {under === undefined ? null : <span>{under}</span>}
      </span>
    </>
  );
  return href === undefined ? (
    <div className={className}>{content}</div>
  ) : (
    <a {...anchor} href={href} className={className}>
      {content}
    </a>
  );
}
