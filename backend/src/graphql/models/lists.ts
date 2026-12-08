import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

import { Flight } from './flight.js';
import { FlightDataProvider } from './provider.js';

// The schema's other types: my flights, airports now, the provider's usage
// (code first: CONTRACT.md's schema; fields marked "Added" go beyond it).

@ObjectType({ description: 'An airport-wide notice (the provider’s delay information).' })
export class Notice {
  @Field()
  text: string;
}

@ObjectType()
export class MyFlights {
  @Field(() => [Flight], {
    description: 'Not finished yet (or finished within the last 24 hours), by scheduled departure.',
  })
  flights: unknown[];

  @Field(() => [Flight], { description: 'Finished flights, newest first.' })
  past: unknown[];

  @Field(() => [Notice])
  notices: unknown[];

  @Field(() => [AirportConditions], {
    description:
      'Added: how the airports of `flights` are running, as airportConditions answers for them: so a copy the app keeps has them too. Empty while the server has airports’ conditions switched off, as it ships.',
  })
  conditions: unknown[];

  @Field(() => Date, {
    description:
      'Added: when the server built this answer, by its clock: how old a copy the app keeps is.',
  })
  generatedAt: Date;

  @Field(() => ID, {
    description:
      'Added: the server that answered, as serverInfo.id: a copy kept from another server is not this one’s.',
  })
  serverId: string;
}

const NO_WEATHER = 'Weather is no longer fetched';

/**
 * An airport's delays, as last fetched. The weather fields stay for the
 * app's contract and are always null. (Every field is worked out on its
 * resolver, airports.resolver.ts.)
 */
@ObjectType()
export class AirportConditions {
  @Field(() => Int, { nullable: true, deprecationReason: NO_WEATHER })
  temperatureF: null;

  @Field(() => String, { nullable: true, deprecationReason: NO_WEATHER })
  sky: null;

  @Field(() => String, { nullable: true, deprecationReason: NO_WEATHER })
  raw: null;

  @Field(() => Date, {
    nullable: true,
    description: 'When the delays were fetched from the provider.',
  })
  observedAt: Date | null;
}

@ObjectType({ description: 'One call to the flight data provider (added: the status page’s).' })
export class ProviderCall {
  @Field(() => Date)
  at: Date;

  @Field({ description: 'The endpoint, as its price list names it: /flights/{ident}.' })
  endpoint: string;

  @Field({ description: 'Why: track (the saved flights’ share), search, refresh, …' })
  purpose: string;

  @Field({ description: 'pending, ok or error.' })
  status: string;

  @Field(() => Int, { description: 'Result sets: pages of up to 15 records.' })
  pages: number;

  @Field(() => Float)
  costUsd: number;

  @Field(() => ID, {
    nullable: true,
    description:
      'Added: the flight it was for, as Query.flight takes it: UAL60-KSFO-2026-11-27. null for a call tied to no flight, or one since removed.',
  })
  flightId: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Added: the flight it was for: UA 60, or “A removed flight” when its leg is gone. null for a call tied to no flight.',
  })
  flightName: string | null;

  @Field(() => FlightDataProvider, { description: 'Added: the provider the call went to.' })
  flightData: FlightDataProvider;
}

@ObjectType()
export class Usage {
  @Field({ description: 'YYYY-MM' })
  month: string;

  @Field(() => Float)
  spentUsd: number;

  @Field(() => Float)
  capUsd: number;

  @Field(() => Int)
  calls: number;

  @Field({
    description:
      'True when the month’s cap is reached and only stored data is served. Only the month: the hourly and daily caps (hourSpentUsd, daySpentUsd) refuse calls for a while without making this true.',
  })
  exhausted: boolean;

  @Field(() => Float, {
    description: 'Added: where searches stop, so the rest of the cap is kept for tracking.',
  })
  searchCapUsd: number;

  @Field(() => Float, {
    description: 'Added: spent in the last 60 minutes, calls still pending at their estimate.',
  })
  hourSpentUsd: number;

  @Field(() => Float, {
    description: 'Added: the most any 60 minutes may cost, every purpose alike; 0 is no cap.',
  })
  hourCapUsd: number;

  @Field(() => Float, {
    description: 'Added: spent in the last 24 hours, calls still pending at their estimate.',
  })
  daySpentUsd: number;

  @Field(() => Float, {
    description: 'Added: the most any 24 hours may cost, every purpose alike; 0 is no cap.',
  })
  dayCapUsd: number;

  @Field({ description: 'Added: the provider these calls go to: aeroapi, fake.' })
  provider: string;

  @Field(() => FlightDataProvider, {
    description:
      'Added: the provider these calls and this spend are for, with the name to show for it.',
  })
  flightData: FlightDataProvider;

  @Field(() => Float, {
    description:
      'Added: the month’s spend if it goes on as it has: spentUsd over the time the month has run (at least an hour), times the month’s length. Linear, from the month-to-date total only.',
  })
  projectedMonthUsd: number;

  @Field(() => Date, {
    description: 'Added: when the month’s cap starts over: the next month’s start, in UTC.',
  })
  monthResetsAt: Date;

  @Field(() => Date, {
    nullable: true,
    description:
      'Added: when daySpentUsd next goes down: the oldest call in the last 24 hours that cost anything, plus 24 hours. null when none did.',
  })
  dayFreesAt: Date | null;

  @Field(() => Date, {
    nullable: true,
    description:
      'Added: when hourSpentUsd next goes down: the oldest call in the last 60 minutes that cost anything, plus 60 minutes. null when none did.',
  })
  hourFreesAt: Date | null;
}
