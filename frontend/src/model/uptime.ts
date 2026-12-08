// Settings › Server's Uptime row: serverInfo.uptime, the server's own
// heartbeat record (docs/server.md, "Uptime"), in a line.

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;

/** The server's uptime as the row reads it; null from a server that doesn't record it. */
export interface UptimeLine {
  percent: number | null;
  recordingSince: string;
}

/**
 * A percent never rounded up: 99.996 is "99.99%", and only no downtime at
 * all is "100%", so a short outage never reads as none.
 */
export function percentText(percent: number): string {
  if (percent >= 100) {
    return '100%';
  }
  return `${(Math.floor(percent * 100) / 100).toFixed(2)}%`;
}

/** "99.97% · 30 days", or "100% · 2 days" for a record younger than the 30; null with nothing to say. */
export function uptimeText(uptime: UptimeLine | null | undefined, now: Date): string | null {
  if (uptime === null || uptime === undefined || uptime.percent === null) {
    return null;
  }
  const recorded = Math.ceil((now.getTime() - new Date(uptime.recordingSince).getTime()) / DAY_MS);
  const days = Math.min(WINDOW_DAYS, Math.max(1, recorded));
  return `${percentText(uptime.percent)} · ${String(days)} ${days === 1 ? 'day' : 'days'}`;
}
