import { Field, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// The push types (code first: PUSH-CONTRACT.md's schema, field for field).

export enum ApnsEnvironment {
  DEVELOPMENT = 'DEVELOPMENT',
  PRODUCTION = 'PRODUCTION',
}
registerEnumType(ApnsEnvironment, {
  name: 'ApnsEnvironment',
  description:
    'Which APNs a device’s tokens are for: the sandbox (a development build) or production.',
});

@InputType()
export class RegisterDeviceInput {
  @Field(() => ID, { description: 'A UUID the app makes once and keeps.' })
  deviceId: string;

  @Field(() => String, { nullable: true, description: 'Dale’s iPhone.' })
  name: string | null;

  @Field(() => ApnsEnvironment)
  environment: ApnsEnvironment;

  @Field(() => String, {
    nullable: true,
    description: 'Hex; null until notifications are allowed.',
  })
  apnsToken: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Hex; the push-to-start token for FlightAttributes.',
  })
  startToken: string | null;

  @Field({ description: 'The Settings switch.' })
  notifications: boolean;

  @Field({ description: 'The Settings switch.' })
  liveActivities: boolean;

  @Field(() => Boolean, {
    nullable: true,
    description:
      'Added: false and this server sends the device nothing (no alerts, no push-to-start, no Live Activity updates): the app notifies from one server at a time. Null or left out keeps what it was (true for a new device).',
  })
  notify?: boolean | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Added: the bundle id of the app these tokens are for, one of PushRegistration.topics; anything else is BAD_INPUT. Null or left out keeps what it was (PushRegistration.topic for a new device).',
  })
  topic?: string | null;
}

@ObjectType()
export class Device {
  @Field(() => ID)
  id: string;

  @Field(() => String, { nullable: true })
  name: string | null;

  @Field(() => ApnsEnvironment)
  environment: ApnsEnvironment;

  @Field()
  notifications: boolean;

  @Field()
  liveActivities: boolean;

  @Field({
    description: 'Added: false when this server is silenced on the device (setDeviceNotify).',
  })
  notify: boolean;

  @Field()
  hasApnsToken: boolean;

  @Field()
  hasStartToken: boolean;

  @Field(() => Date)
  updatedAt: Date;
}

export enum PushMode {
  OFF = 'OFF',
  APNS = 'APNS',
  RELAY = 'RELAY',
}
registerEnumType(PushMode, {
  name: 'PushMode',
  description:
    'Added: where this server’s pushes go (PUSH): nowhere, straight to Apple with its own APNs key, or through a push relay that holds the key.',
});

@ObjectType({
  description: 'Added: a push relay’s /health, as this server just read it.',
})
export class PushRelayHealth {
  @Field({ description: 'It answered as a push relay does.' })
  reachable: boolean;

  @Field({ description: 'It serves PushSettings.topic (the app this server pushes to).' })
  servesTopic: boolean;

  @Field(() => [String], { description: 'The bundle ids it serves.' })
  topics: string[];

  @Field(() => String, { nullable: true, description: 'Its build.' })
  version: string | null;

  @Field(() => Boolean, {
    nullable: true,
    description:
      'Added: it takes raw device tokens as well as handles (its ALLOW_RAW_TOKENS, for apps from before handles); null from a relay before handles, which takes only raw tokens.',
  })
  rawTokens: boolean | null;

  @Field(() => String, { nullable: true, description: 'Why it isn’t reachable.' })
  error: string | null;
}

@ObjectType({
  description:
    'Added: how this server sends pushes, set by its environment (PUSH, PUSH_RELAY_URL, the APNS_ settings).',
})
export class PushSettings {
  @Field(() => PushMode)
  mode: PushMode;

  @Field({ description: 'The bundle id pushes go to (APNS_TOPIC).' })
  topic: string;

  @Field(() => [String], {
    description: 'Added: every bundle id this server pushes to: `topic` first, then APNS_TOPICS.',
  })
  topics: string[];

  @Field(() => String, { nullable: true, description: 'PUSH_RELAY_URL in RELAY mode, else null.' })
  relayUrl: string | null;

  @Field({
    description: 'True when relayUrl is Deplane’s own relay (the one the App Store app needs).',
  })
  ours: boolean;

  @Field(() => PushRelayHealth, {
    nullable: true,
    description:
      'RELAY: the relay’s /health just now (ok, the topics it serves, whether it serves `topic`); null otherwise.',
  })
  relay: PushRelayHealth | null;

  @Field(() => Int, {
    description:
      'Added: the phones a test would go to now (sendTestNotifications): registered in any data source, with notifications on, a notification token, and this server not silenced.',
  })
  notifiableDevices: number;
}

export enum PushTokenFormat {
  HANDLE = 'HANDLE',
  RAW = 'RAW',
  NONE = 'NONE',
}
registerEnumType(PushTokenFormat, {
  name: 'PushTokenFormat',
  description:
    'Added: what the app registers with this server (docs/PUSH-CONTRACT.md): HANDLE, a handle from the push relay at relayUrl for each token, bound to serverKey; RAW, the hex tokens themselves (the server sends with the app’s own APNs key); NONE, no tokens (pushes are off).',
});

@ObjectType({
  description:
    'Added: what the app needs to register its tokens with this server (docs/PUSH-CONTRACT.md). Cheap: it asks nothing of the relay.',
})
export class PushRegistration {
  @Field(() => PushTokenFormat)
  tokens: PushTokenFormat;

  @Field({ description: 'The bundle id pushes go to (APNS_TOPIC): the app checks it’s its own.' })
  topic: string;

  @Field(() => [String], {
    description:
      'Added: every bundle id this server pushes to, `topic` first (APNS_TOPIC, then APNS_TOPICS). An app whose bundle id is here but isn’t `topic` registers it as RegisterDeviceInput.topic.',
  })
  topics: string[];

  @Field(() => String, {
    nullable: true,
    description:
      'HANDLE: the push relay to ask for handles (POST <relayUrl>/v1/handles), without a trailing slash; else null.',
  })
  relayUrl: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'HANDLE: this server’s key at the relay (Ed25519, base64url, 43 characters), the `server` of each handle asked for; else null.',
  })
  serverKey: string | null;
}

@ObjectType({
  description: 'Added: how one phone’s test notification went (sendTestNotifications).',
})
export class TestNotificationResult {
  @Field(() => ID)
  deviceId: string;

  @Field(() => String, {
    nullable: true,
    description: 'As the phone registered it: Dale’s iPhone.',
  })
  name: string | null;

  @Field({ description: 'APNs (directly or through the relay) took it.' })
  sent: boolean;

  @Field(() => String, {
    nullable: true,
    description:
      'Why it wasn’t sent, as APNs or the relay said (BadDeviceToken, …); null when sent.',
  })
  reason: string | null;
}

@ObjectType()
export class PushStatus {
  @Field({
    description: 'The backend can push: an APNs key or a push relay (pushSettings says which).',
  })
  configured: boolean;

  @Field(() => Device, {
    nullable: true,
    description: 'Null if this deviceId isn’t registered in this data source.',
  })
  device: Device | null;
}
