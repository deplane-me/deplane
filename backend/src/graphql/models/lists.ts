import { Field, Float, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

import { Flight } from './flight.js';
import { FlightDataProvider, SpendCaps } from './provider.js';
import { Airport } from './reference.js';

// The schema's other types: my flights, the provider's usage (code first:
// CONTRACT.md's schema; fields marked "Added" go beyond it).

// Never answered any more: Notice, Operations and AirportConditions are here
// so iOS 1.0's queries, which name them, still run (docs/api-versioning.md).

@ObjectType({
  description: 'Deprecated: an airport-wide notice. None is ever answered.',
})
export class Notice {
  @Field()
  text: string;

  @Field(() => Airport)
  airport: Airport;
}

export enum Operations {
  NORMAL = 'NORMAL',
  MINOR = 'MINOR',
  MAJOR = 'MAJOR',
}
registerEnumType(Operations, {
  name: 'Operations',
  description: 'Deprecated: how an airport was running (AirportConditions).',
});

@ObjectType({
  description: 'Deprecated: an airport’s delays. None is ever answered.',
})
export class AirportConditions {
  @Field(() => Airport)
  airport: Airport;

  @Field(() => Operations, { nullable: true })
  operations: Operations | null;
}

@ObjectType()
export class MyFlights {
  @Field(() => [Flight], {
    description: 'Not finished yet (or finished within the last 24 hours), by scheduled departure.',
  })
  flights: unknown[];

  @Field(() => [Flight], { description: 'Finished flights, newest first.' })
  past: unknown[];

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

  @Field(() => [Notice], {
    description: 'Always empty: airport notices were never known.',
    deprecationReason: 'Always empty. Kept for iOS 1.0.',
  })
  notices: Notice[];
}

export enum CallStatus {
  PENDING = 'PENDING',
  OK = 'OK',
  ERROR = 'ERROR',
}
registerEnumType(CallStatus, {
  name: 'CallStatus',
  description:
    'How a provider call went: PENDING (sent, not answered yet: counted at its estimate), OK, or ERROR (failed, not billed).',
});

@ObjectType({ description: 'One call to the flight data provider (added: the status page’s).' })
export class ProviderCall {
  @Field(() => Date)
  at: Date;

  @Field({ description: 'The endpoint, as its price list names it: /flights/{ident}.' })
  endpoint: string;

  @Field({ description: 'Why: track (the saved flights’ share), search, refresh, …' })
  purpose: string;

  @Field(() => CallStatus)
  status: CallStatus;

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
}

@ObjectType()
export class Usage {
  @Field({ description: 'YYYY-MM' })
  month: string;

  @Field(() => Float)
  spentUsd: number;

  @Field(() => Int)
  calls: number;

  @Field({
    description:
      'True when the month’s cap is reached and only stored data is served. Only the month: the hourly and daily caps (hourSpentUsd, daySpentUsd) refuse calls for a while without making this true.',
  })
  exhausted: boolean;

  @Field(() => SpendCaps, {
    description:
      'The month’s, the day’s and the hour’s caps every call is held to, as spendCaps answers them.',
  })
  caps: SpendCaps;

  @Field(() => Float, {
    deprecationReason: 'Use caps.monthlyCapUsd. Kept for iOS 1.0.',
  })
  capUsd: number;

  @Field(() => Float, {
    deprecationReason: 'Use caps.dailyCapUsd. Kept for iOS 1.0.',
  })
  dayCapUsd: number;

  @Field(() => Float, {
    deprecationReason: 'Use caps.hourlyCapUsd. Kept for iOS 1.0.',
  })
  hourCapUsd: number;

  @Field({ deprecationReason: 'Use flightData.provider. Kept for iOS 1.0.' })
  provider: string;

  @Field(() => Float, {
    description: 'Added: where searches stop, so the rest of the month’s cap is kept for tracking.',
  })
  searchCapUsd: number;

  @Field(() => Float, {
    description: 'Added: spent in the last 60 minutes, calls still pending at their estimate.',
  })
  hourSpentUsd: number;

  @Field(() => Float, {
    description: 'Added: spent in the last 24 hours, calls still pending at their estimate.',
  })
  daySpentUsd: number;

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
