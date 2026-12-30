import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { ApiKeysService } from '../core/api-keys/index.js';
import { Database } from '../core/database/index.js';
import { badInput } from '../errors.js';
import {
  deviceCountsOfKeys,
  legsOfUser,
  liveSavedCounts,
  removeDevicesOfKeys,
} from '../sourced/gate.js';
import { apiKeyUsers, users } from '../users/users.table.js';
import { Friends } from './friends.service.js';
import { Invites } from './invites.service.js';

/** A user, as the owner's People page lists them. */
export interface Person {
  id: string;
  name: string;
  role: string;
  createdAt: Date;
  disabledAt: Date | null;
  /** Devices their keys registered. */
  devices: number;
  /** How many Live flights they have saved: a count, never which. */
  flights: number;
}

/** The longest name a person may be given, as an invite's is cut. */
const MAX_NAME = 60;

/**
 * The people on a server (docs/api.md, "Members"), for its owner: who they
 * are, and removing a member. Removing one is for good: the user is
 * disabled (kept, as the record of who they were), their keys revoked,
 * their devices taken off with their Live Activities, their saved and
 * followed flights deleted (each leg polled on only if someone else has
 * it), and their invites and shares revoked, which takes the shares'
 * follows off too.
 */
@Injectable()
export class People {
  constructor(
    private readonly database: Database,
    private readonly apiKeys: ApiKeysService,
    private readonly trail: AuditTrail,
    private readonly invites: Invites,
    private readonly friends: Friends,
  ) {}

  /** Everyone, the owner first, then members as they joined; removed ones too. */
  async list(): Promise<Person[]> {
    const db = this.database.db;
    const rows = await db.select().from(users).orderBy(asc(users.createdAt));
    const keys = await db.select().from(apiKeyUsers);
    const counts = await deviceCountsOfKeys(
      db,
      keys.map((key) => key.apiKeyId),
    );
    const saved = await liveSavedCounts(db);
    return rows
      .map((row) => ({
        ...row,
        devices: keys
          .filter((key) => key.userId === row.id)
          .reduce((sum, key) => sum + (counts.get(key.apiKeyId) ?? 0), 0),
        flights: saved.get(row.id) ?? 0,
      }))
      .toSorted((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'));
  }

  /**
   * The others on the server a flight can be shared with straight
   * (`people`, which a member may ask too): names only, not removed, the
   * caller left out, the owner first. Nor trials: they aren't people anyone
   * here knows, and a flight shared with one would be past its limit.
   */
  async others(userId: string): Promise<{ id: string; name: string }[]> {
    const rows = await this.database.db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(and(isNull(users.disabledAt), eq(users.trial, false)))
      .orderBy(asc(users.createdAt));
    return rows
      .filter((row) => row.id !== userId)
      .toSorted((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'))
      .map((row) => ({ id: row.id, name: row.name }));
  }

  /**
   * Renames a user, the owner too: what the People page, a friend's flight
   * and an invite's link call them. Trimmed and cut to 60 characters;
   * BAD_INPUT for an empty name. Null for no such user (or a removed one).
   */
  async rename(userId: string, name: string, byUserId: string): Promise<Person | null> {
    const given = name.trim().slice(0, MAX_NAME).trim();
    if (given === '') {
      throw badInput('A name can’t be empty.');
    }
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.disabledAt)));
    if (user === undefined) {
      return null;
    }
    await this.database.db.update(users).set({ name: given }).where(eq(users.id, userId));
    await this.trail.record({
      kind: 'user.renamed',
      summary: `${user.name} renamed ${given}`,
      detail: { userId, by: byUserId, from: user.name, to: given },
    });
    return (await this.list()).find((person) => person.id === userId) ?? null;
  }

  /** Removes a member (above); false for no such user, BAD_INPUT for the owner. */
  async remove(userId: string, byUserId: string): Promise<boolean> {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.disabledAt)));
    if (user === undefined) {
      return false;
    }
    if (user.role === 'owner') {
      throw badInput('The server’s owner can’t be removed.');
    }
    // Disabled first: their keys are refused from now (access/access.ts), even before they're revoked.
    await this.database.db
      .update(users)
      .set({ disabledAt: new Date() })
      .where(eq(users.id, userId));
    const keyIds = (
      await this.database.db
        .select({ id: apiKeyUsers.apiKeyId })
        .from(apiKeyUsers)
        .where(eq(apiKeyUsers.userId, userId))
    ).map((row) => row.id);
    for (const keyId of keyIds) {
      // A key already revoked (or gone) stays so.
      await this.apiKeys.revoke(keyId).catch(() => null);
    }
    const devices = await removeDevicesOfKeys(this.database.db, keyIds);
    const legs = await legsOfUser(this.database.db, userId);
    for (const leg of legs) {
      await this.friends.takeOff(leg, userId);
    }
    for (const id of await this.invites.openOf(userId)) {
      await this.friends.revoke(id, { userId: byUserId, owner: true });
    }
    await this.trail.record({
      kind: 'user.removed',
      summary: `${user.name} removed: ${String(keyIds.length)} key(s) revoked, ${String(devices)} device(s) and ${String(legs.length)} flight(s) taken off`,
      detail: { userId, by: byUserId, keyIds, devices, flights: legs.length },
    });
    return true;
  }

  /** Whose these keys are, for the paired devices list: key id → user id. */
  async usersOfKeys(keyIds: readonly string[]): Promise<Map<string, string>> {
    if (keyIds.length === 0) {
      return new Map();
    }
    const rows = await this.database.db
      .select()
      .from(apiKeyUsers)
      .where(inArray(apiKeyUsers.apiKeyId, [...keyIds]));
    return new Map(rows.map((row) => [row.apiKeyId, row.userId]));
  }
}
