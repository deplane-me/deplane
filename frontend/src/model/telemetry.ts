// Settings › Diagnostics' words for what the server sends to an
// OpenTelemetry backend (backend/src/telemetry/, docs/telemetry.md): Off, or
// what goes where, by host.

/** The server's `telemetry` field: where each signal goes, or null. */
export interface TelemetryStatus {
  enabled: boolean;
  traces: string | null;
  logs: string | null;
  metrics: string | null;
}

const NAMES = [
  ['traces', 'traces'],
  ['logs', 'logs'],
  ['metrics', 'metrics'],
] as const;

/** "a", "a and b", "a, b and c". */
const list = (words: readonly string[]): string =>
  words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/**
 * "Off", or "Sending traces and logs to collector:4318", or, when they go to
 * different places, each place's: "Sending traces to tempo:4318; logs to
 * logs:9428".
 */
export function telemetryLine(status: TelemetryStatus): string {
  if (!status.enabled) {
    return 'Off';
  }
  const byPlace = new Map<string, string[]>();
  for (const [key, word] of NAMES) {
    const place = status[key];
    if (place !== null) {
      byPlace.set(place, [...(byPlace.get(place) ?? []), word]);
    }
  }
  const parts = [...byPlace].map(([place, words]) => `${list(words)} to ${place}`);
  return parts.length === 0 ? 'Off' : `Sending ${parts.join('; ')}`;
}
