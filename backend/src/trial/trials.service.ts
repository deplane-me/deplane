import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import { clientIp, clientIpHeader, clientNetwork } from '../client-ip.js';
import { Clock } from '../clock.js';
import { LIVE } from '../data-source.js';
import type { Env } from '../env.js';
import { TrialAllowance } from './allowance.service.js';
import { TrialsByAddress } from './new-trials.js';
import { type StartedTrial, TrialMaker } from './trial-maker.service.js';

/**
 * Starting trials (docs/server.md, TRIAL; POST /api/trial): a member marked
 * as a trial and a key for their phone, for anyone who asks, while
 * TRIAL_OPEN is on, the month's budget has room to follow another flight,
 * and neither the caller's address nor the day has had its fill.
 */
@Injectable()
export class Trials {
  private readonly byAddress: TrialsByAddress;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
    private readonly allowance: TrialAllowance,
    private readonly maker: TrialMaker,
  ) {
    this.byAddress = new TrialsByAddress(
      config.get('TRIAL_NEW_PER_IP_PER_DAY', { infer: true }),
      () => this.clock.now().getTime(),
    );
  }

  /** How many flights a trial may add. */
  get flights(): number {
    return this.config.get('TRIAL_FLIGHTS', { infer: true });
  }

  /** Whether a new trial may start now, and its first flight would be taken on. */
  async open(): Promise<boolean> {
    return (
      this.config.get('TRIAL_OPEN', { infer: true }) === 'on' &&
      (await this.allowance.hasRoom(LIVE))
    );
  }

  /** Starts a trial for the phone asking, or says why not. */
  async start(
    req: Request,
    deviceName: string | null,
  ): Promise<StartedTrial | 'TRIAL_FULL' | 'RATE_LIMITED'> {
    if (!(await this.open())) {
      return 'TRIAL_FULL';
    }
    const address = clientNetwork(clientIp(req, clientIpHeader(this.config)));
    if (!this.byAddress.take(address)) {
      return 'RATE_LIMITED';
    }
    let made: StartedTrial | undefined;
    try {
      const perDay = this.config.get('TRIAL_NEW_PER_DAY', { infer: true });
      made = await this.maker.make(deviceName, this.clock.now(), perDay);
    } finally {
      if (made === undefined) {
        this.byAddress.giveBack(address);
      }
    }
    return made ?? 'RATE_LIMITED';
  }
}
