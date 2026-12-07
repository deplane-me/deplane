import { Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import { FailureWindow } from '../pairing/failures.js';

const HOUR = 60 * 60_000;
/** Invite and share redeems an address may make an hour (over Iroh every phone is one address: 127.0.0.1). */
const PER_ADDRESS_PER_HOUR = 20;

/**
 * How often one client address may try an invite's code at POST /api/pair
 * (pairing/pairing.controller.ts): 20 an hour, each try counted, kept in
 * memory per process (one replica).
 */
@Injectable()
export class RedeemLimit {
  private readonly byAddress = new Map<string, FailureWindow>();

  constructor(private readonly clock: Clock) {}

  /** Whether an address has used up its tries for the hour; a try that isn't is counted. */
  limited(address: string): boolean {
    const now = this.clock.now().getTime();
    const window = this.byAddress.get(address) ?? new FailureWindow(PER_ADDRESS_PER_HOUR, HOUR);
    this.byAddress.set(address, window);
    if (window.limited(now)) {
      return true;
    }
    window.record(now);
    return false;
  }
}
