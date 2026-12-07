import { Field, ID, ObjectType } from '@nestjs/graphql';

// Pairing (added; PAIRING-CONTRACT.md, not the app's CONTRACT.md): a
// one-time code a phone trades for its own key (POST /api/pair), and the
// keys that work for the API now, so one can be revoked.

@ObjectType({ description: 'A pairing code just made. The code is shown only here, once.' })
export class Pairing {
  @Field(() => ID)
  id: string;

  @Field({ description: 'Grouped: K7QM-3XPD-9T4B. Works once, for 10 minutes.' })
  code: string;

  @Field({
    description: 'deplane://pair?code=…&ticket=…&url=…, for a QR code or a tap. Holds no key.',
  })
  link: string;

  @Field(() => String, { nullable: true, description: 'The Iroh ticket; null with IROH=off.' })
  ticket: string | null;

  @Field(() => String, { nullable: true, description: 'PUBLIC_URL; null when unset.' })
  url: string | null;

  @Field(() => Date)
  expiresAt: Date;
}

@ObjectType({ description: 'Whether a pairing code has been redeemed, and by what.' })
export class PairingStatus {
  @Field(() => ID)
  id: string;

  @Field(() => Date)
  expiresAt: Date;

  @Field(() => Date, { nullable: true })
  redeemedAt: Date | null;

  @Field(() => String, { nullable: true, description: 'What the phone said it is.' })
  deviceName: string | null;
}

@ObjectType({ description: 'A key that works for the API: a paired phone’s, or one made by hand.' })
export class PairedDevice {
  @Field(() => ID)
  keyId: string;

  @Field({ description: '`phone: Dale’s iPhone` for a paired phone.' })
  name: string;

  @Field(() => Date)
  createdAt: Date;

  @Field(() => Date, { nullable: true, description: 'To the minute.' })
  lastUsedAt: Date | null;

  @Field({ description: 'The key making this request.' })
  current: boolean;

  @Field({
    description:
      'Added: the key was made by redeeming a pairing code (a phone’s), not by hand (the CLI, a script).',
  })
  paired: boolean;
}
