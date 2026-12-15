import { Field, ObjectType, registerEnumType } from '@nestjs/graphql';

// Settings' FlightAware section (added, for the web UI's Settings page): the
// key as far as it's shown (set or not, its last 4, where it's from). The
// caps are spendCaps, and the provider serverInfo.flightData.

export enum KeySource {
  SAVED = 'SAVED',
  ENVIRONMENT = 'ENVIRONMENT',
}
registerEnumType(KeySource, {
  name: 'KeySource',
  description:
    'Where the FlightAware key is from: SAVED in Settings (setFlightAwareKey), or the ENVIRONMENT’s AEROAPI_KEY.',
});

@ObjectType({ description: 'Settings’ FlightAware key (never whole).' })
export class FlightAwareSettings {
  @Field({ description: 'Whether there’s a key to call FlightAware with.' })
  keySet: boolean;

  @Field(() => String, {
    nullable: true,
    description: 'The key’s last 4 characters, “…8Q2c”; null with no key. Never more of it.',
  })
  keyHint: string | null;

  @Field(() => KeySource, {
    nullable: true,
    description: 'Where the key is from; null with none.',
  })
  keySource: KeySource | null;

  @Field({
    description:
      'Added: whether the server has AEROAPI_KEY in its environment, which forgetting a saved key (setFlightAwareKey(null)) falls back to. Always false on a Preview Server.',
  })
  environmentKeySet: boolean;
}
