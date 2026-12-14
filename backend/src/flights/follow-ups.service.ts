import { Injectable } from '@nestjs/common';

import { LayoutQueue } from '../airport-layouts/layout-queue.service.js';
import type { DataSource } from '../data-source.js';
import type { Flight } from './usual-terminal.js';
import { UsualTerminalService } from './usual-terminal.service.js';

/**
 * What a saved flight starts, on saving and at each poll, besides its polls:
 * the once-per-leg decision whether to look up its usual terminals
 * (usual-terminal.service.ts), and its airports' layouts queued if they're
 * due (airport-layouts/layout-queue.service.ts): where it leaves from, where
 * it's going, and a diversion's airport once known.
 */
@Injectable()
export class FlightFollowUps {
  constructor(
    private readonly usual: UsualTerminalService,
    private readonly layouts: LayoutQueue,
  ) {}

  /** The data source's time, which these are decided at. */
  now(dataSource: DataSource): Date {
    return this.usual.now(dataSource);
  }

  async after(record: Flight & { divertedToIcao: string | null }, now: Date): Promise<void> {
    await this.usual.consider(record, now);
    await this.layouts.want([record.originIcao, record.destinationIcao, record.divertedToIcao]);
  }
}
