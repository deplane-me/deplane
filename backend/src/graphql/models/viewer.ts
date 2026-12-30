import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// Who's asking (added), so a client knows what to offer before it's refused
// (docs/api.md, "Who's asking"). Answered by pairing.resolver.ts.

export enum UserRole {
  OWNER = 'owner',
  MEMBER = 'member',
}

registerEnumType(UserRole, {
  name: 'UserRole',
  description:
    'Added: OWNER set the server up and manages it; a MEMBER was invited by the owner, and has flights of their own but manages nothing.',
});

@ObjectType({ description: 'Added: a trial’s real flights: how many it may add, and has.' })
export class ViewerTrial {
  @Field(() => Int, {
    description: 'Added: how many different real flights a trial may ever add on this server.',
  })
  flightsAllowed: number;

  @Field(() => Int, {
    description:
      'Added: how many it has added. Taking one off doesn’t give it back; adding the same one again is free. At flightsAllowed, adding another is refused with FLIGHT_LIMIT.',
  })
  flightsUsed: number;
}

@ObjectType({
  description:
    'Added: who’s asking, and what they may do on this server. Hide or disable what they can’t.',
})
export class Viewer {
  @Field(() => ID, {
    nullable: true,
    description:
      'Added: the id of the API key the request came with (pairedDevices’ keyId); null for a request with no key (OPEN_ACCESS). The user is `userId`.',
  })
  keyId: string | null;

  @Field(() => ID, {
    nullable: true,
    deprecationReason: 'Use keyId (the key) or userId (the user). Kept for iOS 1.0.',
  })
  id: string | null;

  @Field(() => ID, {
    description:
      'Added: the user asking: the key’s user, or the owner for a request with no key. Stable for the user’s life on this server, whichever of their devices asks.',
  })
  userId: string;

  @Field({ description: 'Added: the user’s name, as the owner gave it (“Owner” for the owner).' })
  name: string;

  @Field(() => UserRole, { description: 'Added: OWNER or MEMBER.' })
  role: UserRole;

  @Field({
    description:
      'Added: whether they may manage the server: its settings, spend caps, keys, people and pairing others. True for the owner only, and false for everyone on a Preview Server (serverInfo.previewOnly). When false, hide or disable those, and expect FORBIDDEN.',
  })
  canManageServer: boolean;

  @Field({
    description:
      'Added: whether they may share a flight (shareFlight): the owner always, a member while the owner lets friends share; never on a Preview Server.',
  })
  canShareFlights: boolean;

  @Field(() => ViewerTrial, {
    nullable: true,
    description:
      'Added: how much of a trial (POST /api/trial) is left; null for everyone else. A trial is a MEMBER who may only look up, add and follow their own flights: expect FORBIDDEN for the rest.',
  })
  trial: ViewerTrial | null;
}
