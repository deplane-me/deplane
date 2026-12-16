import { Field, Float, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

import { Flight } from './flight.js';
import { UserRole } from './viewer.js';

// The people on a server and friends' flights (added; docs/api.md, "Users",
// "Invites", "Sharing a flight"): invites and shares, the members, and the
// flights friends shared with the caller, kept apart from their own.

export enum InviteKind {
  INVITE = 'invite',
  SHARE = 'share',
}

registerEnumType(InviteKind, {
  name: 'InviteKind',
  description: 'Added: INVITE, the owner’s for one friend; SHARE, a flight shared with friends.',
});

@ObjectType({
  description:
    'Added: an invite or flight share just made. The code is shown only here, once: send `shareUrl` (or show `link` as a QR code).',
})
export class CreatedInvite {
  @Field(() => ID)
  id: string;

  @Field({ description: 'Grouped: K7QM-3XPD-9T4B.' })
  code: string;

  @Field({
    description:
      'deplane://pair?code=…&invite=1&ticket=…&url=… (a share adds &flight=<flight id>): the app’s link, for a QR code or a tap on the phone. Holds no key.',
  })
  link: string;

  @Field({
    description:
      'https://deplane.me/join#…: the link’s query (and, for a share, the flight’s number, route, date and sharer) after the #, which no server ever sees. The page opens the app with `link`.',
  })
  shareUrl: string;

  @Field(() => Date)
  expiresAt: Date;
}

@ObjectType({ description: 'Added: a user, as a list of people shows them.' })
export class PersonRef {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;
}

@ObjectType({ description: 'Added: someone who redeemed an invite or followed a share.' })
export class Redemption {
  @Field(() => PersonRef)
  user: PersonRef;

  @Field(() => Date)
  redeemedAt: Date;

  @Field({ description: 'True when the redeem made the account (a new phone).' })
  newUser: boolean;
}

@ObjectType({ description: 'Added: an invite or a flight share, for the owner’s People page.' })
export class InviteInfo {
  @Field(() => ID)
  id: string;

  @Field(() => InviteKind)
  kind: InviteKind;

  @Field(() => String, {
    nullable: true,
    description: 'Who an invite is for, as the owner called them.',
  })
  name: string | null;

  @Field(() => ID, { nullable: true, description: 'A share’s flight id.' })
  flightId: string | null;

  @Field(() => PersonRef)
  createdBy: PersonRef;

  @Field(() => Date)
  createdAt: Date;

  @Field(() => Date)
  expiresAt: Date;

  @Field(() => Date, { nullable: true })
  revokedAt: Date | null;

  @Field(() => Int, { description: 'How many new accounts it may make.' })
  maxUses: number;

  @Field(() => Int)
  uses: number;

  @Field({ description: 'Not revoked, not expired, not used up.' })
  open: boolean;

  @Field(() => [Redemption])
  redemptions: Redemption[];
}

@ObjectType({ description: 'Added: a user of this server, for the owner.' })
export class Person {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;

  @Field(() => UserRole)
  role: UserRole;

  @Field(() => Date)
  createdAt: Date;

  @Field(() => Date, { nullable: true, description: 'When the owner removed them.' })
  removedAt: Date | null;

  @Field(() => Int, { description: 'How many devices their keys registered.' })
  deviceCount: number;

  @Field(() => Int, {
    description: 'Added: how many Live flights they have saved: a count, never which.',
  })
  flightCount: number;
}

@ObjectType({ description: 'Added: a friend’s flight the caller follows (friendsFlights).' })
export class FriendFlight {
  @Field(() => Flight)
  flight: unknown;

  @Field(() => PersonRef, {
    description: 'Who shared it: a stable id on this server, and their name.',
  })
  sharedBy: PersonRef;

  @Field(() => Date)
  followedAt: Date;
}

@ObjectType({ description: 'Added: the owner’s settings for friends.' })
export class FriendSettings {
  @Field({
    description:
      'Whether members may share their flights too (each new account a share makes is a member of this server). On by default.',
  })
  friendsCanShare: boolean;

  @Field(() => Int, {
    description:
      'How many new phones one flight share may make accounts for (1 to 100; 10 by default).',
  })
  shareMaxUses: number;

  @Field(() => Float, {
    nullable: true,
    description:
      'What each member’s own searches and saves may cost a month, in USD; null: an equal share of the search share among the server’s users. Polls aren’t anyone’s.',
  })
  memberMonthlyCapUsd: number | null;
}

@ObjectType({ description: 'Added: what the caller’s own calls cost this month, and their cap.' })
export class MyUsage {
  @Field(() => Float, {
    description: 'Their searches and saves this month, in USD (polls aren’t anyone’s).',
  })
  spentUsd: number;

  @Field(() => Float, {
    nullable: true,
    description:
      'A member’s monthly cap (BUDGET_EXHAUSTED past it); null for the owner, who has the server’s caps.',
  })
  capUsd: number | null;
}

@InputType({
  description: 'Added: what to change of the friends’ settings; what’s left out stays.',
})
export class FriendSettingsInput {
  @Field({ nullable: true })
  friendsCanShare?: boolean;

  @Field(() => Int, { nullable: true })
  shareMaxUses?: number;

  @Field(() => Float, {
    nullable: true,
    description: 'Dollars a month; null for an equal share; left out, unchanged.',
  })
  memberMonthlyCapUsd?: number | null;
}
