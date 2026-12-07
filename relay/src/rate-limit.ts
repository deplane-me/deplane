// Token buckets in memory, by key (a client address, a device token): each
// holds a minute's worth and refills continuously, so a burst of the whole
// minute is fine and a steady stream above the rate isn't. Nothing is kept
// on disk: a restart forgets them all. The least recently used are forgotten
// past `maxKeys`, so many addresses can't fill the memory.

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
            held.tokens + (Math.max(0, at - held.at) * this.perMinute) / 60_000,
          );
    const allowed = refilled >= 1;
    // Deleted and set again: the map's order is the order of last use.
    this.buckets.delete(key);
    this.buckets.set(key, { tokens: allowed ? refilled - 1 : refilled, at });
    for (const oldest of this.buckets.keys()) {
      if (this.buckets.size <= this.maxKeys) {
        break;
      }
      this.buckets.delete(oldest);
    }
    return allowed;
  }

  /** How many keys it holds now. */
  get size(): number {
    return this.buckets.size;
  }
}
