import { Args, Context, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';

import { FriendSettingsService } from '../invites/friend-settings.js';
import { Friends } from '../invites/friends.service.js';
import { Invites } from '../invites/invites.service.js';
import { People, type Person as PersonRow } from '../invites/people.service.js';
import { InviteRedeemer } from '../invites/redeem.service.js';
import { Sharing } from '../invites/sharing.service.js';
import type { GraphqlContext } from './loaders.js';
import {
  CreatedInvite,
  FriendFlight,
  FriendSettings,
  FriendSettingsInput,
  InviteInfo,
  InviteKind,
  MyUsage,
  Person,
  PersonRef,
} from './models/people.js';
import { UserRole } from './models/viewer.js';

/** Who's asking, for sharing and revoking. */
export const askerOf = (context: GraphqlContext) => ({
  userId: context.userId,
  owner: context.role === 'owner',
});

/** A user as the API answers them. */
const personOf = (person: PersonRow): Person => ({
  id: person.id,
  name: person.name,
  role: person.role === 'owner' ? UserRole.OWNER : UserRole.MEMBER,
  createdAt: person.createdAt,
  removedAt: person.disabledAt,
  deviceCount: person.devices,
  flightCount: person.flights,
});

/**
 * The people on a server and friends' flights (added; docs/api.md, "Users",
 * "Invites", "Sharing a flight"). The owner's alone (a member gets FORBIDDEN:
 * users/member-guard.ts): users, invites, createInvite, removeUser and the
 * friends' settings. Anyone's: friendsFlights, shareFlight (a member's while
 * the owner lets friends share), followSharedFlight, unfollowFlight,
 * revokeInvite (their own shares; the owner's, any) and Flight.followers
 * (for the flight's sharer, and the owner).
 */
@Resolver()
export class PeopleResolver {
  constructor(
    private readonly people: People,
    private readonly invited: Invites,
    private readonly friends: Friends,
    private readonly settings: FriendSettingsService,
    private readonly redeemer: InviteRedeemer,
    private readonly sharing: Sharing,
  ) {}

  @Query(() => [Person], {
    description:
      'Added: the server’s users, the owner first, then members as they joined; removed ones too.',
  })
  async users(): Promise<Person[]> {
    return (await this.people.list()).map((person) => personOf(person));
  }

  @Query(() => [InviteInfo], {
    description: 'Added: every invite and flight share, newest first, with who redeemed each.',
  })
  async invites(): Promise<InviteInfo[]> {
    const now = Date.now();
    return (await this.invited.list()).map((invite) => ({
      id: invite.id,
      kind: invite.kind === 'share' ? InviteKind.SHARE : InviteKind.INVITE,
      name: invite.name,
      flightId: invite.shareFlightId,
      createdBy: { id: invite.createdBy, name: invite.createdByName },
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      revokedAt: invite.revokedAt,
      maxUses: invite.maxUses,
      uses: invite.uses,
      open:
        invite.revokedAt === null &&
        invite.expiresAt.getTime() > now &&
        invite.uses < invite.maxUses,
      redemptions: invite.redemptions.map((each) => ({
        user: { id: each.userId, name: each.name },
        redeemedAt: each.redeemedAt,
        newUser: each.newUser,
      })),
    }));
  }

  @Mutation(() => CreatedInvite, {
    description:
      'Added: an invite for a friend: a one-time code (7 days by default, 1 to 30) whose redeem makes them a member with a phone of their own. Send `shareUrl`. `flightIds` (added): flights of the owner’s, saved and not done, that the friend follows too once they join (at most 10); BAD_INPUT naming one that isn’t.',
  })
  createInvite(
    @Context() context: GraphqlContext,
    @Args('name', { type: () => String, nullable: true }) name: string | null | undefined,
    @Args('expiresInDays', { type: () => Int, nullable: true }) days: number | null | undefined,
    @Args('flightIds', { type: () => [ID], nullable: true }) flightIds: string[] | null | undefined,
  ): Promise<CreatedInvite> {
    const trimmed = name?.trim().slice(0, 60) ?? '';
    return this.sharing.invite(context.dataSource, askerOf(context), {
      name: trimmed === '' ? null : trimmed,
      expiresInDays: days ?? null,
      flightIds: flightIds ?? [],
    });
  }

  @Mutation(() => Person, {
    nullable: true,
    description:
      'Added: renames a user, the owner too: what People, a friend’s flight and an invite’s link call them (trimmed, at most 60 characters). Null for no such user; BAD_INPUT for an empty name.',
  })
  async renameUser(
    @Args('id', { type: () => ID }) id: string,
    @Args('name') name: string,
    @Context() context: GraphqlContext,
  ): Promise<Person | null> {
    const person = await this.people.rename(id, name, context.userId);
    return person === null ? null : personOf(person);
  }

  @Mutation(() => Boolean, {
    description:
      'Added: ends an invite or flight share now; a share’s followers stop following. The owner may revoke any; a user, their own shares (else FORBIDDEN). False for no such invite.',
  })
  revokeInvite(
    @Args('id', { type: () => ID }) id: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.friends.revoke(id, askerOf(context));
  }

  @Mutation(() => Boolean, {
    description:
      'Added: removes a member for good: their keys revoked, their devices taken off, their saved and followed flights deleted, their shares revoked. False for no such member; BAD_INPUT for the owner.',
  })
  removeUser(
    @Args('id', { type: () => ID }) id: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.people.remove(id, context.userId);
  }

  @Query(() => FriendSettings, { description: 'Added: the owner’s settings for friends.' })
  friendSettings(): Promise<FriendSettings> {
    return this.settings.get();
  }

  @Mutation(() => FriendSettings, { description: 'Added: changes the friends’ settings.' })
  setFriendSettings(@Args('input') input: FriendSettingsInput): Promise<FriendSettings> {
    return this.settings.set({
      ...(input.friendsCanShare === undefined ? {} : { friendsCanShare: input.friendsCanShare }),
      ...(input.shareMaxUses === undefined ? {} : { shareMaxUses: input.shareMaxUses }),
      ...(input.memberMonthlyCapUsd === undefined
        ? {}
        : { memberMonthlyCapUsd: input.memberMonthlyCapUsd }),
    });
  }

  @Query(() => MyUsage, {
    description:
      'Added: what the caller’s own searches and saves cost this month, and, for a member, their cap (docs/api.md, “A member’s budget”).',
  })
  myUsage(@Context() context: GraphqlContext): Promise<MyUsage> {
    return this.settings.usageOf(context.dataSource, context.userId, context.role === 'owner');
  }

  @Mutation(() => CreatedInvite, {
    description:
      'Added: shares a flight the caller has saved: a code several phones may use (the owner’s limit, 10 by default), until a day after the flight or 7 days. A new phone that redeems it gets an account here and follows the flight; a user with a key here follows it with followSharedFlight. BAD_INPUT for a flight the caller hasn’t saved; FORBIDDEN for a member while the owner doesn’t let friends share.',
  })
  shareFlight(
    @Args('flightId', { type: () => ID }) flightId: string,
    @Context() context: GraphqlContext,
  ): Promise<CreatedInvite> {
    return this.friends.share(context.dataSource, askerOf(context), flightId);
  }

  @Query(() => [PersonRef], {
    name: 'people',
    description:
      'Added: the others on this server, to share a flight with straight (shareFlightWith): names only, the owner first, the caller and removed people left out. A member may ask too.',
  })
  othersHere(@Context() context: GraphqlContext): Promise<PersonRef[]> {
    return this.people.others(context.userId);
  }

  @Mutation(() => [PersonRef], {
    description:
      'Added: shares a flight the caller has saved straight with people on this server (`people`): each follows it at once, in their friendsFlights, with nothing to accept, and gets an alert saying so (as their notification settings allow). As shareFlight: BAD_INPUT for a flight the caller hasn’t saved, FORBIDDEN for a member while the owner doesn’t let friends share; BAD_INPUT for someone not on the server, or the caller. Answers who follows it from the caller now (as Flight.followers).',
  })
  shareFlightWith(
    @Args('flightId', { type: () => ID }) flightId: string,
    @Args('userIds', { type: () => [ID] }) userIds: string[],
    @Context() context: GraphqlContext,
  ): Promise<PersonRef[]> {
    return this.sharing.shareWith(context.dataSource, askerOf(context), flightId, userIds);
  }

  @Mutation(() => [PersonRef], {
    description:
      'Added: stops sharing a flight with people the caller shared it with straight (shareFlightWith): it leaves their friendsFlights. Anyone else’s share stays. Answers who follows it from the caller now.',
  })
  unshareFlightWith(
    @Args('flightId', { type: () => ID }) flightId: string,
    @Args('userIds', { type: () => [ID] }) userIds: string[],
    @Context() context: GraphqlContext,
  ): Promise<PersonRef[]> {
    return this.sharing.unshareWith(context.dataSource, askerOf(context), flightId, userIds);
  }

  @Mutation(() => FriendFlight, {
    description:
      'Added: follows a shared flight with its code, for a user who has a key here already (the app, given a share link for a server it’s paired with). No new account. BAD_INPUT for a code that isn’t a good share, or the caller’s own.',
  })
  async followSharedFlight(
    @Args('code') code: string,
    @Context() context: GraphqlContext,
  ): Promise<FriendFlight> {
    const followed = await this.friends.followed(
      context.userId,
      await this.redeemer.follow(context.userId, code),
    );
    return { ...followed, flight: followed.record };
  }

  @Mutation(() => Boolean, {
    description: 'Added: stops following a friend’s flight; true if the caller followed it.',
  })
  unfollowFlight(
    @Args('flightId', { type: () => ID }) flightId: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.friends.unfollow(context.dataSource, context.userId, flightId);
  }

  @Query(() => [FriendFlight], {
    description:
      'Added: the flights friends shared with the caller and they follow, apart from their own (never in myFlights): those still to finish, or finished in the last day, soonest first.',
  })
  async friendsFlights(@Context() context: GraphqlContext): Promise<FriendFlight[]> {
    const followed = await this.friends.list(context.dataSource, context.userId);
    return followed.map((each) => ({ ...each, flight: each.record }));
  }
}
