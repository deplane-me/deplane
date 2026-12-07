import { forgetPast } from './rate-limit.js';

// How many new sandboxes (device ids not seen before) each client address
// starts a day, for limits.ts. In memory, per process, like the buckets.

const DAY = 24 * 60 * 60_000;

/**
 * The device ids seen so far, and how many new ones each address started in
 * its current day (24 hours from its first). A device seen before is never
 * new again, from any address, until it's forgotten (least recently used,
 * past `maxKeys`).
 */
export class NewSandboxes {
  private readonly seen = new Map<string, true>();
  private readonly started = new Map<string, { since: number; count: number }>();

  constructor(
    private readonly perDay: number,
    private readonly now: () => number,
    private readonly maxKeys = 100_000,
  ) {}

  /** Whether `device` may be used from `ip`: false for a new one past the address's cap. */
  admits(device: string, ip: string): boolean {
    if (this.seen.has(device)) {
      return true;
    }
    return this.today(ip).count < this.perDay;
  }

  /** Notes `device` as used from `ip`: counted against it if it's new. */
  note(device: string, ip: string): void {
    const fresh = !this.seen.has(device);
    this.seen.delete(device);
    this.seen.set(device, true);
    forgetPast(this.seen, this.maxKeys);
    if (fresh) {
      const day = this.today(ip);
      this.started.delete(ip);
      this.started.set(ip, { since: day.since, count: day.count + 1 });
      forgetPast(this.started, this.maxKeys);
    }
  }

  private today(ip: string): { since: number; count: number } {
    const at = this.now();
    const day = this.started.get(ip);
    return day === undefined || at - day.since >= DAY ? { since: at, count: 0 } : day;
  }
}
