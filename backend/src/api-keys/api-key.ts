import { defineApiKeys } from '../core/api-keys/index.js';

// The app's API keys (core/api-keys): what a key can be given, and the
// module, schemas and decorator that go with it. `flights` is the GraphQL
// API's (graphql/graphql.module.ts checks it) and GET /api/events'
// (events/events.controller.ts); api-keys:manage the REST routes that manage
// keys.
const apiKeys = defineApiKeys(
  ['api-keys:manage', 'flights'],
  'api-keys:manage: create, list and revoke keys · flights: the GraphQL API (POST /graphql), its change events (GET /api/events) and the AeroAPI mock (/api/aeroapi-mock)',
);

export const { ScopeSchema, ApiKeySchema, CreatedApiKeySchema, ApiKeysModule, ApiKeyAuth } =
  apiKeys;
