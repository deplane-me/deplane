import { Field, Float, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// Where the provider's spend goes, under Usage (usage.resolver.ts): by
// purpose, endpoint, flight and day, and the calls refused. Every type here
// is added: CONTRACT.md's schema has none of them.

@ObjectType({
  description: 'Added: what calls for one purpose cost, with what the app calls it.',
})
export class UsagePurpose {
  @Field({ description: 'track, search, position, reference, refresh, …' })
  purpose: string;

  @Field({
    description: 'What the app calls it: Tracking saved flights, Airport delays, Searches.',
  })
  label: string;

  @Field({ description: 'A sentence on what these calls pay for.' })
  description: string;

  @Field(() => Int)
  calls: number;

  @Field(() => Float, { description: 'Calls still pending at their estimate.' })
  spentUsd: number;
}

@ObjectType({ description: 'Added: what calls to one endpoint, for one purpose, cost.' })
export class UsageEndpoint {
  @Field({ description: 'The endpoint, as its price list names it: /flights/{ident}.' })
  endpoint: string;

  @Field({ description: 'Why: track, search, refresh, …' })
  purpose: string;

  @Field(() => Int)
  calls: number;

  @Field(() => Int, { description: 'Result sets billed (pages of up to 15 records).' })
  pages: number;

  @Field(() => Float, { description: 'Calls still pending at their estimate.' })
  spentUsd: number;

  @Field(() => Float, {
    nullable: true,
    description: 'Its price per result set today; null for one the price list no longer has.',
  })
  unitPriceUsd: number | null;
}

@ObjectType({
  description:
    'Added: what one flight’s calls cost; or every call tied to no flight (searches, reference lookups: noFlight); or every flight’s since removed. A row is told by flightId, else by noFlight: at most one row each has flightId null with noFlight true, and with noFlight false.',
})
export class UsageFlight {
  @Field(() => ID, {
    nullable: true,
    description:
      'The flight’s id, as Query.flight takes it: DAL939-KLAX-2026-11-28. null for the calls tied to no flight (noFlight), and for the flights since removed.',
  })
  flightId: string | null;

  @Field(() => ID, {
    nullable: true,
    description:
      'Tells a row from the others, no longer a leg’s id; null for the calls tied to no flight.',
    deprecationReason: 'Use flightId, else noFlight. Kept for iOS 1.0.',
  })
  legId: string | null;

  @Field({
    description:
      'The row of the calls tied to no flight: searches, reference lookups. False for a flight’s, and for the removed flights’.',
  })
  noFlight: boolean;

  @Field({
    description:
      'DL 939; “Not tied to a flight” (noFlight), or “Removed flights” for the flights since removed.',
  })
  name: string;

  @Field(() => String, { nullable: true, description: 'Where it leaves: IATA, else ICAO.' })
  origin: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Where it’s scheduled to land: IATA, else ICAO.',
  })
  destination: string | null;

  @Field(() => Int)
  calls: number;

  @Field(() => Float)
  spentUsd: number;

  @Field(() => [UsagePurpose], { description: 'Its calls by purpose, most spent first.' })
  purposes: UsagePurpose[];
}

@ObjectType({ description: 'Added: one local day’s calls and spend.' })
export class UsageDay {
  @Field({ description: 'YYYY-MM-DD, in the zone asked for.' })
  date: string;

  @Field(() => Int)
  calls: number;

  @Field(() => Float)
  spentUsd: number;

  @Field(() => [UsagePurpose], {
    description: 'The day’s spend by purpose, most spent first (for a stacked chart).',
  })
  purposes: UsagePurpose[];
}

export enum RefusalReason {
  RATE_LIMITED = 'RATE_LIMITED',
  HOUR_CAP = 'HOUR_CAP',
  DAY_CAP = 'DAY_CAP',
  MONTH_CAP = 'MONTH_CAP',
  SEARCH_SHARE = 'SEARCH_SHARE',
  MEMBER_CAP = 'MEMBER_CAP',
  ERROR = 'ERROR',
}
registerEnumType(RefusalReason, {
  name: 'RefusalReason',
  description:
    'Why calls were refused before they went out: RATE_LIMITED (the provider’s result sets a minute), HOUR_CAP, DAY_CAP, MONTH_CAP, SEARCH_SHARE (searches stopped, tracking goes on), MEMBER_CAP (a member’s own monthly share spent), or ERROR (anything else: errorCode says what, when it can).',
});

@ObjectType({ description: 'Added: calls the budget or rate limit refused before they went out.' })
export class UsageRefusal {
  @Field(() => RefusalReason)
  reason: RefusalReason;

  @Field(() => String, {
    nullable: true,
    description:
      'For ERROR: the error’s code (CONTRACT.md’s codes), when it had one; null for every other reason.',
  })
  errorCode: string | null;

  @Field(() => Int)
  count: number;

  @Field(() => Date, { description: 'The latest.' })
  lastAt: Date;
}
