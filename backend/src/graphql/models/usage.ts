import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

// Where the provider's spend goes, under Usage (usage.resolver.ts): by
// purpose, endpoint, flight and day, and the calls refused. Every type here
// is added: CONTRACT.md's schema has none of them.

@ObjectType({
  description: 'Added: what calls for one purpose cost, with what the app calls it.',
})
export class UsagePurpose {
  @Field({ description: 'track, conditions, search, position, reference, refresh, …' })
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

  @Field({ description: 'Why: track, conditions, search, …' })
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
    'Added: what one flight’s calls cost, or (legId null) every call tied to no flight: searches, reference lookups.',
})
export class UsageFlight {
  @Field(() => ID, { nullable: true, description: 'null for the calls tied to no flight.' })
  legId: string | null;

  @Field(() => ID, {
    nullable: true,
    description:
      'The flight’s id, as Query.flight takes it: DAL939-KLAX-2026-11-28. null for no flight, or one since removed.',
  })
  flightId: string | null;

  @Field({
    description: 'DL 939; “Not tied to a flight”, or “A removed flight” when its leg is gone.',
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

@ObjectType({ description: 'Added: calls the budget or rate limit refused before they went out.' })
export class UsageRefusal {
  @Field({
    description:
      'Why: RATE_LIMITED (the provider’s result sets a minute), HOUR_CAP, DAY_CAP, MONTH_CAP, SEARCH_SHARE (searches stopped, tracking goes on), or an error code.',
  })
  reason: string;

  @Field(() => Int)
  count: number;

  @Field(() => Date, { description: 'The latest.' })
  lastAt: Date;
}
