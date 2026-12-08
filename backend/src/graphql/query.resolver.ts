import { Args, Context, ID, Query, Resolver } from '@nestjs/graphql';

import { FlightsService } from '../flights/flights.service.js';
import { LiveService } from '../flights/live.service.js';
import { MyFlightsService } from '../flights/my-flights.service.js';
import { SearchService } from '../flights/search.service.js';
import { ServerId } from '../server/server-id.service.js';
import type { GraphqlContext } from './loaders.js';
import { Flight } from './models/flight.js';
import { AirportConditions, MyFlights } from './models/lists.js';
import { LocalDate } from './scalars.js';

/**
 * The queries (CONTRACT.md): my flights, one flight, searches, airports
 * (usage: usage.resolver.ts). Each in the request's data source (context.dataSource).
 */
@Resolver()
export class QueryResolver {
  constructor(
    private readonly flights: FlightsService,
    private readonly mine: MyFlightsService,
    private readonly search: SearchService,
    private readonly live: LiveService,
    private readonly server: ServerId,
  ) {}

  @Query(() => MyFlights, {
    description: 'Saved flights that haven’t finished, soonest first, and the log.',
  })
  async myFlights(@Context() context: GraphqlContext) {
    const mine = await this.mine.myFlights(context.dataSource, context.userId);
    return { ...mine, serverId: await this.server.id() };
  }

  @Query(() => Flight, {
    nullable: true,
    description:
      'One flight, saved or found by a search lately, as stored: asks the provider nothing. Null when nothing is stored for it.',
  })
  flight(@Args('id', { type: () => ID }) id: string, @Context() context: GraphqlContext) {
    return this.flights.flight(context.dataSource, id);
  }

  @Query(() => [Flight], {
    description:
      'A number’s legs on a local departure date. `airline` is IATA or ICAO as typed (UA, UAL); a marketing (codeshare) number finds the operated flight.',
  })
  flightsByNumber(
    @Args('airline') airline: string,
    @Args('number') number: string,
    @Args('on', { type: () => LocalDate }) on: string,
    @Context() context: GraphqlContext,
  ) {
    return this.search.byNumber(context.dataSource, airline, number, on);
  }

  @Query(() => [Flight], {
    description:
      'Flights from one airport to another on the origin’s local date. Codes are IATA or ICAO. Always send `destination`: it will be required in a future API version. Without it (an older app’s “anywhere”) the answer is only the first 45 flights of the day from `origin`, not all of them.',
  })
  flightsByRoute(
    @Args('origin') origin: string,
    @Args('destination', {
      type: () => String,
      nullable: true,
      description:
        'Where the flights go. Optional only so older apps that leave it out still work; to be required in a future API version. Left out, the answer is capped at the first 45 flights of the day.',
    })
    destination: string | null,
    @Args('on', { type: () => LocalDate }) on: string,
    @Context() context: GraphqlContext,
  ) {
    return this.search.byRoute(context.dataSource, origin, destination ?? null, on);
  }

  @Query(() => [AirportConditions], {
    description:
      'How airports are running (their delays), as the saved flights’ polls last stored them (within 3 hours). An airport with nothing recent is left out. Asks the provider nothing. Empty while the server has airports’ conditions switched off, as it ships.',
  })
  airportConditions(
    @Args('codes', { type: () => [String] }) codes: string[],
    @Context() context: GraphqlContext,
  ) {
    return this.live.conditions(context.dataSource, codes);
  }
}
