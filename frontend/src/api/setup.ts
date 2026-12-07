import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';

// Whether the server is set up (model/setup.ts): a Preview Server, a
// FlightAware key, paired phones, real flights saved. The same in every
// data source, so it always asks live. It reads three topics (usage for the key,
// phones, flights), and every change to any of them is an audit event, so
// it's keyed under `audit`: any change reads it again.

const SETUP = graphql(`
  query SetupStatus {
    setupStatus {
      previewOnly
      keySet
      phonesPaired
      liveFlights
    }
  }
`);

export const setupStatus = () =>
  queryOptions({
    queryKey: queryKey('audit', 'live', 'setup'),
    queryFn: async ({ signal }) => (await request(SETUP, { signal })).setupStatus,
    // The root route reads it before the first page (routes/__root.tsx): don't ask again at once.
    staleTime: 30_000,
  });
