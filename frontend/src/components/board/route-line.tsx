import { routeLabel } from './rules.ts';

/**
 * ORIGIN ── DEST with the part flown in sky and the plane where it is.
 * `progress` 0–1; leave it out before departure.
 */
export function RouteLine({ from, to, progress }: { from: string; to: string; progress?: number }) {
  const flown = Math.max(0, Math.min(1, progress ?? 0));
  const percent = `${String(flown * 100)}%`;
  return (
    <div
      // One picture, heard as "EWR to SFO, 64% flown".
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="img"
      aria-label={routeLabel(from, to, progress)}
      className="flex items-center gap-sm font-mono font-bold text-text"
    >
      <span aria-hidden="true">{from}</span>
      <span aria-hidden="true" className="relative h-0.5 min-w-10 flex-1 rounded-[1px] bg-faint">
        <i className="absolute inset-y-0 left-0 rounded-[1px] bg-sky" style={{ width: percent }} />
        {flown > 0 ? (
          <b
            className="absolute top-1/2 -mt-1 -ml-1 size-2 rounded-full bg-sky"
            style={{ left: percent }}
          />
        ) : null}
      </span>
      <span aria-hidden="true">{to}</span>
    </div>
  );
}
