import { type DynamicModule, Module } from '@nestjs/common';
import { z } from 'zod';

import { DatabaseModule } from '../database/index.js';
import { ApiKeyAuth, ApiKeyGuard } from './api-key.guard.js';
import { apiKeysController } from './api-keys.controller.js';
import { API_KEY_SCOPES, ApiKeysService } from './api-keys.service.js';
import { apiKeySchemas, type ScopeEnum } from './schemas.js';

export { displayPrefix, generateKey, hashKey } from './api-key.js';
export { API_KEY_SECURITY } from './api-key.guard.js';
export { ApiKeysService } from './api-keys.service.js';
export { runApiKeysCli } from './cli.js';
export type { ApiKey } from './schemas.js';

// Its routes and providers come from defineApiKeys(), as a dynamic module.
@Module({})
class ApiKeysModule {}

export interface ApiKeysDefinition<S extends string> {
  /** The app's scopes, as the API documents them (component `Scope`). */
  ScopeSchema: ScopeEnum<S>;
  ApiKeySchema: ReturnType<typeof apiKeySchemas<S>>['ApiKeySchema'];
  CreateApiKeySchema: ReturnType<typeof apiKeySchemas<S>>['CreateApiKeySchema'];
  CreatedApiKeySchema: ReturnType<typeof apiKeySchemas<S>>['CreatedApiKeySchema'];
  /**
   * /api/api-keys, ApiKeysService and ApiKeyGuard. Import it in AppModule, and
   * in any module whose routes use @ApiKeyAuth.
   */
  ApiKeysModule: DynamicModule;
  /**
   * A route only for requests with a valid key that has every scope listed
   * (none: any valid key). No key, or a bad one, is a 401; a missing scope, a
   * 403.
   */
  ApiKeyAuth: (...scopes: S[]) => MethodDecorator & ClassDecorator;
}

/**
 * The app's API keys: its scopes (api-keys:manage among them, which managing
 * keys takes), and the module, schemas and decorator that go with them. In the
 * app's src/api-keys/api-key.ts:
 *
 *   export const { ScopeSchema, ApiKeysModule, ApiKeyAuth } = defineApiKeys(
 *     ['api-keys:manage', 'things:write'],
 *     'api-keys:manage: create, list and revoke keys · things:write: …',
 *   );
 *
 * The table is api-keys.table.ts, beside this (drizzle-kit finds it among the
 * other *.table.ts files), and its migration is drizzle/0000_api_keys.sql.
 */
export function defineApiKeys<const S extends readonly ['api-keys:manage', ...string[]]>(
  scopes: S,
  description: string,
): ApiKeysDefinition<S[number]> {
  const ScopeSchema: ScopeEnum<S[number]> = z
    .enum(scopes)
    .describe(description)
    .meta({ id: 'Scope' });
  const schemas = apiKeySchemas(ScopeSchema);
  const dynamic: DynamicModule = {
    module: ApiKeysModule,
    imports: [DatabaseModule],
    controllers: [apiKeysController(schemas)],
    providers: [{ provide: API_KEY_SCOPES, useValue: ScopeSchema }, ApiKeysService, ApiKeyGuard],
    exports: [API_KEY_SCOPES, ApiKeysService, ApiKeyGuard],
  };
  return {
    ScopeSchema,
    ...schemas,
    ApiKeysModule: dynamic,
    ApiKeyAuth: (...required: S[number][]) => ApiKeyAuth(...required),
  };
}
