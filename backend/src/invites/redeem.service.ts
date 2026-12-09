import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, isNull, lt, sql } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import * as codes from '../pairing/code.js';
import { UserKeys } from '../users/user-keys.js';
import { users } from '../users/users.table.js';
import { FriendFlights } from './friend-flights.js';
import { inviteFlights, inviteRedemptions, invites } from './invites.table.js';

type InviteRow = typeof invites.$inferSelect;
type Tx = Parameters<FriendFlights['followIn']>[0];
type Shared = { id: string; name: string };

/** What an invite's redeem gives the phone, beside its key: who it is now, and a share's flight. */
export interface InviteRedeemed {
  apiKey: string;
  keyId: string;
  user: { id: string; name: string; role: 'MEMBER' };
  /** A flight share's: the flight the new member follows, and who shared it. */
  follow: { flightId: string; sharedBy: Shared } | null;
  /** Every flight the new member follows from it: a share's one, or those an invite shares too. */
  follows: { flightId: string; sharedBy: Shared }[];
}

/** Still good at `now`: not revoked, not expired, not used up. */
const good = (now: Date) =>
  and(isNull(invites.revokedAt), gt(invites.expiresAt, now), lt(invites.uses, invites.maxUses));

/** A follow to make once the redeem's transaction is done. */
const followOf = (invite: InviteRow) =>
  invite.kind === 'share' && invite.shareSource !== null && invite.shareLegId !== null
    ? { dataSource: invite.shareSource, legId: invite.shareLegId }
    : undefined;

/**
 * Redeeming an invite's code (invites.service.ts makes them):
 *
 * - by a phone with no key (POST /api/pair, after it isn't a pairing code):
 *   a new member with a key of their own, or, for a member's own device
 *   code, another key for them; a share's new member follows its flight. All
 *   in one transaction, the use counted in the statement that checks it's
 *   still good (of two redeems of a last use, exactly one wins);
 * - by a user who has a key here already (followSharedFlight): they follow
 *   the share's flight, with no new account and no new phone's place used.
 */
@Injectable()
export class InviteRedeemer {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly keys: UserKeys,
    private readonly flights: FriendFlights,
    private readonly trail: AuditTrail,
  ) {}

  /** The redeem by a phone with no key; undefined for a code that isn't a good invite. */
  async redeem(code: string, deviceName: string | null): Promise<InviteRedeemed | undefined> {
    const made = await this.database.db.transaction((tx) => this.claim(tx, code, deviceName));
    if (made === null) {
      return undefined;
    }
    const { invite, maker, userId, name, key, follow, alsoFollows } = made;
    await this.trail.record({
      kind: 'invite.redeemed',
      summary: `${invite.kind === 'share' ? 'Flight share' : 'Invite'} redeemed: ${name} (key ${key.keyId})${alsoFollows.length === 0 ? '' : `, following ${String(alsoFollows.length)} flight(s)`}`,
      detail: { inviteId: invite.id, userId, keyId: key.keyId },
    });
    if (follow !== undefined) {
      await this.flights.afterFollow(follow.dataSource, follow.legId);
    }
    for (const each of alsoFollows) {
      await this.flights.afterFollow(each.shareSource, each.shareLegId);
    }
    const sharedBy = { id: invite.createdBy, name: maker.name };
    const shared =
      invite.shareFlightId === null || follow === undefined
        ? null
        : { flightId: invite.shareFlightId, sharedBy };
    return {
      apiKey: key.key,
      keyId: key.keyId,
      user: { id: userId, name, role: 'MEMBER' },
      follow: shared,
      follows: [
        ...(shared === null ? [] : [shared]),
        ...alsoFollows.map((each) => ({ flightId: each.shareFlightId, sharedBy })),
      ],
    };
  }

  /**
   * A user with a key follows a share's flight with its code: where it is
   * (data source and leg), or undefined for a code that isn't a good share.
   * BAD_INPUT-worthy cases (their own share) are `own`.
   */
  async follow(
    userId: string,
    code: string,
  ): Promise<{ dataSource: string; legId: string } | 'own' | undefined> {
    const normal = codes.normaliseCode(code);
    if (normal === null) {
      return undefined;
    }
    const result = await this.database.db.transaction((tx) => this.followShare(tx, userId, normal));
    if (result === null) {
      return undefined;
    }
    if (result === 'own') {
      return result;
    }
    await this.trail.record({
      kind: 'invite.redeemed',
      summary: 'Flight share followed by a user with a key here',
      detail: { inviteId: result.inviteId, userId },
    });
    await this.flights.afterFollow(result.dataSource, result.legId);
    return { dataSource: result.dataSource, legId: result.legId };
  }

  /** follow's transaction: the share if it's good, its redemption and the follow. */
  private async followShare(tx: Tx, userId: string, code: string) {
    const now = this.clock.now();
    const [invite] = await tx
      .select()
      .from(invites)
      .where(
        and(
          eq(invites.codeHash, codes.hashCode(code)),
          eq(invites.kind, 'share'),
          isNull(invites.revokedAt),
          gt(invites.expiresAt, now),
        ),
      );
    const follow = invite === undefined ? undefined : followOf(invite);
    if (invite === undefined || follow === undefined) {
      return null;
    }
    if (invite.createdBy === userId) {
      return 'own' as const;
    }
    await tx
      .insert(inviteRedemptions)
      .values({ inviteId: invite.id, userId, redeemedAt: now, newUser: false });
    await this.flights.followIn(tx, {
      ...follow,
      userId,
      sharedBy: invite.createdBy,
      inviteId: invite.id,
    });
    return { ...follow, inviteId: invite.id };
  }

  /**
   * The redeem's transaction: the use counted, the user (new, or the maker
   * for a member's own device code), the key, the redemption and a share's
   * follow; null for a code that isn't a good invite.
   */
  private async claim(tx: Tx, code: string, deviceName: string | null) {
    const now = this.clock.now();
    const [invite] = await tx
      .update(invites)
      .set({ uses: sql`${invites.uses} + 1` })
      .where(and(eq(invites.codeHash, codes.hashCode(code)), good(now)))
      .returning();
    const maker = invite === undefined ? undefined : await this.makerOf(tx, invite.createdBy);
    if (invite === undefined || maker === undefined) {
      return null;
    }
    // A member's own code (kind device) is another key for them; else a new member.
    const own = invite.kind === 'device';
    const name = own ? maker.name : (invite.name ?? deviceName ?? 'Friend');
    const userId = own ? invite.createdBy : await this.keys.newMember(tx, name);
    const key = await this.keys.newKey(tx, userId, codes.pairedKeyName(deviceName));
    await tx
      .insert(inviteRedemptions)
      .values({ inviteId: invite.id, userId, redeemedAt: now, newUser: !own });
    const follow = followOf(invite);
    if (follow !== undefined) {
      await this.flights.followIn(tx, {
        ...follow,
        userId,
        sharedBy: invite.createdBy,
        inviteId: invite.id,
      });
    }
    // The flights an owner's invite shares too: followed as a share's is.
    const alsoFollows =
      invite.kind === 'invite'
        ? await tx
            .select()
            .from(inviteFlights)
            .where(eq(inviteFlights.inviteId, invite.id))
            .orderBy(asc(inviteFlights.position))
        : [];
    for (const each of alsoFollows) {
      await this.flights.followIn(tx, {
        dataSource: each.shareSource,
        legId: each.shareLegId,
        userId,
        sharedBy: invite.createdBy,
        inviteId: invite.id,
      });
    }
    return { invite, maker, userId, name, key, follow, alsoFollows };
  }

  /** The invite's maker, if they're still on the server. */
  private async makerOf(tx: Tx, userId: string): Promise<Shared | undefined> {
    const [maker] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.disabledAt)));
    return maker;
  }
}
