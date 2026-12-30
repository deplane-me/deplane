import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, or } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { apiKeys } from '../core/api-keys/api-keys.table.js';
import { Database } from '../core/database/index.js';
import { invites } from '../invites/invites.table.js';
import { type Fold, foldUserFlights, liveSavedCounts } from '../sourced/gate.js';
import { findUser, type ListedUser, Refused, shortId } from './admin.js';
import { apiKeyUsers, users } from './users.table.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/** What a change did, or would do: the users before and after, and what it moved. */
export interface Change {
  before: ListedUser[];
  after: ListedUser[];
  /** What was done, in a sentence or a few, for a person. */
  done: string[];
  dryRun: boolean;
}

/**
 * Who owns the server, and the users' names and whether they're disabled,
 * from the command line (`cli users`, users/cli.ts; docs/server.md, "Who owns
 * this server"): for a server whose owner can't reach the API as the owner,
 * such as one whose phone joined it as a member by redeeming its own invite.
 * Each change runs in one transaction, recorded in the audit trail with it;
 * a dry run does the same work and rolls it back, so what it says it would
 * do is what the change does.
 */
@Injectable()
export class UserAdmin {
  constructor(
    private readonly database: Database,
    private readonly trail: AuditTrail,
    private readonly clock: Clock,
  ) {}

  /** Everyone, the owner first, then as they joined, with their live keys and Live saved flights. */
  list(): Promise<ListedUser[]> {
    return this.listIn(this.database.db);
  }

  private async listIn(db: Tx | Database['db']): Promise<ListedUser[]> {
    const now = this.clock.now();
    const rows = await db.select().from(users).orderBy(asc(users.createdAt));
    const keys = await db
      .select({ id: apiKeys.id, name: apiKeys.name, userId: apiKeyUsers.userId })
      .from(apiKeys)
      .leftJoin(apiKeyUsers, eq(apiKeyUsers.apiKeyId, apiKeys.id))
      .where(
        and(isNull(apiKeys.revokedAt), or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now))),
      )
      .orderBy(asc(apiKeys.createdAt));
    const saved = await liveSavedCounts(db);
    const owner = rows.find((row) => row.role === 'owner')?.id;
    return rows
      .map((row) => ({
        ...row,
        flights: saved.get(row.id) ?? 0,
        keys: keys
          .filter((k) => (k.userId ?? owner) === row.id)
          .map((k) => ({ id: k.id, name: k.name, implicit: k.userId === null })),
      }))
      .toSorted((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'));
  }

  /**
   * Makes the member `query` names the owner, and the owner a member: the one
   * owner swapped in one transaction. Keys with no user go with the role (the
   * CLI's, the Mac app's, those paired as the owner); everything else stays
   * whose it was. With `merge`, the member is folded into the owner instead:
   * their live keys become the owner's (so the phone is the owner's), their
   * saved and followed flights and preview seeds merge into the owner's
   * (what the owner has already is skipped), their open invites become the
   * owner's, and they're disabled. Refused for the owner, a disabled user,
   * and anyone it can't find.
   */
  makeOwner(query: string, options: { merge: boolean; dryRun: boolean }): Promise<Change> {
    return this.change(options.dryRun, (tx, before) => {
      const target = this.named(before, query);
      const owner = before.find((row) => row.role === 'owner');
      if (owner === undefined) {
        throw new Refused('The server has no owner: its migrations have not run.');
      }
      if (target.id === owner.id) {
        throw new Refused(`${target.name} (${shortId(target.id)}) is the owner already.`);
      }
      if (target.disabledAt !== null) {
        throw new Refused(
          `${target.name} (${shortId(target.id)}) is disabled. \`cli users enable ${shortId(target.id)}\` first, if they should be.`,
        );
      }
      return options.merge
        ? this.merge(tx, target, owner, options.dryRun)
        : this.swap(tx, target, owner, options.dryRun);
    });
  }

  private async swap(
    tx: Tx,
    target: ListedUser,
    owner: ListedUser,
    dryRun: boolean,
  ): Promise<string[]> {
    // The one-owner index holds after each statement: the owner steps down first.
    await tx.update(users).set({ role: 'member' }).where(eq(users.id, owner.id));
    // No longer a trial, if they were one: the owner has no limit of flights.
    await tx.update(users).set({ role: 'owner', trial: false }).where(eq(users.id, target.id));
    const implicit = owner.keys.filter((k) => k.implicit).length;
    if (!dryRun) {
      await this.trail.record(
        {
          kind: 'user.owner_changed',
          summary: `${target.name} made the owner; ${owner.name} a member`,
          detail: { by: 'cli', from: owner.id, to: target.id, implicitKeys: implicit },
        },
        tx,
      );
    }
    return [
      `${target.name} (${shortId(target.id)}) is the owner; ${owner.name} (${shortId(owner.id)}) is a member.`,
      `${String(implicit)} key(s) with no user (the CLI's, the Mac app's, those paired as the owner) are the owner's, so ${target.name}'s now.`,
      'Saved flights stay whose they were. To fold a member into the owner instead, use --merge.',
    ];
  }

  private async merge(
    tx: Tx,
    target: ListedUser,
    owner: ListedUser,
    dryRun: boolean,
  ): Promise<string[]> {
    const { keyIds, openInvites } = await this.handOver(tx, target, owner.id);
    const fold: Fold = await foldUserFlights(tx, target.id, owner.id);
    await tx.update(users).set({ disabledAt: this.clock.now() }).where(eq(users.id, target.id));
    const summary = `${target.name} merged into ${owner.name}: ${String(keyIds.length)} key(s), ${String(fold.saved.moved)} saved flight(s), ${String(fold.followed.moved)} follow(s) moved`;
    if (!dryRun) {
      await this.trail.record(
        {
          kind: 'user.merged',
          summary,
          detail: {
            by: 'cli',
            from: target.id,
            into: owner.id,
            keyIds,
            ...fold,
            invites: openInvites,
          },
        },
        tx,
      );
    }
    return [
      `${target.name} (${shortId(target.id)}) merged into ${owner.name} (${shortId(owner.id)}), the owner, and disabled.`,
      `Keys moved: ${String(keyIds.length)}${keyIds.length === 0 ? '' : ` (${target.keys.map((k) => `${k.name} ${shortId(k.id)}`).join(', ')})`}: their devices are the owner's now.`,
      `Saved flights: ${String(fold.saved.moved)} moved, ${String(fold.saved.skipped)} the owner had already.`,
      `Followed flights: ${String(fold.followed.moved)} moved, ${String(fold.followed.skipped)} left (the owner's own, or had already).`,
      `Preview seeds: ${String(fold.seeds.moved)} moved, ${String(fold.seeds.skipped)} the owner had already.`,
      `Others' follows of their shares, now the owner's: ${String(fold.sharesRepointed)}. Open invites, now the owner's: ${String(openInvites)}.`,
    ];
  }

  /** A member's live keys and open invites made `ownerId`'s, in the transaction. */
  private async handOver(
    tx: Tx,
    member: ListedUser,
    ownerId: string,
  ): Promise<{ keyIds: string[]; openInvites: number }> {
    const keyIds = member.keys.map((k) => k.id);
    if (keyIds.length > 0) {
      await tx
        .update(apiKeyUsers)
        .set({ userId: ownerId })
        .where(and(eq(apiKeyUsers.userId, member.id), inArray(apiKeyUsers.apiKeyId, keyIds)));
    }
    const open = await tx
      .update(invites)
      .set({ createdBy: ownerId })
      .where(
        and(
          eq(invites.createdBy, member.id),
          isNull(invites.revokedAt),
          gt(invites.expiresAt, this.clock.now()),
        ),
      )
      .returning({ id: invites.id });
    return { keyIds, openInvites: open.length };
  }

  /** Renames a user (the owner too), trimmed and cut to 60 characters, as the People page does. */
  rename(query: string, name: string, options: { dryRun: boolean }): Promise<Change> {
    const given = name.trim().slice(0, 60).trim();
    return this.change(options.dryRun, async (tx, before) => {
      if (given === '') {
        throw new Refused('A name can’t be empty.');
      }
      const user = this.named(before, query);
      await tx.update(users).set({ name: given }).where(eq(users.id, user.id));
      if (!options.dryRun) {
        await this.trail.record(
          {
            kind: 'user.renamed',
            summary: `${user.name} renamed ${given}`,
            detail: { userId: user.id, by: 'cli', from: user.name, to: given },
          },
          tx,
        );
      }
      return [`${user.name} (${shortId(user.id)}) is ${given} now.`];
    });
  }

  /**
   * Disables a member (their keys are refused, and they're left out of the
   * people a flight can be shared with) or enables one again. Nothing else
   * changes: their keys, devices and flights stay, unlike removing them from
   * the People page, which revokes and deletes. Refused for the owner.
   */
  setDisabled(query: string, disabled: boolean, options: { dryRun: boolean }): Promise<Change> {
    return this.change(options.dryRun, async (tx, before) => {
      const user = this.named(before, query);
      const label = `${user.name} (${shortId(user.id)})`;
      if (user.role === 'owner') {
        throw new Refused(`${label} is the owner, who can’t be disabled.`);
      }
      if ((user.disabledAt !== null) === disabled) {
        return [`${label} is ${disabled ? 'disabled' : 'enabled'} already: nothing to do.`];
      }
      await tx
        .update(users)
        .set({ disabledAt: disabled ? this.clock.now() : null })
        .where(eq(users.id, user.id));
      if (!options.dryRun) {
        await this.trail.record(
          {
            kind: disabled ? 'user.disabled' : 'user.enabled',
            summary: `${user.name} ${disabled ? 'disabled' : 'enabled'}`,
            detail: { userId: user.id, by: 'cli' },
          },
          tx,
        );
      }
      return [
        disabled
          ? `${label} is disabled: their ${String(user.keys.length)} key(s) are refused until they're enabled.`
          : `${label} is enabled: their live keys work again.`,
      ];
    });
  }

  private named(rows: ListedUser[], query: string): ListedUser {
    const found = findUser(rows, query);
    if ('error' in found) {
      throw new Refused(found.error);
    }
    return found.user;
  }

  /** The work in a transaction, with the users before and after; rolled back for a dry run. */
  private async change(
    dryRun: boolean,
    work: (tx: Tx, before: ListedUser[]) => Promise<string[]>,
  ): Promise<Change> {
    let made: Change | undefined;
    try {
      return await this.database.db.transaction(async (tx) => {
        const before = await this.listIn(tx);
        const done = await work(tx, before);
        made = { before, after: await this.listIn(tx), done, dryRun };
        if (dryRun) {
          tx.rollback();
        }
        return made;
      });
    } catch (error) {
      // Only the rollback throws once the change is made.
      if (dryRun && made !== undefined) {
        return made;
      }
      throw error;
    }
  }
}
