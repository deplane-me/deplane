import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import type { ConditionsRow } from '../flights/live.service.js';
import type { GraphqlContext } from './loaders.js';
import { AirportConditions } from './models/lists.js';
import { Airport, Operations } from './models/reference.js';
import { airportOf, operationsOf } from './views.js';

/**
 * An airport's conditions: the airport itself, how it's running in the
 * schema's terms, and when that was fetched. Weather isn't fetched: its
 * fields answer null.
 */
@Resolver(() => AirportConditions)
export class AirportConditionsResolver {
  @ResolveField(() => Airport)
  async airport(@Parent() row: ConditionsRow, @Context() context: GraphqlContext) {
    return airportOf(await context.loaders.airport.load(row.icao), row.icao);
  }

  @ResolveField(() => Operations, { nullable: true })
  operations(@Parent() row: ConditionsRow): Operations | null {
    return operationsOf(row.operations);
  }

  @ResolveField()
  observedAt(@Parent() row: ConditionsRow): Date {
    return row.fetchedAt;
  }

  @ResolveField()
  temperatureF(): null {
    return null;
  }

  @ResolveField()
  sky(): null {
    return null;
  }

  @ResolveField()
  raw(): null {
    return null;
  }
}
