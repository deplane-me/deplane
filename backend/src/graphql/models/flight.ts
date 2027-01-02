import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

// A flight's types (code first: CONTRACT.md's schema, field for field).
// Flight's own fields, worked out from a flight record, are on its resolvers
// (flight.resolver.ts, flight-relations.resolver.ts).

@ObjectType()
export class Flight {
  @Field(() => ID)
  id: string;
}

@ObjectType({
  description:
    "The airline's seats per cabin, as it files them: about right, not this aircraft's own layout. US carriers file domestic first class as business, and premium economy is usually counted in economy.",
})
export class Seats {
  @Field(() => Int, { description: 'Seats in first. 0 when it has none, or files it as business.' })
  first: number;

  @Field(() => Int, { description: "Seats in business, US carriers' domestic first among them." })
  business: number;

  @Field(() => Int, { description: 'Seats in economy, premium economy usually among them.' })
  economy: number;

  @Field(() => Int, { description: 'All three together.' })
  total: number;
}

@ObjectType()
export class Aircraft {
  @Field(() => String, { nullable: true, description: 'Boeing 787-9.' })
  type: string | null;

  @Field(() => String, { nullable: true, description: 'ICAO type: B789.' })
  typeCode: string | null;

  @Field(() => String, { nullable: true, description: 'The tail: N37502.' })
  registration: string | null;

  /** Not served: the airline flying it, whose planes `fleet` counts (aircraft.resolver.ts). */
  airlineIcao: string;

  @Field(() => Seats, {
    nullable: true,
    description: "Added: the airline's seats per cabin; null when the provider doesn't say.",
  })
  seats: Seats | null;
}

@ObjectType({
  description:
    'Out is leaving the gate, off is wheels up. Estimates are null until the provider gives one.',
})
export class Departure {
  @Field(() => String, { nullable: true })
  terminal: string | null;

  @Field(() => String, { nullable: true })
  gate: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'The gate before the last change, and when the backend saw it change.',
  })
  gateWas: string | null;

  @Field(() => Date, { nullable: true })
  gateChangedAt: Date | null;

  @Field(() => Date, { nullable: true })
  scheduledOut: Date | null;

  @Field(() => Date, { nullable: true })
  estimatedOut: Date | null;

  @Field(() => Date, { nullable: true })
  actualOut: Date | null;

  @Field(() => Date, { nullable: true })
  scheduledOff: Date | null;

  @Field(() => Date, { nullable: true })
  estimatedOff: Date | null;

  @Field(() => Date, { nullable: true })
  actualOff: Date | null;

  @Field(() => String, {
    description: 'Added: the IANA zone to show these times in, the origin’s: America/Los_Angeles.',
  })
  timeZone: string;

  /** Not served: the origin, whose layout `gatePlace` looks on (layout.resolver.ts). */
  airportIcao: string;

  /** Not served: the saved leg, whose usual terminal `usualTerminal` reads (usual-views.ts); null for a search result. */
  legId: string | null;
}

@ObjectType({
  description:
    'On is wheels down, in is at the gate. Some flights never get a gate time: down an hour without one, the scheduled and estimated in are null too, so show the on times.',
})
export class Arrival {
  @Field(() => String, { nullable: true })
  terminal: string | null;

  @Field(() => String, { nullable: true })
  gate: string | null;

  @Field(() => String, { nullable: true })
  baggage: string | null;

  @Field(() => String, {
    nullable: true,
    description: "Added: the runway it landed on, in FlightAware's style (4L, 26R), once known.",
  })
  runway: string | null;

  @Field(() => Date, { nullable: true })
  scheduledOn: Date | null;

  @Field(() => Date, { nullable: true })
  estimatedOn: Date | null;

  @Field(() => Date, { nullable: true })
  actualOn: Date | null;

  @Field(() => Date, { nullable: true })
  scheduledIn: Date | null;

  @Field(() => Date, { nullable: true })
  estimatedIn: Date | null;

  @Field(() => Date, { nullable: true })
  actualIn: Date | null;

  @Field(() => String, {
    description:
      'Added: the IANA zone to show these times in, where it lands: the diversion airport’s when diverted.',
  })
  timeZone: string;

  /** Not served: where it lands (the diversion airport when diverted), whose layout `gatePlace` looks on. */
  airportIcao: string;

  /** Not served: the saved leg, whose usual terminal `usualTerminal` reads (usual-views.ts); null for a search result. */
  legId: string | null;
}

@ObjectType()
export class Position {
  @Field(() => Date)
  at: Date;

  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;

  @Field(() => Int, { nullable: true })
  altitudeFeet: number | null;

  @Field(() => Int, { nullable: true })
  groundSpeedMph: number | null;

  @Field(() => Float, { nullable: true, description: 'Degrees from north.' })
  heading: number | null;
}

@ObjectType()
export class History {
  @Field(() => [Int], {
    nullable: 'items',
    description:
      'Minutes late at the gate per stored day, oldest first; null was cancelled. At most 60.',
  })
  delays: (number | null)[];

  @Field(() => Int, {
    nullable: true,
    description: 'The usual gate-to-gate minutes over those flights.',
  })
  usualMinutes: number | null;

  @Field(() => Int, { description: 'How many of those flights were diverted.' })
  divertedCount: number;

  @Field(() => Int, {
    deprecationReason: 'Use divertedCount. Kept for iOS 1.0.',
  })
  diverted: number;
}

@ObjectType()
export class Change {
  @Field(() => Date)
  at: Date;

  @Field({ description: 'departure.gate, arrival.estimatedIn, phase ...' })
  field: string;

  @Field(() => String, { nullable: true })
  old: string | null;

  @Field(() => String, { nullable: true })
  new: string | null;

  @Field({ description: 'A plain sentence: Gate changed from G98 to G94.' })
  text: string;
}

@ObjectType({ description: 'Added: something that moved a lot, from one or more changes.' })
export class BigShift {
  @Field(() => Date, { description: 'When its latest step came in.' })
  at: Date;

  @Field({ description: 'As Change.field: departure.gate, arrival.estimatedIn, phase ...' })
  field: string;

  @Field(() => String, {
    nullable: true,
    description: 'Before all its steps; for a time `fromSchedule`, the schedule.',
  })
  old: string | null;

  @Field(() => String, { nullable: true })
  new: string | null;

  @Field({ description: 'Its latest change’s sentence.' })
  text: string;

  @Field(() => Int, {
    nullable: true,
    description: 'For a time, the minutes from `old` to `new`: negative is earlier.',
  })
  minutes: number | null;

  @Field({ description: 'The minutes are against the schedule, not a time told before.' })
  fromSchedule: boolean;
}

@ObjectType({ description: 'Added: what every provider call about one flight cost.' })
export class FlightSpend {
  @Field(() => Int, { description: 'Polls, refreshes and delay lookups made for it.' })
  calls: number;

  @Field(() => Float, { description: 'Calls still pending at their estimate.' })
  spentUsd: number;
}
