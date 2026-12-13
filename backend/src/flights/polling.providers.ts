import { ConditionsFetcher } from './conditions.service.js';
import { InboundService } from './inbound.service.js';
import { LegPoller } from './leg-poller.service.js';
import { PollerService } from './poller.service.js';
import { UsualTerminalService } from './usual-terminal.service.js';

/**
 * A saved leg's poll job and what it does besides asking about the leg
 * (tracking.module.ts): the inbound plane, airports' conditions, and its one
 * look for its usual terminals, which is a job of its own.
 */
export const POLLING = [
  InboundService,
  ConditionsFetcher,
  LegPoller,
  PollerService,
  UsualTerminalService,
];

export { ConditionsFetcher, InboundService, LegPoller, PollerService, UsualTerminalService };
