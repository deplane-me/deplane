import { Field, Float, ObjectType, registerEnumType } from '@nestjs/graphql';

// The schema's reference types and enums (code first: CONTRACT.md's schema,
// field for field). schema.graphql is printed from these and the other
// model files (test/schema.spec.ts) and checked against the contract.

export enum FlightPhase {
  SCHEDULED = 'SCHEDULED',
  DEPARTED = 'DEPARTED',
  EN_ROUTE = 'EN_ROUTE',
  LANDED = 'LANDED',
  ARRIVED = 'ARRIVED',
  CANCELLED = 'CANCELLED',
  DIVERTED = 'DIVERTED',
}
registerEnumType(FlightPhase, { name: 'FlightPhase' });

export enum Operations {
  NORMAL = 'NORMAL',
  MINOR = 'MINOR',
  MAJOR = 'MAJOR',
}
registerEnumType(Operations, { name: 'Operations' });

const NOT_KEPT = 'Not kept: always null';

@ObjectType()
export class Airline {
  @Field({ description: 'ICAO, the key: UAL.' })
  icao: string;

  @Field(() => String, {
    nullable: true,
    description: 'IATA, as printed on tickets; not unique across airlines: UA.',
  })
  iata: string | null;

  @Field()
  name: string;

  // Deplane keeps an airline's codes, name and country only: these four
  // are always null, kept so apps that still ask for them (1.0.0) aren't
  // refused. Take them out once those apps are gone (docs/api-versioning.md).
  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  callsign: null;

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  alliance: null;

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  phone: null;

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  website: null;
}

const UNKNOWN_IS_ZERO = 'Use coordinates: this is 0 where it isn’t known.';

@ObjectType({ description: 'Added: a place, in degrees (WGS 84).' })
export class Coordinates {
  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;
}

@ObjectType()
export class Airport {
  @Field({ description: 'ICAO, the key: KSFO.' })
  icao: string;

  @Field(() => String, {
    nullable: true,
    description: 'IATA: SFO. Null for the few airports without one.',
  })
  iata: string | null;

  @Field()
  name: string;

  @Field(() => String, { nullable: true })
  city: string | null;

  @Field(() => String, { nullable: true, description: 'ISO 3166-1 alpha-2.' })
  countryCode: string | null;

  @Field({ description: 'IANA zone: America/Los_Angeles.' })
  timeZone: string;

  // Non-null in the first API, so 0 for an airport whose coordinates aren't
  // known: kept for the apps that ask for them (the iPhone app 1.0.0), which
  // would fail to read a null. Take them out once those apps are gone
  // (docs/api-versioning.md).
  @Field(() => Float, { deprecationReason: UNKNOWN_IS_ZERO })
  latitude: number;

  @Field(() => Float, { deprecationReason: UNKNOWN_IS_ZERO })
  longitude: number;

  @Field(() => Coordinates, {
    nullable: true,
    description:
      'Added: where it is. Null when not known: an airport filled in from FlightAware whose data has since been cleared, which is only its codes.',
  })
  coordinates: Coordinates | null;
}
