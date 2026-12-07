import { Test } from '@nestjs/testing';

import { AppModule } from '../src/app.module.js';
import { useApiPrefix } from '../src/app.setup.js';
import { openApiDocument } from '../src/openapi.js';

// openapi.json is the API contract, committed so a change to it shows in the
// pull request's diff, and so CI can compare it with the base branch's
// (oasdiff, in ci.yml) and fail on a breaking change. Regenerate it after
// changing the API with `npx vitest run test/openapi.spec.ts -u`.
describe('openapi.json', () => {
  it('is what the controllers and their schemas describe', async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = module.createNestApplication({ logger: false });
    useApiPrefix(app);
    const document = JSON.stringify(openApiDocument(app), null, 2);
    await app.close();
    await expect(`${document}\n`).toMatchFileSnapshot('../openapi.json');
  });
});
