import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { Database } from '../core/database/index.js';
import { badInput } from '../errors.js';
import { AlertPlanner } from '../push/alert-planner.service.js';
import { followedFlights, owned } from '../sourced/gate.js';
import { type Asker, type DataSource, Friends } from './friends.service.js';
import { type CreatedInvite, type InviteFlight, Invites } from './invites.service.js';
import { People } from './people.service.js';

/** What a shared-with-you alert says of the flight: "UA 60", "SFO to MEL". */
const told = (display: Record<string, string | null>) => ({
  flight: display.fn ?? '',
  route: [display.from, display.to].filter((each) => each !== null).join(' to '),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** How many flights one invite may share too. */
const MAX_INVITE_FLIGHTS = 10;

/**
 * Sharing flights with people, past a share link (docs/api.md, "Invites" and
 * "Sharing a flight straight with someone"): an owner's invite that shares
 * some of their flights too, and a flight shared straight with someone
 * already on the server, who follows it at once with nothing to accept.
 * Each follow is friends.service.ts's, as a share's is.
 */
@Injectable()
export class Sharing {
  constructor(
    private readonly database: Database,
    private readonly friends: Friends,
    private readonly invites: Invites,
    private readonly people: People,
    private readonly alerts: AlertPlanner,
    private readonly trail: AuditTrail,
  ) {}

  /**
   * The owner's invite for a friend (createInvite), sharing some of the
   * owner's flights too: whoever redeems it follows each, as a share's new
   * member follows its flight. Each must be one the owner has saved and
   * that isn't done (BAD_INPUT otherwise, naming it), at most 10, each once.
   */
  async invite(
    dataSource: DataSource,
    caller: Asker,
    input: { name: string | null; expiresInDays: number | null; flightIds: readonly string[] },
  ): Promise<CreatedInvite> {
    const ids = [...new Set(input.flightIds)];
    if (ids.length > MAX_INVITE_FLIGHTS) {
      throw badInput(`An invite shares at most ${String(MAX_INVITE_FLIGHTS)} flights.`);
    }
    const flights: InviteFlight[] = [];
    for (const flightId of ids) {
      const { legId, record } = await this.friends.sharable(
        dataSource,
        caller.userId,
        flightId,
        true,
      );
      const { fn } = await this.friends.display(record, caller.userId);
      flights.push({ dataSource, legId, flightId: record.id, number: fn ?? record.id });
    }
    return this.invites.create({
      createdBy: caller.userId,
      name: input.name,
      expiresInDays: input.expiresInDays,
      flights,
    });
  }

  /**
   * Shares a flight the caller saved straight with people on this server
   * (shareFlightWith): no link and nothing to accept. Each follows it at
   * once, in their Friends, and is told ("Dale shared UA 60 with you") as
   * their notification settings allow. As shareFlight, a member only while
   * the owner lets friends share. BAD_INPUT for someone who isn't on the
   * server (or removed), or the caller. Who follows it from the caller now.
   */
  async shareWith(
    dataSource: DataSource,
    caller: Asker,
    flightId: string,
    userIds: readonly string[],
  ): Promise<{ id: string; name: string }[]> {
    await this.friends.mayShare(caller);
    const { legId, record } = await this.friends.sharable(dataSource, caller.userId, flightId);
    const people = await this.recipients(caller.userId, userIds);
    const display = await this.friends.display(record, caller.userId);
    const sharer = await this.invites.nameOf(caller.userId);
    const added: string[] = [];
    await this.database.db.transaction(async (tx) => {
      for (const person of people) {
        const fresh = await this.friends.flights.followIn(tx, {
          dataSource,
          legId,
          userId: person.id,
          sharedBy: caller.userId,
          inviteId: null,
        });
        if (fresh) {
          added.push(person.id);
        }
      }
      if (added.length > 0) {
        await this.alerts.shared(
          tx,
          { dataSource, legId, flightId: record.id, cause: null },
          { userIds: added, sharedBy: { id: caller.userId, name: sharer }, ...told(display) },
        );
      }
    });
    if (added.length > 0) {
      const names = people.filter((person) => added.includes(person.id)).map((each) => each.name);
      await this.trail.record({
        kind: 'flight.shared',
        dataSource,
        legId,
        flightId: record.id,
        summary: `${record.id} shared by ${sharer} with ${names.join(', ')}`,
        detail: { by: caller.userId, with: added },
      });
      await this.friends.flights.afterFollow(dataSource, legId);
    }
    return (await this.friends.followers(dataSource, legId, caller)) ?? [];
  }

  /**
   * Stops sharing a flight with people the caller shared it with straight
   * (unshareFlightWith): it leaves their Friends. Only the caller's own
   * shares; anyone else's follow stays. Who follows it from the caller now.
   */
  async unshareWith(
    dataSource: DataSource,
    caller: Asker,
    flightId: string,
    userIds: readonly string[],
  ): Promise<{ id: string; name: string }[]> {
    const legId = await this.friends.flights.legOf(dataSource, flightId);
    if (legId === undefined) {
      throw badInput(`There’s no flight ${flightId} here.`);
    }
    const stopped: string[] = [];
    // Only ids that could be a user's: anything else follows nothing.
    for (const userId of new Set(userIds.filter((id) => UUID.test(id)))) {
      const [follow] = await owned(this.database.db, dataSource, userId)
        .select({ legId: followedFlights.legId })
        .from(followedFlights)
        .where(and(eq(followedFlights.legId, legId), eq(followedFlights.sharedBy, caller.userId)));
      if (
        follow !== undefined &&
        (await this.friends.flights.unfollow(dataSource, userId, legId))
      ) {
        stopped.push(userId);
      }
    }
    if (stopped.length > 0) {
      await this.trail.record({
        kind: 'flight.unshared',
        dataSource,
        legId,
        flightId,
        summary: `${flightId} no longer shared with ${String(stopped.length)} user(s)`,
        detail: { by: caller.userId, with: stopped },
      });
    }
    return (await this.friends.followers(dataSource, legId, caller)) ?? [];
  }

  /** The people a flight may be shared with straight: each on the server, not removed, not the caller. */
  private async recipients(callerId: string, userIds: readonly string[]) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) {
      throw badInput('Say who to share it with.');
    }
    if (ids.includes(callerId)) {
      throw badInput('That’s you: it’s in your flights already.');
    }
    const found = (await this.people.others(callerId)).filter((person) => ids.includes(person.id));
    if (found.length < ids.length) {
      throw badInput('That person isn’t on this server.');
    }
    return found;
  }
}
