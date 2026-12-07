import { Field, Float, ObjectType } from '@nestjs/graphql';

// The flight data provider as a client names it (providers/about.ts), and
// the spend caps every provider call is held to: both generic, so a client
// says "flight data" and "spend" and takes the provider's name from here.

@ObjectType({
  description:
    'Added: a flight data provider: where a data source’s flights, polls and spend come from. Show `name` where the provider has to be named, rather than writing one in.',
})
export class FlightDataProvider {
  @Field({ description: 'aeroapi, fake: as Usage.provider and Flight.source give it.' })
  id: string;

  @Field({ description: 'The name to show: “FlightAware”, “Made-up flights”.' })
  name: string;

  @Field({
    description:
      'Whether its flights are made up (and free): the fake. False for real flight data.',
  })
  madeUp: boolean;
}

@ObjectType({
  description: 'Added: the caps every flight data provider call is held to, in dollars.',
})
export class SpendCaps {
  @Field(() => Float, { description: 'The most a (UTC) month may cost.' })
  monthlyCapUsd: number;

  @Field(() => Float, { description: 'The most any 24 hours may cost; 0 is no cap.' })
  dailyCapUsd: number;

  @Field(() => Float, { description: 'The most any 60 minutes may cost; 0 is no cap.' })
  hourlyCapUsd: number;
}
