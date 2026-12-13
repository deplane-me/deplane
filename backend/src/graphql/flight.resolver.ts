import { Context, Float, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { splitIdent } from '../flights/flight-id.js';
import type { FlightRecord } from '../flights/store.js';
import { milesBetween, placeOf } from '../geo.js';
import { aircraftTypeName } from '../reference/aircraft-types.js';
import type { GraphqlContext } from './loaders.js';
import { Aircraft, Arrival, Departure, Flight } from './models/flight.js';
import { Airline, Airport, FlightPhase } from './models/reference.js';
import { LocalDate } from './scalars.js';
import { airlineOf, airportOf, PHASE } from './views.js';

/** A flight's own fields, from its record (flight-relations.resolver.ts has the rest). */
@Resolver(() => Flight)
export class FlightResolver {
  @ResolveField(() => Airline, { description: 'The operating airline.' })
  async airline(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    return airlineOf(await context.loaders.airline.load(flight.airlineIcao), flight.airlineIcao);
  }

  @ResolveField(() => String, { description: 'Just the digits and suffix: 60.' })
  number(@Parent() flight: FlightRecord): string {
    return flight.flightNumber;
  }

  @ResolveField(() => LocalDate)
  localDepartureDate(@Parent() flight: FlightRecord): string {
    return flight.localDepartureDate;
  }

  @ResolveField(() => Airport)
  async origin(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    return airportOf(await context.loaders.airport.load(flight.originIcao), flight.originIcao);
  }

  @ResolveField(() => Airport, {
    description: 'Where it was going. On a diversion this stays the planned one.',
  })
  async destination(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    const icao = flight.destinationIcao;
    return airportOf(await context.loaders.airport.load(icao), icao);
  }

  @ResolveField(() => Airport, {
    nullable: true,
    description: 'Where it went or is going instead, when diverted.',
  })
  async divertedTo(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    const icao = flight.divertedToIcao;
    return icao === null ? null : airportOf(await context.loaders.airport.load(icao), icao);
  }

  @ResolveField(() => FlightPhase)
  phase(@Parent() flight: FlightRecord): FlightPhase {
    return PHASE[flight.phase];
  }

  @ResolveField(() => [String], {
    description: 'The same flight sold under other numbers: UA 7201.',
  })
  async codeshares(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    const idents = flight.codeshares.flatMap((ident) => splitIdent(ident) ?? []);
    const airlines = await context.loaders.airline.loadMany(idents.map((ident) => ident.airline));
    return idents.map((ident, index) => {
      const row = airlines[index];
      const iata = row instanceof Error || row === undefined ? null : (row?.iata ?? null);
      return `${iata ?? ident.airline} ${ident.number}`;
    });
  }

  @ResolveField(() => Int, { nullable: true })
  async distanceMiles(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    if (flight.distanceMiles !== null) {
      return flight.distanceMiles;
    }
    // Not given (a timetable entry): the great-circle distance.
    const [origin, destination] = await Promise.all([
      context.loaders.airport.load(flight.originIcao),
      context.loaders.airport.load(flight.destinationIcao),
    ]);
    const from = placeOf(origin);
    const to = placeOf(destination);
    // An airport reduced to its codes (retention/) has no coordinates to measure from.
    return from === null || to === null ? null : milesBetween(from, to);
  }

  @ResolveField(() => Aircraft, { nullable: true })
  aircraft(@Parent() flight: FlightRecord): Aircraft | null {
    const { aircraftTypeCode: typeCode, registration } = flight;
    if (typeCode === null && registration === null) {
      return null;
    }
    const type = typeCode === null ? null : (aircraftTypeName(typeCode) ?? null);
    return { type, typeCode, registration };
  }

  @ResolveField(() => Departure)
  async departure(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    const changes = flight.legId === null ? [] : await context.loaders.changes.load(flight.legId);
    // The latest gate change, newest first.
    const moved = changes.find(
      (change) => change.field === 'departure.gate' && change.old !== null,
    );
    const { times } = flight;
    const origin = await context.loaders.airport.load(flight.originIcao);
    return {
      timeZone: airportOf(origin, flight.originIcao).timeZone,
      airportIcao: flight.originIcao,
      legId: flight.legId,
      terminal: flight.depTerminal,
      gate: flight.depGate,
      gateWas: moved?.old ?? null,
      gateChangedAt: moved?.createdAt ?? null,
      scheduledOut: times.scheduledOut,
      estimatedOut: times.estimatedOut,
      actualOut: times.actualOut,
      scheduledOff: times.scheduledOff,
      estimatedOff: times.estimatedOff,
      actualOff: times.actualOff,
    };
  }

  @ResolveField(() => Arrival)
  async arrival(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<Arrival> {
    const { times } = flight;
    const landsAt = flight.divertedToIcao ?? flight.destinationIcao;
    return {
      timeZone: airportOf(await context.loaders.airport.load(landsAt), landsAt).timeZone,
      airportIcao: landsAt,
      legId: flight.legId,
      terminal: flight.arrTerminal,
      gate: flight.arrGate,
      baggage: flight.baggage,
      scheduledOn: times.scheduledOn,
      estimatedOn: times.estimatedOn,
      actualOn: times.actualOn,
      scheduledIn: times.scheduledIn,
      estimatedIn: times.estimatedIn,
      actualIn: times.actualIn,
    };
  }

  @ResolveField(() => Float, {
    nullable: true,
    description: "0...1 while it's in the air; null otherwise.",
  })
  progress(@Parent() flight: FlightRecord): number | null {
    const { actualOff, actualOn, estimatedOn, scheduledOn } = flight.times;
    if (actualOff === null || actualOn !== null) {
      return null;
    }
    if (flight.progressPercent !== null) {
      return Math.min(1, Math.max(0, flight.progressPercent / 100));
    }
    // No figure from the provider: how much of the time to landing has gone.
    const landing = estimatedOn ?? scheduledOn;
    if (landing === null || flight.observedAt === null) {
      return null;
    }
    const share =
      (flight.observedAt.getTime() - actualOff.getTime()) /
      (landing.getTime() - actualOff.getTime());
    return Math.min(1, Math.max(0, Math.round(share * 100) / 100));
  }

  /** Saved by the caller (docs/api.md, "Users"): another user's save of the same leg isn't theirs. */
  @ResolveField(() => Boolean)
  async saved(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    return flight.legId !== null && (await context.loaders.savedByMe.load(flight.legId));
  }

  @ResolveField(() => Boolean, {
    description:
      'Added: whether the caller saved it for a friend (setFlightForFriend), not as their own travel: the app lists it with friends’ flights. False when not saved.',
  })
  async forFriend(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    return (
      flight.legId !== null &&
      (await context.loaders.forFriendByMe.load(flight.legId)) !== undefined
    );
  }

  @ResolveField(() => String, {
    nullable: true,
    description:
      'Added: whose flight it is, as the caller named them when they saved it for a friend (“Mum”); null otherwise.',
  })
  async friendName(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    if (flight.legId === null) {
      return null;
    }
    return (await context.loaders.forFriendByMe.load(flight.legId))?.friendName ?? null;
  }

  @ResolveField(() => Date, {
    nullable: true,
    description: 'When the provider was last asked about this flight.',
  })
  observedAt(@Parent() flight: FlightRecord): Date | null {
    return flight.observedAt;
  }

  @ResolveField(() => String, { description: 'provider name: aeroapi, fake.' })
  source(@Parent() flight: FlightRecord): string {
    return flight.provider;
  }

  @ResolveField(() => Date, {
    nullable: true,
    description:
      'Added: when the backend asks the provider next, for a saved flight being tracked.',
  })
  nextPollAt(@Parent() flight: FlightRecord): Date | null {
    return flight.nextPollAt;
  }
}
