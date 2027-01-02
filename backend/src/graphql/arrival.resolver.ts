import { Inject } from '@nestjs/common';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { Clock } from '../clock.js';
import { timesToShow } from '../flights/phase.js';
import { POLL_SCHEDULE, type PollSchedule } from '../flights/poll-schedule.js';
import type { FlightRecord } from '../flights/store.js';
import type { GraphqlContext } from './loaders.js';
import { Arrival, Flight } from './models/flight.js';
import { airportOf } from './views.js';

/** A flight's arrival: its times as they're to be shown now (phase.ts, timesToShow), so no client works that out. */
@Resolver(() => Flight)
export class ArrivalResolver {
  constructor(
    private readonly clock: Clock,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  @ResolveField(() => Arrival)
  async arrival(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<Arrival> {
    const now = this.clock.at(flight.dataSource);
    const times = timesToShow(flight.phase, flight.times, now, this.schedule);
    const landsAt = flight.divertedToIcao ?? flight.destinationIcao;
    return {
      timeZone: airportOf(await context.loaders.airport.load(landsAt), landsAt).timeZone,
      airportIcao: landsAt,
      legId: flight.legId,
      terminal: flight.arrTerminal,
      gate: flight.arrGate,
      baggage: flight.baggage,
      runway: flight.arrRunway,
      scheduledOn: times.scheduledOn,
      estimatedOn: times.estimatedOn,
      actualOn: times.actualOn,
      scheduledIn: times.scheduledIn,
      estimatedIn: times.estimatedIn,
      actualIn: times.actualIn,
    };
  }
}
