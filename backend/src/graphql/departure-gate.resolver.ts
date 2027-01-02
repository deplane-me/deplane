import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import { UsualTerminalService } from '../flights/usual-terminal.service.js';
import { GATE_PLACE, gatePlaceOf, TERMINAL_PLACE, terminalPlaceOf } from './layout-views.js';
import type { GraphqlContext } from './loaders.js';
import { Departure } from './models/flight.js';
import { GatePlace, TerminalPlace } from './models/layout.js';
import {
  LIKELY_TERMINAL_PLACE,
  likelyTerminalPlaceOf,
  USUAL_RUNWAY,
  USUAL_TERMINAL,
  usualRunwayOf,
  usualTerminalOf,
} from './usual-views.js';

/** Where the departure gate and terminal are on the origin's layout, and the terminal it usually uses. */
@Resolver(() => Departure)
export class DepartureGateResolver {
  constructor(
    private readonly layouts: AirportLayouts,
    private readonly usual: UsualTerminalService,
  ) {}

  @ResolveField(() => GatePlace, GATE_PLACE)
  gatePlace(@Parent() departure: Departure) {
    return gatePlaceOf(departure, this.layouts);
  }

  @ResolveField(() => TerminalPlace, TERMINAL_PLACE)
  terminalPlace(@Parent() departure: Departure) {
    return terminalPlaceOf(departure, this.layouts);
  }

  @ResolveField(() => String, USUAL_TERMINAL)
  usualTerminal(@Parent() departure: Departure, @Context() context: GraphqlContext) {
    return usualTerminalOf(departure, 'departure', context, this.usual);
  }

  @ResolveField(() => TerminalPlace, LIKELY_TERMINAL_PLACE)
  likelyTerminalPlace(@Parent() departure: Departure, @Context() context: GraphqlContext) {
    return likelyTerminalPlaceOf(departure, 'departure', context, {
      usual: this.usual,
      layouts: this.layouts,
    });
  }

  @ResolveField(() => String, USUAL_RUNWAY)
  usualRunway(@Parent() departure: Departure, @Context() context: GraphqlContext) {
    return usualRunwayOf(departure, 'departureRunway', context, this.usual);
  }
}
