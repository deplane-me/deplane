/**
 * Failed redeems in the last minute, across the whole backend (one count per
 * process; the Deployment runs one replica). Over Iroh every request comes
 * from 127.0.0.1, so a count per client would be this one anyway. Past the
 * limit every redeem is refused until the oldest failure is a minute old:
 * at 10 a minute, guessing a 60-bit code takes longer than the universe has.
 */
export class FailureWindow {
  private failures: number[] = [];

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Whether the limit is reached at `now` (ms). */
  limited(now: number): boolean {
    this.forget(now);
    return this.failures.length >= this.limit;
  }

  /** A failure at `now` (ms). */
  record(now: number): void {
    this.forget(now);
    this.failures.push(now);
  }

  private forget(now: number): void {
    this.failures = this.failures.filter((at) => now - at < this.windowMs);
  }
}
