import type { Request, Response } from 'express';
import { GraphQLError } from 'graphql';

import type { Access, Caller } from '../access/access.js';
import { AccessRefused } from '../access/refused.js';
import { MODE_HEADER, dataSourceFrom } from '../data-source.js';
import { FlightsError } from '../errors.js';
import type { PreviewSeedService } from '../flights/preview-seed.service.js';
import type { FlightStore } from '../flights/store.js';
import type { ReferenceService } from '../reference/reference.service.js';
import { createLoaders, type GraphqlContext } from './loaders.js';

// A key without the scope is a 401 here too, as CONTRACT.md has it (REST's
// guard answers 403).
const unauthenticated = (message: string) =>
  new GraphQLError(message, {
    // Apollo answers an error thrown while building the context with this
    // status and header: a missing or wrong key is a 401, as CONTRACT.md says.
    extensions: {
      code: 'UNAUTHENTICATED',
      http: { status: 401, headers: new Map([['WWW-Authenticate', 'Bearer']]) },
    },
  });

/** A FlightsError while building the context: BAD_INPUT a 400, RATE_LIMITED a 429. */
const refused = (error: FlightsError) =>
  new GraphQLError(error.message, {
    extensions: { code: error.code, http: { status: error.code === 'RATE_LIMITED' ? 429 : 400 } },
  });

/** The data source X-Flights-Mode names, or a 400 BAD_INPUT saying what it can be. */
function dataSourceOf(req: Request) {
  try {
    return dataSourceFrom(req.headers[MODE_HEADER]);
  } catch (error) {
    const message = error instanceof FlightsError ? error.message : String(error);
    throw new GraphQLError(message, { extensions: { code: 'BAD_INPUT', http: { status: 400 } } });
  }
}

/** Who's asking (access/access.ts), as GraphQL answers a refusal. */
async function callerOf(access: Access, req: Request): Promise<Caller> {
  try {
    return await access.check(req);
  } catch (error) {
    if (error instanceof AccessRefused) {
      throw unauthenticated(error.message);
    }
    throw error instanceof FlightsError ? refused(error) : error;
  }
}

/**
 * Each request's context: who's asking checked first (access/access.ts: a key
 * with the flights scope, `Authorization: Bearer sk_…`, the same key for
 * either data source; or no key, with OPEN_ACCESS=on, or with
 * X-Deplane-Device on a Preview Server); then its data source
 * (`X-Flights-Mode: preview`, else live; a sandbox's own whatever it asks),
 * a preview data source seeded for today if it isn't yet; then a fresh set of
 * loaders in that data source.
 */
export function contextFactory(
  access: Access,
  reference: ReferenceService,
  store: FlightStore,
  previewSeed: PreviewSeedService,
) {
  return async ({ req, res }: { req: Request; res: Response }) => {
    const caller = await callerOf(access, req);
    // On a Preview Server, the preview whatever was asked (preview/preview.ts).
    const dataSource = access.dataSourceFor(caller, () => dataSourceOf(req));
    await previewSeed.ensure(dataSource, caller.userId);
    const context: GraphqlContext & { req: Request; res: Response } = {
      req,
      res,
      apiKeyId: caller.apiKeyId,
      previewDevice: caller.previewDevice,
      userId: caller.userId,
      role: caller.role,
      trial: caller.trial,
      dataSource,
      loaders: createLoaders(dataSource, caller.userId, reference, store),
      softErrors: [],
    };
    return context;
  };
}
