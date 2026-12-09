import { Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import { badInput, forbidden, notFound } from '../errors.js';
import { ReferenceService } from '../reference/reference.service.js';
import {
  followedFlights,
  followsOfShare,
  owned,
  savedFlights,
  watchersOf,
} from '../sourced/gate.js';
import { users } from '../users/users.table.js';
import { FriendFlights } from './friend-flights.js';
import { FriendSettingsService } from './friend-settings.js';
import { type CreatedInvite, firstName, Invites } from './invites.service.js';

export type DataSource = Parameters<FriendFlights['legOf']>[0];
type FlightRecord = NonNullable<Awaited<ReturnType<FriendFlights['record']>>>;

/** A followed flight, as friendsFlights lists it. */
export interface Followed {
  record: FlightRecord;
  sharedBy: { id: string; name: string };
  followedAt: Date;
}

/** Who's asking, as far as sharing goes. */
export interface Asker {
  userId: string;
  owner: boolean;
}

/**
 * Friends' flights (docs/DESIGN.md, "Friends' flights"): a user shares a
 * flight they have saved (shareFlight: a share, invites/, good for several
 * phones), and whoever redeems it follows it, a new phone with a new member
 * account (POST /api/pair) or a user who has a key already
 * (followSharedFlight). A follow is kept apart from the user's own flights:
 * friendsFlights lists it, never myFlights. Its pushes go to the follower
 * too, marked as a friend's. The sharer or the owner can revoke a share,
 * which takes its follows off.
 */
@Injectable()
export class Friends {
  constructor(
    private readonly database: Database,
    private readonly invites: Invites,
    private readonly settings: FriendSettingsService,
    readonly flights: FriendFlights,
    private readonly reference: ReferenceService,
  ) {}

  /**
   * A share of a flight the caller has saved: a code good for up to the
   * owner's limit of new phones, until a day after the flight is done or 7
   * days, whichever is first. A member may share only while the owner lets
   * friends share (FORBIDDEN otherwise).
   */
  async share(dataSource: DataSource, caller: Asker, flightId: string): Promise<CreatedInvite> {
    const settings = await this.mayShare(caller);
    const { legId, record, until } = await this.sharable(dataSource, caller.userId, flightId);
    return this.invites.make(
      {
        kind: 'share',
        name: null,
        createdBy: caller.userId,
        expiresAt: until,
        maxUses: settings.shareMaxUses,
        shareSource: dataSource,
        shareLegId: legId,
        shareFlightId: record.id,
      },
      await this.display(record, caller.userId),
    );
  }

  /** The friends' settings, if the caller may share now (a member only while the owner lets friends share); FORBIDDEN otherwise. */
  async mayShare(caller: Asker) {
    const settings = await this.settings.get();
    if (!caller.owner && !settings.friendsCanShare) {
      throw forbidden('This server’s admin has turned off sharing flights by friends.');
    }
    return settings;
  }

  /** A flight the user has saved and may share: its leg, record and when a share of it ends. */
  async sharable(dataSource: DataSource, userId: string, flightId: string, named = false) {
    const which = named ? flightId : 'the flight';
    const legId = await this.flights.legOf(dataSource, flightId);
    const mine =
      legId === undefined
        ? []
        : await owned(this.database.db, dataSource, userId)
            .select({ legId: savedFlights.legId })
            .from(savedFlights)
            .where(eq(savedFlights.legId, legId));
    const record = legId === undefined ? undefined : await this.flights.record(dataSource, legId);
    if (legId === undefined || mine.length === 0 || record === undefined) {
      throw badInput(`Save ${which} before you share it.`);
    }
    const until = this.flights.shareUntil(record);
    if (until === null) {
      throw badInput(
        named
          ? `${flightId} is done: there’s nothing to share.`
          : 'This flight is done: there’s nothing to share.',
      );
    }
    return { legId, record, until };
  }

  /** What deplane.me/join shows of a shared flight: number, route, cities, date, the sharer's first name. */
  async display(record: FlightRecord, userId: string): Promise<Record<string, string | null>> {
    const [airline] = await this.reference.airlinesByIcao([record.airlineIcao]);
    const airports = await this.reference.airportsByIcao([
      record.originIcao,
      record.destinationIcao,
    ]);
    const airport = (icao: string) => airports.find((row) => row.icao === icao);
    const [sharer] = await this.database.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId));
    return {
      fn: `${airline?.iata ?? record.airlineIcao} ${record.flightNumber}`,
      from: airport(record.originIcao)?.iata ?? record.originIcao,
      to: airport(record.destinationIcao)?.iata ?? record.destinationIcao,
      fromCity: airport(record.originIcao)?.city ?? null,
      toCity: airport(record.destinationIcao)?.city ?? null,
      date: record.localDepartureDate,
      by: sharer === undefined ? null : firstName(sharer.name),
    };
  }

  /**
   * A user who has a key here followed a shared flight with its code
   * (followSharedFlight: redeem.service.ts's follow): the follow, as
   * friendsFlights lists it. BAD_INPUT for a code that isn't a good share,
   * or the caller's own.
   */
  async followed(
    userId: string,
    where: { dataSource: string; legId: string } | 'own' | undefined,
  ): Promise<Followed> {
    if (where === 'own') {
      throw badInput('That’s your own flight: it’s in your flights already.');
    }
    if (where === undefined) {
      throw badInput('That share code isn’t one, or it has expired or been revoked.');
    }
    const followed = (await this.list(where.dataSource, userId, true)).find(
      (each) => each.record.legId === where.legId,
    );
    if (followed === undefined) {
      throw notFound('That flight is gone.');
    }
    return followed;
  }

  /** Takes off what a removed user had, saved or followed. */
  takeOff(leg: { dataSource: string; legId: string; followed: boolean }, userId: string) {
    return leg.followed
      ? this.flights.unfollow(leg.dataSource, userId, leg.legId)
      : this.flights.untrack(leg.dataSource, userId, leg.legId);
  }

  /** Unfollows a friend's flight; true if the caller followed it. */
  async unfollow(dataSource: DataSource, userId: string, flightId: string): Promise<boolean> {
    const legId = await this.flights.legOf(dataSource, flightId);
    return legId === undefined ? false : this.flights.unfollow(dataSource, userId, legId);
  }

  /**
   * The caller's friends' flights in the data source: those still to finish
   * (or finished in the last day), soonest first; with `all`, every one.
   */
  async list(dataSource: DataSource, userId: string, all = false): Promise<Followed[]> {
    const rows = await owned(this.database.db, dataSource, userId)
      .select({
        legId: followedFlights.legId,
        followedAt: followedFlights.followedAt,
        sharedById: followedFlights.sharedBy,
        sharedByName: users.name,
      })
      .from(followedFlights)
      .innerJoin(users, eq(users.id, followedFlights.sharedBy));
    const records = await this.flights.records(
      dataSource,
      rows.map((row) => row.legId),
    );
    return rows
      .flatMap((row) => {
        const record = records.find((each) => each.legId === row.legId);
        return record === undefined || (!all && this.flights.isOver(record))
          ? []
          : [
              {
                record,
                sharedBy: { id: row.sharedById, name: row.sharedByName },
                followedAt: row.followedAt,
              },
            ];
      })
      .toSorted((a, b) => this.flights.bySchedule(a.record, b.record));
  }

  /**
   * Who follows a flight: for the owner, everyone; for a user who shared it,
   * their own share's followers; null for anyone else.
   */
  async followers(
    dataSource: DataSource,
    legId: string,
    caller: Asker,
  ): Promise<{ id: string; name: string }[] | null> {
    const following = (await watchersOf(this.database.db, dataSource, [legId])).filter(
      (row) => row.sharedBy !== null,
    );
    const sharedIt = following.some((row) => row.sharedBy?.id === caller.userId);
    if (!caller.owner && !sharedIt) {
      return null;
    }
    const mine = following.filter((row) => caller.owner || row.sharedBy?.id === caller.userId);
    if (mine.length === 0) {
      return [];
    }
    const names = await this.database.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(
        inArray(
          users.id,
          mine.map((row) => row.userId),
        ),
      );
    return mine.map((row) => ({
      id: row.userId,
      name: names.find((each) => each.id === row.userId)?.name ?? '',
    }));
  }

  /** Revokes a share or invite (its maker, or the owner); a share's follows go with it. */
  async revoke(id: string, by: Asker): Promise<boolean> {
    if ((await this.invites.byId(id)) === undefined) {
      return false;
    }
    const follows = await followsOfShare(this.database.db, id);
    const revoked = await this.invites.revoke(id, by);
    if (revoked) {
      for (const follow of follows) {
        await this.flights.unfollow(follow.dataSource, follow.userId, follow.legId);
      }
    }
    return revoked;
  }
}
