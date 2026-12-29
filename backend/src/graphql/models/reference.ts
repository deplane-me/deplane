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

const NOT_KEPT = 'Not kept: always null. Kept for iOS 1.0.';
const USE_COORDINATES = 'Use coordinates: this is 0 where it isn’t known. Kept for iOS 1.0.';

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

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  callsign: string | null;

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  alliance: string | null;

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  phone: string | null;

  @Field(() => String, { nullable: true, deprecationReason: NOT_KEPT })
  website: string | null;
}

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

  @Field(() => Coordinates, {
    nullable: true,
    description:
      'Added: where it is. Null when not known: an airport filled in from FlightAware whose data has since been cleared, which is only its codes.',
  })
  coordinates: Coordinates | null;

  @Field(() => Float, { deprecationReason: USE_COORDINATES })
  latitude: number;

  @Field(() => Float, { deprecationReason: USE_COORDINATES })
  longitude: number;
}
