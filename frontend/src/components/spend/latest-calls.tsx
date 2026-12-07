import { Link } from '@tanstack/react-router';

import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { StatusTag } from '@/components/board/status-tag.tsx';
import { cn } from '@/lib/utils.ts';
import { callStatus, callTime, purposeLabel } from '@/model/spend.ts';
import { price } from '@/model/text.ts';

import type { SpendUsage } from './query.ts';

type Call = SpendUsage['recentCalls'][number];

const cell = 'px-2 py-[9px] align-top';

/** The flight a call was for: a link to its page, its name, or a dash. */
function FlightCell({ call }: { call: Call }) {
  if (call.flightId === null) {
    return call.flightName ?? '—';
  }
  return (
    <Link
      to="/flights/$id"
      params={{ id: call.flightId }}
      className="text-text no-underline hover:underline"
    >
      {call.flightName}
    </Link>
  );
}

function CallRow({ call, usage, now }: { call: Call; usage: SpendUsage; now: Date }) {
  const status = callStatus(call.status);
  return (
    <tr className="border-t border-line">
      <td className={cn(cell, 'pl-lg font-mono whitespace-nowrap text-dim')}>
        {callTime(call.at, now)}
      </td>
      <td className={cn(cell, 'hidden font-mono break-all sm:table-cell')}>{call.endpoint}</td>
      <td className={cn(cell, 'font-mono font-bold whitespace-nowrap')}>
        <FlightCell call={call} />
      </td>
      <td className={cell}>
        <span className="flex flex-wrap items-center gap-x-sm">
          {purposeLabel(call.purpose, usage.byPurpose)}
          {status === undefined ? null : <StatusTag tone={status.tone}>{status.text}</StatusTag>}
        </span>
      </td>
      <td className={cn(cell, 'pr-lg text-right font-mono tabular-nums')}>{price(call.costUsd)}</td>
    </tr>
  );
}

/** The latest calls to the provider: when, which endpoint, for which flight, why, what it cost. */
export function LatestCalls({ usage, now }: { usage: SpendUsage; now: Date }) {
  if (usage.recentCalls.length === 0) {
    return (
      <Panel eyebrow="Latest calls">
        <EmptyState icon="spend">No calls to the provider yet.</EmptyState>
      </Panel>
    );
  }
  return (
    <Panel eyebrow="Latest calls" rows>
      <table className="w-full border-collapse text-note">
        <thead>
          <tr className="text-left text-dim">
            <th className={cn(cell, 'pl-lg font-medium')}>Time</th>
            <th className={cn(cell, 'hidden font-medium sm:table-cell')}>Call</th>
            <th className={cn(cell, 'font-medium')}>Flight</th>
            <th className={cn(cell, 'font-medium')}>Why</th>
            <th className={cn(cell, 'pr-lg text-right font-medium')}>Cost</th>
          </tr>
        </thead>
        <tbody>
          {usage.recentCalls.map((call, index) => (
            // Calls have no id: newest first, a call's place in the list is the call.
            // oxlint-disable-next-line react/no-array-index-key
            <CallRow key={index} call={call} usage={usage} now={now} />
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
