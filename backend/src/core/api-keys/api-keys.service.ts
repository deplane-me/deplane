import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { Database } from '../database/database.js';
import { displayPrefix, generateKey, hashKey } from './api-key.js';
import { apiKeys } from './api-keys.table.js';
import type { ApiKey, CreateApiKey, CreatedApiKey, ScopeEnum } from './schemas.js';

/** The app's scope enum, as defineApiKeys provides it. */
export const API_KEY_SCOPES = Symbol('API_KEY_SCOPES');

type Row = typeof apiKeys.$inferSelect;

@Injectable()
export class ApiKeysService {
  private readonly scopeList: z.ZodArray<ScopeEnum>;

  constructor(
    private readonly database: Database,
    @Inject(API_KEY_SCOPES) scopes: ScopeEnum,
  ) {
    this.scopeList = z.array(scopes);
  }

  private toApiKey(row: Row): ApiKey {
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      scopes: this.scopeList.parse(row.scopes),
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt?.toISOString() ?? null,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
    };
  }

  async create(input: CreateApiKey): Promise<CreatedApiKey> {
    const key = generateKey();
    const [row] = await this.database.db
      .insert(apiKeys)
      .values({
        name: input.name,
        prefix: displayPrefix(key),
        hash: hashKey(key),
        scopes: this.scopeList.parse(input.scopes),
        expiresAt: input.expiresAt === undefined ? null : new Date(input.expiresAt),
      })
      .returning();
    return { key, apiKey: this.toApiKey(row) };
  }

  async list(): Promise<ApiKey[]> {
    const rows = await this.database.db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
    return rows.map((row) => this.toApiKey(row));
  }

  /** Stops the key working. Revoking a revoked key changes nothing. */
  async revoke(id: string): Promise<ApiKey> {
    const [revoked] = await this.database.db
      .update(apiKeys)
      .set({ revokedAt: sql`coalesce(${apiKeys.revokedAt}, now())` })
      .where(eq(apiKeys.id, id))
      .returning();
    if (revoked === undefined) {
      throw new NotFoundException(`No API key ${id}`);
    }
    return this.toApiKey(revoked);
  }

  /** The key's record if it's one of ours, unrevoked and unexpired. */
  async authenticate(key: string): Promise<ApiKey | undefined> {
    const db = this.database.db;
    const [row] = await db
      .select()
      .from(apiKeys)
      .where(
        and(
          eq(apiKeys.hash, hashKey(key)),
          isNull(apiKeys.revokedAt),
          or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, sql`now()`)),
        ),
      );
    if (row === undefined) {
      return undefined;
    }
    // When it was last used, to the minute: not a write per request.
    await db
      .update(apiKeys)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(apiKeys.id, row.id),
          or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, sql`now() - interval '1 minute'`)),
        ),
      );
    return this.toApiKey(row);
  }
}
