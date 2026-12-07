import { z } from 'zod';

/** What a key can be given: the app's own scope enum (defineApiKeys). */
export type ScopeEnum<S extends string = string> = z.ZodEnum<{ [K in S]: K }>;

/** The API's shapes for keys, around the app's scopes. */
export function apiKeySchemas<S extends string>(ScopeSchema: ScopeEnum<S>) {
  // A key as the API shows it: everything but its secret.
  const ApiKeySchema = z
    .object({
      id: z.uuid(),
      name: z.string(),
      prefix: z.string().describe("The key's first characters"),
      scopes: z.array(ScopeSchema),
      createdAt: z.iso.datetime({ offset: true }),
      expiresAt: z.iso.datetime({ offset: true }).nullable(),
      lastUsedAt: z.iso
        .datetime({ offset: true })
        .nullable()
        .describe('When it last authenticated a request, to the minute'),
      revokedAt: z.iso.datetime({ offset: true }).nullable(),
    })
    .meta({ id: 'ApiKey' });

  const CreateApiKeySchema = z
    .object({
      name: z.string().trim().min(1).max(100).describe('What the key is for, or who has it'),
      scopes: z.array(ScopeSchema).default([]),
      expiresAt: z.iso
        .datetime({ offset: true })
        .optional()
        .describe('When it stops working; never, if left out'),
    })
    .meta({ id: 'CreateApiKey' });

  const CreatedApiKeySchema = z
    .object({
      key: z.string().describe('The key: shown this once, and never again'),
      apiKey: ApiKeySchema,
    })
    .meta({ id: 'CreatedApiKey' });

  return { ApiKeySchema, CreateApiKeySchema, CreatedApiKeySchema };
}

/** A key as the API shows it, whatever the app's scopes. */
export interface ApiKey<S extends string = string> {
  id: string;
  name: string;
  prefix: string;
  scopes: S[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreateApiKey<S extends string = string> {
  name: string;
  scopes: S[];
  expiresAt?: string | undefined;
}

export interface CreatedApiKey<S extends string = string> {
  key: string;
  apiKey: ApiKey<S>;
}
