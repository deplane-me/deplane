// The Board parts' rules, as plain functions the parts draw from (and
// board.spec.ts tests): kept apart from the components so each .tsx exports
// only components.

/** A panel's children as rows split by hairlines (FlightRow, ActivityRow, KeyValueRow). */
export const panelRows = 'flex flex-col [&>*+*]:border-t [&>*+*]:border-line';

/** The gauge's share (0–1) and its words: "84%", or "No cap". */
export function capShare(used: number, cap?: number): { share: number; percent: string } {
  if (cap === undefined || cap <= 0) {
    return { share: 0, percent: 'No cap' };
  }
  return { share: Math.min(1, used / cap), percent: `${String(Math.round((used / cap) * 100))}%` };
}

export interface DayStripDay {
  value: number;
  label?: string;
  today?: boolean;
  /** No data that day. */
  none?: boolean;
}

/**
 * Each day's bar height and the cap line's, in px: the tallest of the days and
 * the cap is 1/1.12 of the plot, so neither touches the top. A bar is at least
 * 2px, a day with no data the full height, and a day at or over the cap `over`.
 */
export function dayStripScale(
  days: DayStripDay[],
  height: number,
  cap?: number,
): { bars: { height: number; over: boolean }[]; capAt: number | undefined } {
  const max = Math.max(...days.map((day) => day.value), cap ?? 0, 0.0001) * 1.12;
  const hasCap = cap !== undefined && cap > 0;
  return {
    bars: days.map((day) => ({
      height: day.none === true ? height : Math.max(2, (day.value / max) * height),
      over: hasCap && day.value >= cap,
    })),
    capAt: hasCap ? (cap / max) * height : undefined,
  };
}

/** What a screen reader hears for a route: "EWR to SFO, 64% flown". */
export function routeLabel(from: string, to: string, progress?: number): string {
  if (progress === undefined || progress <= 0) {
    return `${from} to ${to}`;
  }
  return `${from} to ${to}, ${String(Math.round(Math.min(1, progress) * 100))}% flown`;
}
