import { Field, Int, ObjectType } from '@nestjs/graphql';

import { LocalDate } from '../scalars.js';
import { Flight } from './flight.js';

// What's known of a flight's plane beyond its type and tail number
// (aircraft.resolver.ts): the FAA's registry, bundled
// (src/reference/aircraft-registry.ts), and the caller's flights on it.

@ObjectType({ description: 'Added: an engine as fitted to a plane.' })
export class AircraftEngine {
  @Field({ description: 'GE, CFM, Pratt & Whitney ...' })
  maker: string;

  @Field({ description: 'GEnx-1B.' })
  name: string;

  @Field(() => Int, { nullable: true, description: 'Of one engine, in pounds; null if unknown.' })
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

  @Field(() => String, { nullable: true, description: 'Its Mode S address, in hex: A2CB33.' })
  transponderCode: string | null;

  @Field(() => AircraftEngine, { nullable: true })
  engine: AircraftEngine | null;

  @Field(() => LocalDate, { description: 'The day of the registry this is from.' })
  asOf: string;
}

@ObjectType({ description: 'Added: how many of a type were built in a year.' })
export class FleetYear {
  @Field(() => Int)
  year: number;

  @Field(() => Int, { description: 'US-registered planes, the airline’s among them.' })
  registered: number;

  @Field(() => Int, { nullable: true, description: 'The airline’s; null when not known.' })
  airlineRegistered: number | null;
}

@ObjectType({ description: 'Added: how many US-registered planes of a type have an engine.' })
export class FleetEngine {
  @Field()
  maker: string;

  @Field()
  name: string;

  @Field(() => Int)
  registered: number;
}

@ObjectType({ description: 'Added: how many of a type were delivered worldwide.' })
export class FleetDelivered {
  @Field(() => Int, { description: 'Delivered, whether or not they still fly.' })
  count: number;

  @Field({ description: 'Whose figure it is: Boeing.' })
  by: string;

  @Field(() => LocalDate)
  asOf: string;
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

@ObjectType({ description: 'Added: the caller’s earlier flights on the same plane.' })
export class SamePlane {
  @Field(() => [Flight], { description: 'Latest first. Empty: the first since `since`.' })
  flights: Flight[];

  @Field(() => Date, {
    description: 'How far back it can look: tail numbers are cleared from flights before this.',
  })
  since: Date;
}
