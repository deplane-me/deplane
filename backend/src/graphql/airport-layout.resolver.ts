import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import { layoutOf } from './layout-views.js';
import { AirportLayout } from './models/layout.js';
import { Airport } from './models/reference.js';

/** An airport's layout from OpenStreetMap, wherever an airport is served. */
@Resolver(() => Airport)
export class AirportLayoutResolver {
  constructor(private readonly layouts: AirportLayouts) {}

  @ResolveField(() => AirportLayout, {
    nullable: true,
    description:
      'Added: the terminals and gates, where the server has them (the large US hubs and Auckland). Null otherwise.',
  })
  async layout(@Parent() airport: Airport) {
    const stored = await this.layouts.layout(airport.icao);
    return stored === null ? null : layoutOf(stored);
  }
}
