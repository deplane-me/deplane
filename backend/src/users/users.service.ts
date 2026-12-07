import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import { apiKeyUsers, users } from './users.table.js';

export type Role = 'owner' | 'member';

/** A user as a request knows them (access/access.ts's Caller). */
export interface UserRef {
  id: string;
  role: Role;
  /** When the owner removed them: their keys are refused. */
  disabledAt: Date | null;
}

const roleOf = (role: string): Role => (role === 'member' ? 'member' : 'owner');

/**
 * Who a key is (docs/DESIGN.md, "Users"): its row in api_key_users, else the
 * owner. A request with no key (OPEN_ACCESS, a Preview Server's sandbox) is
 * the owner's too.
 */
@Injectable()
export class Users {
  // The owner never changes: the migration made it (0019_users.sql).
  private owner: Promise<UserRef> | undefined;

  constructor(private readonly database: Database) {}

  /** The server's owner. */
  ownerOf(): Promise<UserRef> {
    this.owner ??= this.findOwner().catch((error: unknown) => {
      this.owner = undefined;
      throw error;
    });
    return this.owner;
  }

  private async findOwner(): Promise<UserRef> {
    const [row] = await this.database.db
      .select({ id: users.id, role: users.role, disabledAt: users.disabledAt })
      .from(users)
      .where(eq(users.role, 'owner'));
    if (row === undefined) {
      throw new Error('The server has no owner: its migrations have not run.');
    }
    return { ...row, role: 'owner' };
  }

  /** A user's name, for viewer (graphql/pairing.resolver.ts). */
  async nameOf(userId: string): Promise<string> {
    const [row] = await this.database.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId));
    return row?.name ?? '';
  }

  /** Whose an API key is: its user, or the owner for a key with none. */
  async ofKey(apiKeyId: string): Promise<UserRef> {
    const [row] = await this.database.db
      .select({ id: users.id, role: users.role, disabledAt: users.disabledAt })
      .from(apiKeyUsers)
      .innerJoin(users, eq(users.id, apiKeyUsers.userId))
      .where(eq(apiKeyUsers.apiKeyId, apiKeyId));
    return row === undefined ? this.ownerOf() : { ...row, role: roleOf(row.role) };
  }
}
