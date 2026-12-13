import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import { GATE_PLACE, gatePlaceOf, TERMINAL_PLACE, terminalPlaceOf } from './layout-views.js';
import { Departure } from './models/flight.js';
import { GatePlace, TerminalPlace } from './models/layout.js';

/** Where the departure gate and terminal are on the origin's layout. */
@Resolver(() => Departure)
export class DepartureGateResolver {
  constructor(private readonly layouts: AirportLayouts) {}

  @ResolveField(() => GatePlace, GATE_PLACE)
  gatePlace(@Parent() departure: Departure) {
    return gatePlaceOf(departure, this.layouts);
  }

  @ResolveField(() => TerminalPlace, TERMINAL_PLACE)
  terminalPlace(@Parent() departure: Departure) {
    return terminalPlaceOf(departure, this.layouts);
  }
}
