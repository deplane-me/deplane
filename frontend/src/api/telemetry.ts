import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';

// What the server sends to an OpenTelemetry backend (docs/telemetry.md), as
// its environment set it when it started: no topic changes it.

const TELEMETRY = graphql(`
  query Telemetry {
    telemetry {
      enabled
      traces
      logs
      metrics
    }
  }
`);

/** Where the server's traces, logs and metrics go, if anywhere. */
export const telemetryStatus = () =>
  queryOptions({
    queryKey: queryKey('server', 'live', 'telemetry'),
    queryFn: async ({ signal }) => (await request(TELEMETRY, { signal })).telemetry,
  });
