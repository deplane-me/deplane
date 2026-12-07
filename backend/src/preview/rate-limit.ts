// Token buckets in memory, by key (limits.ts: a device id, a client
// address): a copy of the relay's (relay/src/rate-limit.ts), as the backend
// doesn't import the relay. Each holds a minute's worth and refills
// continuously, so a burst of the whole minute is fine and a steady stream
// above the rate isn't. Nothing is kept on disk: a restart forgets them all.

const MINUTE = 60_000;

/** Drops a map's least recently set entries past `max`, so many keys can't fill the memory. */
export function forgetPast(map: Map<string, unknown>, max: number): void {
  for (const oldest of map.keys()) {
    if (map.size <= max) {
      return;
    }
    map.delete(oldest);
  }
}

export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(
    private readonly perMinute: number,
    private readonly now: () => number,
    private readonly maxKeys = 100_000,
  ) {}

  /** Takes one for `key`: false when its bucket is empty (over the limit). */
  take(key: string): boolean {
    const at = this.now();
    const held = this.buckets.get(key);
    const refilled =
      held === undefined
        ? this.perMinute
        : Math.min(
            this.perMinute,
            held.tokens + (Math.max(0, at - held.at) * this.perMinute) / MINUTE,
          );
    const allowed = refilled >= 1;
    // Deleted and set again: the map's order is the order of last use.
    this.buckets.delete(key);
    this.buckets.set(key, { tokens: allowed ? refilled - 1 : refilled, at });
    forgetPast(this.buckets, this.maxKeys);
    return allowed;
  }
}
