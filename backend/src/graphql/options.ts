import type { ApolloDriverConfig } from '@nestjs/apollo';

import { Access } from '../access/access.js';
import { PreviewSeedService } from '../flights/preview-seed.service.js';
import { FlightStore } from '../flights/store.js';
import { ReferenceService } from '../reference/reference.service.js';
import { contextFactory } from './context.js';
import { formatError } from './errors.js';
import { queryLimits } from './limits.js';
import { DateTimeScalar, LocalDate, LocalDateScalar } from './scalars.js';
import { softErrors } from './soft-errors.js';

/** What apolloOptions is given, in order. */
export const APOLLO_INJECT = [Access, ReferenceService, FlightStore, PreviewSeedService];

/**
 * Apollo's settings: /graphql, the schema built from the code in memory
 * (schema.graphql is printed by its test), introspection on, no landing
 * page, queries limited in depth and size, errors in CONTRACT.md's codes.
 */
export function apolloOptions(
  access: Access,
  reference: ReferenceService,
  store: FlightStore,
  previewSeed: PreviewSeedService,
): ApolloDriverConfig {
  return {
    path: '/graphql',
    autoSchemaFile: true,
    sortSchema: false,
    introspection: true,
    playground: false,
    validationRules: [queryLimits()],
    plugins: [softErrors],
    formatError,
    // Instants as DateTime (to the second, UTC), and LocalDate.
    buildSchemaOptions: {
      scalarsMap: [
        { type: Date, scalar: DateTimeScalar },
        { type: LocalDate, scalar: LocalDateScalar },
      ],
    },
    context: contextFactory(access, reference, store, previewSeed),
  };
}
