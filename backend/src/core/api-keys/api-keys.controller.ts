import { Body, Controller, Delete, Get, HttpCode, Param, Post, type Type } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { z } from 'zod';

import { ApiKeyAuth, CurrentApiKey } from './api-key.guard.js';
import { ApiKeysService } from './api-keys.service.js';
import type { ApiKey, apiKeySchemas, CreatedApiKey } from './schemas.js';

/**
 * /api/api-keys, described with the app's own schemas (its scopes). Managing
 * keys takes a key with api-keys:manage. The first one comes from the command
 * line (runApiKeysCli), since there's no key yet to ask with.
 */
export function apiKeysController(schemas: ReturnType<typeof apiKeySchemas>): Type {
  const { ApiKeySchema, CreateApiKeySchema, CreatedApiKeySchema } = schemas;

  @Controller('api-keys')
  class ApiKeysController {
    constructor(private readonly apiKeys: ApiKeysService) {}

    @Get('me')
    @ApiKeyAuth()
    @ApiOkResponse({ description: 'The key making the request', standardSchema: ApiKeySchema })
    me(@CurrentApiKey() apiKey: ApiKey): ApiKey {
      return apiKey;
    }

    @Get()
    @ApiKeyAuth('api-keys:manage')
    @ApiOkResponse({
      description: 'Every key, newest first, revoked ones included',
      standardSchema: z.array(ApiKeySchema),
    })
    list(): Promise<ApiKey[]> {
      return this.apiKeys.list();
    }

    @Post()
    @ApiKeyAuth('api-keys:manage')
    @ApiCreatedResponse({
      description: 'The new key, shown this once',
      standardSchema: CreatedApiKeySchema,
    })
    create(
      @Body({ schema: CreateApiKeySchema }) input: z.infer<typeof CreateApiKeySchema>,
    ): Promise<CreatedApiKey> {
      return this.apiKeys.create(input);
    }

    @Delete(':id')
    @HttpCode(200)
    @ApiKeyAuth('api-keys:manage')
    @ApiOkResponse({ description: 'The key, revoked', standardSchema: ApiKeySchema })
    revoke(@Param('id', { schema: z.uuid() }) id: string): Promise<ApiKey> {
      return this.apiKeys.revoke(id);
    }
  }

  return ApiKeysController;
}
