import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { badInput, forbidden } from '../errors.js';
import { PairingAddress } from '../pairing/address.service.js';
import * as codes from '../pairing/code.js';
import { users } from '../users/users.table.js';
import { inviteFlights, inviteRedemptions, invites } from './invites.table.js';

/** A flight an owner's invite shares too: where it is, its id, and its number as people say it ("UA 60"). */
export interface InviteFlight {
  dataSource: string;
  legId: string;
  flightId: string;
  number: string;
}

/** The owner's name until they give one (0019_users.sql): an invite doesn't say it. */
const DEFAULT_OWNER_NAME = 'Owner';

/** "Dale" of "Dale Salter": what a link says of who sent it. */
export const firstName = (name: string): string => name.trim().split(/\s+/u)[0] ?? name;

const DAY_MS = 24 * 60 * 60_000;
/** An invite lasts 7 days unless the owner says otherwise (1 to 30). */
const INVITE_DAYS = 7;
const MAX_DAYS = 30;
/** A member's code for another device of theirs lasts as a pairing code does: 10 minutes. */
const DEVICE_CODE_MS = 10 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export type InviteRow = typeof invites.$inferSelect;

/** An invite just made: its code, shown only now, the app's link and the page to send. */
export interface CreatedInvite {
  id: string;
  code: string;
  link: string;
  shareUrl: string;
  /** The Iroh ticket and the https address the link carries, if any. */
  ticket: string | null;
  url: string | null;
  expiresAt: Date;
}

/** An invite with who made it and who redeemed it, for the owner's People page. */
export type InviteInfo = InviteRow & {
  createdByName: string;
  redemptions: { userId: string; name: string; redeemedAt: Date; newUser: boolean }[];
};

/** What an invite is, for the trail. */
function summaryOf(invite: InviteRow): string {
  if (invite.kind === 'share') {
    return `Flight ${invite.shareFlightId ?? ''} shared`;
  }
  if (invite.kind === 'device') {
    return 'A member’s code for another device of theirs made';
  }
  return `Invite made${invite.name === null ? '' : ` for “${invite.name}”`}`;
}

/**
 * Invites (docs/DESIGN.md, "Users"): the owner makes one for a friend, a
 * user shares a flight (friends.service.ts), a member pairs another device;
 * each a code, stored as its SHA-256 only, that works `maxUses` times (once
 * for an invite) until it expires (7 days for an invite by default) or is
 * revoked. Redeeming one is redeem.service.ts's.
 */
@Injectable()
export class Invites {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly address: PairingAddress,
    private readonly trail: AuditTrail,
  ) {}

  /** An invite for one friend, by the owner. */
  async create(input: {
    createdBy: string;
    name: string | null;
    expiresInDays?: number | null;
    /** Flights it shares too (friends.service.ts's invite checked them), and their numbers for the link. */
    flights?: InviteFlight[];
  }): Promise<CreatedInvite> {
    const days = input.expiresInDays ?? INVITE_DAYS;
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      throw badInput(`An invite lasts 1 to ${String(MAX_DAYS)} days.`);
    }
    const owner = await this.nameOf(input.createdBy);
    const flights = input.flights ?? [];
    return this.make(
      {
        kind: 'invite',
        name: input.name,
        createdBy: input.createdBy,
        expiresAt: new Date(this.clock.now().getTime() + days * DAY_MS),
        maxUses: 1,
      },
      {
        // What the app (and deplane.me/join) may say before the code is
        // redeemed: who invites them, unless they're still "Owner", and
        // the server's name.
        by: owner === DEFAULT_OWNER_NAME ? null : firstName(owner),
        server: this.address.serverName(),
        // The flights it shares too, by number: "UA 60,BA 286".
        fns: flights.length === 0 ? null : flights.map((each) => each.number).join(','),
      },
      flights,
    );
  }

  /**
   * A member's code for another device of their own (createPairing, by a
   * member): good once, for 10 minutes, as a pairing code is; its redeem is
   * another key for them, not a new member. Its link is a plain pairing link.
   */
  device(userId: string, name: string | null): Promise<CreatedInvite> {
    return this.make({
      kind: 'device',
      name,
      createdBy: userId,
      expiresAt: new Date(this.clock.now().getTime() + DEVICE_CODE_MS),
      maxUses: 1,
    });
  }

  /** Whether a member's own code has been redeemed (pairing(id), for a member); null for no such code of theirs. */
  async deviceStatus(
    id: string,
    userId: string,
  ): Promise<{ id: string; expiresAt: Date; redeemedAt: Date | null; deviceName: null } | null> {
    const invite = await this.byId(id);
    if (invite?.kind !== 'device' || invite.createdBy !== userId) {
      return null;
    }
    const [used] = await this.database.db
      .select({ at: inviteRedemptions.redeemedAt })
      .from(inviteRedemptions)
      .where(eq(inviteRedemptions.inviteId, id));
    return { id, expiresAt: invite.expiresAt, redeemedAt: used?.at ?? null, deviceName: null };
  }

  /** A new invite row and its code, its link and share URL (`display`: what deplane.me/join shows). */
  async make(
    row: Omit<typeof invites.$inferInsert, 'codeHash' | 'createdAt'>,
    display: Record<string, string | null> = {},
    flights: readonly InviteFlight[] = [],
  ): Promise<CreatedInvite> {
    const code = codes.newCode();
    const made = await this.stored(row, code, flights);
    if (made === undefined) {
      throw new Error('The invite was not stored');
    }
    const flightIds = flights.map((each) => each.flightId);
    await this.trail.record({
      kind: 'invite.created',
      summary: `${summaryOf(made)}${flightIds.length === 0 ? '' : `, sharing ${flightIds.join(', ')} too`}, expires ${made.expiresAt.toISOString()}`,
      detail: {
        inviteId: made.id,
        kind: made.kind,
        name: made.name,
        createdBy: made.createdBy,
        ...(flightIds.length === 0 ? {} : { flightIds }),
      },
    });
    const parts = {
      code: codes.groupCode(code),
      // A member's own device's is a plain pairing link: no new account.
      invite: made.kind !== 'device',
      ticket: await this.address.ticket(),
      url: this.address.url(),
      ...(made.shareFlightId === null ? {} : { flight: made.shareFlightId }),
    };
    return {
      id: made.id,
      code: parts.code,
      link: codes.pairingLink(parts),
      shareUrl: codes.shareUrl(codes.pairingQuery(parts), display),
      ticket: parts.ticket,
      url: parts.url,
      expiresAt: made.expiresAt,
    };
  }

  /** The invite's row, and the flights it shares too, in one transaction. */
  private stored(
    row: Omit<typeof invites.$inferInsert, 'codeHash' | 'createdAt'>,
    code: string,
    flights: readonly InviteFlight[],
  ): Promise<InviteRow | undefined> {
    return this.database.db.transaction(async (tx) => {
      const [made] = await tx
        .insert(invites)
        .values({ ...row, codeHash: codes.hashCode(code), createdAt: this.clock.now() })
        .returning();
      if (made !== undefined && flights.length > 0) {
        await tx.insert(inviteFlights).values(
          flights.map((each, position) => ({
            inviteId: made.id,
            shareSource: each.dataSource,
            shareLegId: each.legId,
            shareFlightId: each.flightId,
            position,
          })),
        );
      }
      return made;
    });
  }

  /** Every invite and share, newest first, with who redeemed each (a member's own device codes left out). */
  async list(): Promise<InviteInfo[]> {
    const db = this.database.db;
    const rows = await db
      .select({ invite: invites, createdByName: users.name })
      .from(invites)
      .innerJoin(users, eq(users.id, invites.createdBy))
      .where(ne(invites.kind, 'device'))
      .orderBy(desc(invites.createdAt));
    const redeemed = await db
      .select({
        inviteId: inviteRedemptions.inviteId,
        userId: inviteRedemptions.userId,
        name: users.name,
        redeemedAt: inviteRedemptions.redeemedAt,
        newUser: inviteRedemptions.newUser,
      })
      .from(inviteRedemptions)
      .innerJoin(users, eq(users.id, inviteRedemptions.userId))
      .orderBy(inviteRedemptions.redeemedAt);
    return rows.map(({ invite, createdByName }) => ({
      ...invite,
      createdByName,
      redemptions: redeemed
        .filter((each) => each.inviteId === invite.id)
        .map((each) => ({
          userId: each.userId,
          name: each.name,
          redeemedAt: each.redeemedAt,
          newUser: each.newUser,
        })),
    }));
  }

  /** The invites a user made that still work, or might: what removing them revokes. */
  async openOf(userId: string): Promise<string[]> {
    const rows = await this.database.db
      .select({ id: invites.id })
      .from(invites)
      .where(and(eq(invites.createdBy, userId), isNull(invites.revokedAt)));
    return rows.map((row) => row.id);
  }

  /** A user's name. */
  async nameOf(userId: string): Promise<string> {
    const [row] = await this.database.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId));
    return row?.name ?? '';
  }

  /** One invite, or undefined. */
  async byId(id: string): Promise<InviteRow | undefined> {
    if (!UUID.test(id)) {
      return undefined;
    }
    const [row] = await this.database.db.select().from(invites).where(eq(invites.id, id));
    return row;
  }

  /** Revokes an invite: by the owner, or by whoever made it (a member's own share); false for no such invite. */
  async revoke(id: string, by: { userId: string; owner: boolean }): Promise<boolean> {
    const invite = await this.byId(id);
    if (invite === undefined) {
      return false;
    }
    if (!by.owner && invite.createdBy !== by.userId) {
      throw forbidden('Only whoever made this, or the server’s admin, can revoke it.');
    }
    await this.database.db
      .update(invites)
      .set({ revokedAt: sql`coalesce(${invites.revokedAt}, ${this.clock.now()})` })
      .where(eq(invites.id, id));
    await this.trail.record({
      kind: 'invite.revoked',
      summary: `${invite.kind === 'share' ? 'Flight share' : 'Invite'} revoked`,
      detail: { inviteId: id, by: by.userId },
    });
    return true;
  }
}
