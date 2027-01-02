import { Field, Float, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

import { EarlierShape, FleetBasis } from '../../reference/aircraft-files.js';
import { LocalDate } from '../scalars.js';
import { Flight } from './flight.js';

// What's known of a flight's plane beyond its type and tail number
// (aircraft.resolver.ts): the FAA's registry, bundled
// (src/reference/aircraft-registry.ts), and the caller's flights on it.

registerEnumType(EarlierShape, {
  name: 'EarlierShape',
  description: 'Added: roughly what a plane looked like, for a small drawing of it.',
});

registerEnumType(FleetBasis, {
  name: 'FleetBasis',
  description:
    'Added: what an airline’s planes are counted by. DELIVERED: the maker delivered them to it, so a plane it leases counts for the owner. FLYING: they fly for it now.',
});

@ObjectType({ description: 'Added: a plane a tail number was on before.' })
export class EarlierPlane {
  @Field({ description: 'Douglas DC-2.' })
  name: string;

  @Field({ description: 'As short as it’s still known by: DC-2.' })
  shortName: string;

  @Field(() => EarlierShape, {
    nullable: true,
    description: 'Null when none is like it.',
  })
  shape: EarlierShape | null;

  @Field(() => Float, { description: 'Nose to tail; a balloon’s width.' })
  lengthMeters: number;

  @Field({ description: 'Whether it’s one to tell of first, as a DC-3 is.' })
  notable: boolean;

  @Field(() => Int, { description: 'The year the number came off it.' })
  until: number;
}

@ObjectType({ description: 'Added: the airline Boeing built a plane for.' })
export class AircraftBuiltFor {
  @Field({
    description: 'As it reads in a sentence: Continental, the Lion Air group.',
  })
  customer: string;

  @Field({ description: 'Boeing’s code for the customer: 24.' })
  code: string;

  @Field({
    description: 'The model with the code in it, from its sixth character: 737-724.',
  })
  model: string;

  @Field(() => Int, {
    nullable: true,
    description: 'The year the customer became part of the flight’s airline; null if it didn’t.',
  })
  joinedYear: number | null;
}

@ObjectType({
  description: 'Added: where a plane comes among the A320-family jets built.',
})
export class AircraftLinePlace {
  @Field(() => Int, {
    description: 'Roughly which it was, to the nearest hundred: 6100.',
  })
  about: number;

  @Field(() => Int, {
    description: 'Roughly which the newest in the registry is.',
  })
  newest: number;
}

@ObjectType({ description: 'Added: an engine as fitted to a plane.' })
export class AircraftEngine {
  @Field({ description: 'GE, CFM, Pratt & Whitney ...' })
  maker: string;

  @Field({ description: 'GEnx-1B.' })
  name: string;

  @Field(() => Int, {
    nullable: true,
    description: 'Of one engine, in pounds; null if unknown.',
  })
  thrustPounds: number | null;
}

@ObjectType({ description: 'Added: a plane as the US registry has it.' })
export class AircraftRegistry {
  @Field(() => Int, { nullable: true })
  builtYear: number | null;

  @Field(() => LocalDate, {
    nullable: true,
    description:
      'When the FAA certified it as airworthy: about when it was delivered, or years after it was built for one bought secondhand.',
  })
  certifiedOn: string | null;

  @Field(() => String, { nullable: true, description: 'The maker’s: 37815.' })
  serialNumber: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Its Mode S address, in hex: A2CB33.',
  })
  transponderCode: string | null;

  @Field(() => AircraftEngine, { nullable: true })
  engine: AircraftEngine | null;

  @Field(() => [EarlierPlane], {
    description:
      'The planes its tail number was on before, the first of them first. There may have been others.',
  })
  earlier: EarlierPlane[];

  @Field(() => AircraftBuiltFor, {
    nullable: true,
    description: 'Null when it was built for the flight’s airline, or it isn’t known.',
  })
  builtFor: AircraftBuiltFor | null;

  @Field(() => AircraftLinePlace, {
    nullable: true,
    description: 'Null for a type outside the A320 family.',
  })
  line: AircraftLinePlace | null;

  @Field(() => LocalDate, {
    description: 'The day of the registry this is from.',
  })
  asOf: string;
}

@ObjectType({ description: 'Added: how many of a type were built in a year.' })
export class FleetYear {
  @Field(() => Int)
  year: number;

  @Field(() => Int, {
    description: 'US-registered planes, the airline’s among them.',
  })
  registered: number;

  @Field(() => Int, {
    nullable: true,
    description: 'The airline’s; null when not known.',
  })
  airlineRegistered: number | null;
}

@ObjectType({
  description: 'Added: how many US-registered planes of a type have an engine.',
})
export class FleetEngine {
  @Field()
  maker: string;

  @Field()
  name: string;

  @Field(() => Int)
  registered: number;
}

@ObjectType({ description: 'Added: an airline’s planes of a type.' })
export class FleetAirline {
  @Field()
  name: string;

  @Field(() => Int)
  count: number;

  @Field({ description: 'One of the airline’s own colours: #0033A0.' })
  color: string;
}

@ObjectType({ description: 'Added: the airlines with the most of a type.' })
export class FleetAirlines {
  @Field(() => FleetBasis)
  basis: FleetBasis;

  @Field(() => LocalDate)
  asOf: string;

  @Field(() => [FleetAirline], {
    description: 'The most first: five, or six when two tie for fifth, or as many as are known.',
  })
  most: FleetAirline[];
}

@ObjectType({
  description: 'Added: how many of a type were delivered worldwide.',
})
export class FleetDelivered {
  @Field(() => Int, {
    description: 'Delivered, whether or not they still fly.',
  })
  count: number;

  @Field({ description: 'Whose figure it is: Boeing.' })
  by: string;

  @Field(() => LocalDate)
  asOf: string;

  @Field(() => FleetAirlines, { nullable: true })
  airlines: FleetAirlines | null;
}

@ObjectType({
  description: 'Added: the planes of this one’s type, and where it comes among them.',
})
export class AircraftFleet {
  @Field(() => Int, { description: 'US-registered planes of the type.' })
  registered: number;

  @Field(() => Int, {
    nullable: true,
    description: 'The flight’s airline’s of those; null when not known.',
  })
  airlineRegistered: number | null;

  @Field(() => Int, {
    nullable: true,
    description: 'Where the plane comes among the airline’s by age: 1 is the oldest.',
  })
  airlineRank: number | null;

  @Field(() => [FleetYear], {
    description:
      'By the year they were built, with no year left out from the first to the last. A plane whose year isn’t known is in none.',
  })
  years: FleetYear[];

  @Field(() => [FleetEngine], { description: 'The most fitted first.' })
  engines: FleetEngine[];

  @Field(() => FleetDelivered, { nullable: true })
  delivered: FleetDelivered | null;
}

@ObjectType({
  description: 'Added: the caller’s earlier flights on the same plane.',
})
export class SamePlane {
  @Field(() => [Flight], {
    description: 'Latest first. Empty: the first since `since`.',
  })
  flights: Flight[];

  @Field(() => Date, {
    description:
      'How far back it can look: when the caller’s earliest flown flight with a known tail number was due to leave, or this flight if there’s none.',
  })
  since: Date;
}
