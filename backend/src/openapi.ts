import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import { API_KEY_SECURITY } from './core/api-keys/index.js';
import { ProblemSchema } from './core/problem.js';

// The OpenAPI document, built from the controllers and their zod schemas.
// test/openapi.spec.ts keeps openapi.json in step with it, and CI fails a
// pull request that changes it in a way that breaks clients (oasdiff).
export function openApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('deplane')
    .setVersion('1')
    // Routes with @ApiKeyAuth: `Authorization: Bearer sk_…`.
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'sk_…', description: 'An API key' },
      API_KEY_SECURITY,
    )
    .addGlobalResponse({
      status: 'default',
      description: 'An error, as RFC 9457 problem details',
      standardSchema: ProblemSchema,
    })
    .build();
  return SwaggerModule.createDocument(app, config);
}
