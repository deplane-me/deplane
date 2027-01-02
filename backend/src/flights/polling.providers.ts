import { FlightFollowUps } from './follow-ups.service.js';
import { GroundTrackService } from './ground-track.service.js';
import { InboundService } from './inbound.service.js';
import { LegPoller } from './leg-poller.service.js';
import { PollerService } from './poller.service.js';
import { UsualTerminalService } from './usual-terminal.service.js';

/**
 * A saved leg's poll job and what it does besides asking about the leg
 * (tracking.module.ts): the inbound plane, where it is while it taxis, and
 * what saving and each poll start (follow-ups.service.ts): its one look for
 * its usual terminals, a job of its own, and its airports' layouts.
 */
export const POLLING = [
  InboundService,
  GroundTrackService,
  LegPoller,
  PollerService,
  UsualTerminalService,
  FlightFollowUps,
];

export {
  FlightFollowUps,
  GroundTrackService,
  InboundService,
  LegPoller,
  PollerService,
  UsualTerminalService,
};
