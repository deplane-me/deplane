import { Injectable } from '@nestjs/common';

import { apiKeys } from '../core/api-keys/api-keys.table.js';
import { displayPrefix, generateKey, hashKey } from '../core/api-keys/index.js';
import { Database } from '../core/database/index.js';
import { apiKeyUsers, users } from './users.table.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/** A key just made: the key itself, shown only now. */
export interface MadeKey {
  key: string;
  keyId: string;
}

/**
 * A member's keys (docs/DESIGN.md, "Users"): the key and the row saying
 * whose it is in one transaction, so a member's key is never, even for a
 * moment, a key with no user (which would be the owner's). The key is made
 * as core/api-keys' ApiKeysService makes one (its own helpers:
 * stored hashed, shown once); the owner's keys still come from there.
 */
@Injectable()
export class UserKeys {
  constructor(private readonly database: Database) {}

  /** A new member user, in the transaction; with `trial`, one who started a trial, then (trial/trials.service.ts). */
  async newMember(tx: Tx, name: string, trial?: { trial: true; createdAt: Date }): Promise<string> {
    const [row] = await tx
      .insert(users)
      .values({ name, role: 'member', ...trial })
      .returning({ id: users.id });
    if (row === undefined) {
      throw new Error('The user was not stored');
    }
    return row.id;
  }

  /** A key with the flights scope for `userId`, in the transaction. */
  async newKey(tx: Tx, userId: string, name: string): Promise<MadeKey> {
    const key = generateKey();
    const [row] = await tx
      .insert(apiKeys)
      .values({ name, prefix: displayPrefix(key), hash: hashKey(key), scopes: ['flights'] })
      .returning({ id: apiKeys.id });
    if (row === undefined) {
      throw new Error('The key was not stored');
    }
    await tx.insert(apiKeyUsers).values({ apiKeyId: row.id, userId });
    return { key, keyId: row.id };
  }

  /** A new member and a key for them, in one transaction. */
  member(name: string, keyName: string): Promise<MadeKey & { userId: string }> {
    return this.database.db.transaction(async (tx) => {
      const userId = await this.newMember(tx, name);
      return { userId, ...(await this.newKey(tx, userId, keyName)) };
    });
  }
}
