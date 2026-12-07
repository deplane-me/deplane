import { z } from 'zod';

import { defineApiKeys } from '../../../src/core/api-keys/index.js';
import { CoreEnvSchema } from '../../../src/core/env.js';

// The test app's own scopes and environment, declared as src/api-keys/api-key.ts
// and src/env.ts declare the app's.
export const { ScopeSchema, ApiKeysModule, ApiKeyAuth, CreatedApiKeySchema } = defineApiKeys(
  ['api-keys:manage', 'things:write'],
  'api-keys:manage: create, list and revoke keys · things:write: make things',
);

export const EnvSchema = CoreEnvSchema.extend({ THING_PREFIX: z.string().default('thing') });
