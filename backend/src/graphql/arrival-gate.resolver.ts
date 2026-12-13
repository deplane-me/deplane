import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import { GATE_PLACE, gatePlaceOf, TERMINAL_PLACE, terminalPlaceOf } from './layout-views.js';
import { Arrival } from './models/flight.js';
import { GatePlace, TerminalPlace } from './models/layout.js';

/**
 * Where the arrival gate and terminal are on the layout of the airport it
 * lands at (the diversion airport when diverted).
 */
@Resolver(() => Arrival)
export class ArrivalGateResolver {
  constructor(private readonly layouts: AirportLayouts) {}

  @ResolveField(() => GatePlace, GATE_PLACE)
  gatePlace(@Parent() arrival: Arrival) {
    return gatePlaceOf(arrival, this.layouts);
  }

  @ResolveField(() => TerminalPlace, TERMINAL_PLACE)
  terminalPlace(@Parent() arrival: Arrival) {
    return terminalPlaceOf(arrival, this.layouts);
  }
}
