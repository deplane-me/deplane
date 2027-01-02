import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import { UsualTerminalService } from '../flights/usual-terminal.service.js';
import { GATE_PLACE, gatePlaceOf, TERMINAL_PLACE, terminalPlaceOf } from './layout-views.js';
import type { GraphqlContext } from './loaders.js';
import { Arrival } from './models/flight.js';
import { GatePlace, TerminalPlace } from './models/layout.js';
import {
  LIKELY_TERMINAL_PLACE,
  likelyTerminalPlaceOf,
  USUAL_RUNWAY,
  USUAL_TERMINAL,
  usualRunwayOf,
  usualTerminalOf,
} from './usual-views.js';

/**
 * Where the arrival gate and terminal are on the layout of the airport it
 * lands at (the diversion airport when diverted), and the terminal it
 * usually reaches.
 */
@Resolver(() => Arrival)
export class ArrivalGateResolver {
  constructor(
    private readonly layouts: AirportLayouts,
    private readonly usual: UsualTerminalService,
  ) {}

  @ResolveField(() => GatePlace, GATE_PLACE)
  gatePlace(@Parent() arrival: Arrival) {
    return gatePlaceOf(arrival, this.layouts);
  }

  @ResolveField(() => TerminalPlace, TERMINAL_PLACE)
  terminalPlace(@Parent() arrival: Arrival) {
    return terminalPlaceOf(arrival, this.layouts);
  }

  @ResolveField(() => String, USUAL_TERMINAL)
  usualTerminal(@Parent() arrival: Arrival, @Context() context: GraphqlContext) {
    return usualTerminalOf(arrival, 'arrival', context, this.usual);
  }

  @ResolveField(() => TerminalPlace, LIKELY_TERMINAL_PLACE)
  likelyTerminalPlace(@Parent() arrival: Arrival, @Context() context: GraphqlContext) {
    return likelyTerminalPlaceOf(arrival, 'arrival', context, {
      usual: this.usual,
      layouts: this.layouts,
    });
  }

  @ResolveField(() => String, USUAL_RUNWAY)
  usualRunway(@Parent() arrival: Arrival, @Context() context: GraphqlContext) {
    return usualRunwayOf(arrival, 'arrivalRunway', context, this.usual);
  }
}
