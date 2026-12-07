import { Field, Float, ObjectType } from '@nestjs/graphql';

// Settings' FlightAware section (added, for the web UI's Settings page): the
// key as far as it's shown (set or not, its last 4, where it's from). The
// caps and the provider are generic, and were here first: they're served
// still, deprecated for spendCaps and serverInfo.flightData (provider.ts).

const USE_SPEND_CAPS = 'Not FlightAware’s: use the spendCaps query (setSpendCaps answers it too).';

@ObjectType({
  description:
    'Settings’ FlightAware key (never whole). Its caps and provider were here first: they’re spendCaps and serverInfo.flightData now.',
})
export class FlightAwareSettings {
  @Field({
    description:
      'Where live flight data comes from now: aeroapi, fake (FLIGHT_PROVIDER; with auto, aeroapi while there is a key).',
    deprecationReason: 'Not FlightAware’s: use serverInfo { flightData { id name madeUp } }.',
  })
  provider: string;

  @Field({ description: 'Whether there’s a key to call FlightAware with.' })
  keySet: boolean;

  @Field(() => String, {
    nullable: true,
    description: 'The key’s last 4 characters, “…8Q2c”; null with no key. Never more of it.',
  })
  keyHint: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Where the key is from: saved (Settings, setFlightAwareKey) or environment (AEROAPI_KEY); null with none.',
  })
  keySource: string | null;

  @Field({
    description:
      'Added: whether the server has AEROAPI_KEY in its environment, which forgetting a saved key (setFlightAwareKey(null)) falls back to. Always false on a Preview Server.',
  })
  environmentKeySet: boolean;

  @Field(() => Float, {
    description: 'The most a (UTC) month may cost.',
    deprecationReason: USE_SPEND_CAPS,
  })
  monthlyCapUsd: number;

  @Field(() => Float, {
    description: 'The most any 24 hours may cost; 0 is no cap.',
    deprecationReason: USE_SPEND_CAPS,
  })
  dailyCapUsd: number;

  @Field(() => Float, {
    description: 'The most any 60 minutes may cost; 0 is no cap.',
    deprecationReason: USE_SPEND_CAPS,
  })
  hourlyCapUsd: number;
}
