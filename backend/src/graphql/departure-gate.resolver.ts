import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import { GATE_PLACE, gatePlaceOf } from './layout-views.js';
import { Departure } from './models/flight.js';
import { GatePlace } from './models/layout.js';

/** Where the departure gate is on the origin's layout. */
@Resolver(() => Departure)
export class DepartureGateResolver {
  constructor(private readonly layouts: AirportLayouts) {}

  @ResolveField(() => GatePlace, GATE_PLACE)
  gatePlace(@Parent() departure: Departure) {
    return gatePlaceOf(departure, this.layouts);
  }
}
