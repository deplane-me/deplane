import { forgetPast } from '../preview/rate-limit.js';

export const DAY = 24 * 60 * 60_000;

/**
 * The new trials each client address started in the last 24 hours, in memory
 * (one replica; a restart forgets them, and the cap on every address
 * together, which is counted in the database, still holds). A place is taken
 * before the trial is made, so requests at once can't pass the limit, and
 * given back if none was.
 */
export class TrialsByAddress {
  private readonly started = new Map<string, number[]>();

  constructor(
    private readonly perDay: number,
    private readonly now: () => number,
    private readonly maxKeys = 100_000,
  ) {}

  /** Takes one of an address's places: false when they're used up. */
  take(address: string): boolean {
    const at = this.now();
    const recent = (this.started.get(address) ?? []).filter((each) => at - each < DAY);
    const allowed = recent.length < this.perDay;
    this.started.delete(address);
    this.started.set(address, allowed ? [...recent, at] : recent);
    forgetPast(this.started, this.maxKeys);
    return allowed;
  }

  /** Gives the last place taken back: no trial was made. */
  giveBack(address: string): void {
    const kept = (this.started.get(address) ?? []).slice(0, -1);
    if (kept.length === 0) {
      this.started.delete(address);
    } else {
      this.started.set(address, kept);
    }
  }
}
