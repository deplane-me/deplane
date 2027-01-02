import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { GroundTrackService } from '../flights/ground-track.service.js';
import { LiveService } from '../flights/live.service.js';
import { bigShifts } from '../flights/shifts.js';
import { type FlightRecord, FlightStore } from '../flights/store.js';
import type { GraphqlContext } from './loaders.js';
import { BigShift, Change, Flight, FlightSpend, History, Position } from './models/flight.js';
import { ProviderCall } from './models/lists.js';
import { callStatusOf } from './views.js';

/** The most of a flight's calls `Flight.calls` gives. */
const FLIGHT_CALLS = 100;

const isRecord = (value: FlightRecord | Error | null): value is FlightRecord =>
  value !== null && !(value instanceof Error);

/** A flight's fields that reach past its record: position, its plane's day, history, changes, calls. */
@Resolver(() => Flight)
export class FlightRelationsResolver {
  constructor(
    private readonly live: LiveService,
    private readonly store: FlightStore,
    private readonly ground: GroundTrackService,
  ) {}

  @ResolveField(() => Position, {
    nullable: true,
    description:
      'Where it was last seen, while in the air, if a position is stored; asks the provider nothing (estimate it from the times instead).',
  })
  position(@Parent() flight: FlightRecord) {
    return this.live.position(flight);
  }

  @ResolveField(() => [Position], {
    description:
      'Added: where it has been seen on the ground since it left the gate (or landed), oldest first, as its last poll found it, about every 5 minutes. Empty when it isn’t taxiing, or hasn’t been seen: not every airport has coverage. Each has its own time, so the last may be minutes old; asks the provider nothing.',
  })
  groundTrack(@Parent() flight: FlightRecord) {
    return this.ground.track(flight);
  }

  @ResolveField(() => Flight, {
    nullable: true,
    description: 'The flight the same aircraft flies in on, while this one hasn’t left.',
  })
  inbound(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    if (flight.phase !== 'scheduled' || flight.inboundLegId === null) {
      return null;
    }
    return context.loaders.record.load(flight.inboundLegId);
  }

  @ResolveField(() => [Flight], {
    description: 'The aircraft’s legs before `inbound`, most recent first. Empty when unknown.',
  })
  async earlierLegs(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    if (flight.inboundLegId === null || flight.legId === null) {
      return [];
    }
    const inbound = await context.loaders.record.load(flight.inboundLegId);
    const before = inbound?.times.scheduledOut ?? null;
    if (inbound === null || inbound.registration === null || before === null) {
      return [];
    }
    const ids = await this.store.aircraftLegsBefore(
      flight.dataSource,
      inbound.registration,
      before,
      [flight.legId, flight.inboundLegId],
    );
    return (await context.loaders.record.loadMany(ids)).filter((record) => isRecord(record));
  }

  @ResolveField(() => History, {
    nullable: true,
    description:
      'This number’s record on this route from what the backend has stored. Null until it has stored any.',
  })
  history(@Parent() flight: FlightRecord, @Context() context: GraphqlContext) {
    return context.loaders.history.load(flight);
  }

  @ResolveField(() => [Change], {
    description: 'What changed, newest first: gates, times, cancellations.',
  })
  async changes(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<Change[]> {
    if (flight.legId === null) {
      return [];
    }
    const rows = await context.loaders.changes.load(flight.legId);
    return rows.map((row) => ({
      at: row.createdAt,
      field: row.field,
      old: row.old,
      new: row.new,
      text: row.text,
    }));
  }

  @ResolveField(() => [BigShift], {
    description:
      'Added: only what moved a lot, newest first, out of `changes`: a departure or arrival 15 minutes or more from the last one told here (or the schedule), so small moves add up; another gate, terminal, belt or aircraft type; a cancellation or diversion. The same for whoever asks, whenever.',
  })
  async bigShifts(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<BigShift[]> {
    return flight.legId === null
      ? []
      : bigShifts(await context.loaders.changes.load(flight.legId), flight.times);
  }

  @ResolveField(() => [ProviderCall], {
    description: `Added: the provider calls made for it (its polls, refreshes, delay lookups), newest first, at most ${String(FLIGHT_CALLS)}. The search that found it is on no flight.`,
  })
  async calls(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<ProviderCall[]> {
    if (flight.legId === null) {
      return [];
    }
    const [rows, airline] = await Promise.all([
      context.loaders.calls.load(flight.legId),
      context.loaders.airline.load(flight.airlineIcao),
    ]);
    // Named as Usage.recentCalls names them: UA 60.
    const flightName = `${airline?.iata ?? flight.airlineIcao} ${flight.flightNumber}`;
    return rows.slice(0, FLIGHT_CALLS).map((row) => ({
      at: row.calledAt,
      endpoint: row.endpoint,
      purpose: row.purpose,
      status: callStatusOf(row.status),
      pages: row.pages,
      costUsd: row.costUsd,
      flightId: flight.id,
      flightName,
    }));
  }

  @ResolveField(() => FlightSpend, {
    description: 'Added: what all its provider calls cost, however many.',
  })
  async spend(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<FlightSpend> {
    const rows = flight.legId === null ? [] : await context.loaders.calls.load(flight.legId);
    const spent = rows.reduce((sum, row) => sum + row.costUsd, 0);
    return { calls: rows.length, spentUsd: Math.round(spent * 1_000_000) / 1_000_000 };
  }
}
