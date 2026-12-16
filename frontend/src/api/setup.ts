import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';
import type { SetupStatus } from '@/model/setup.ts';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';

// Whether the server is set up (model/setup.ts): a Preview Server
// (serverInfo), a FlightAware key (flightAwareSettings, which a Preview
// Server refuses: it never has one), paired phones, real flights saved
// (setupStatus). The same in every data source, so it always asks live. It
// reads three topics (usage for the key, phones, flights), and every change
// to any of them is an audit event, so it's keyed under `audit`: any change
// reads it again.

const SETUP = graphql(`
  query SetupStatus {
    serverInfo {
      previewOnly
    }
    setupStatus {
      phonesPaired
      liveFlights
    }
  }
`);

const KEY_SET = graphql(`
  query SetupKey {
    flightAwareSettings {
      keySet
    }
  }
`);

export const setupStatus = () =>
  queryOptions({
    queryKey: queryKey('audit', 'live', 'setup'),
    queryFn: async ({ signal }): Promise<SetupStatus> => {
      const { serverInfo, setupStatus: counts } = await request(SETUP, { signal });
      const { previewOnly } = serverInfo;
      const keySet =
        !previewOnly && (await request(KEY_SET, { signal })).flightAwareSettings.keySet;
      return { previewOnly, keySet, ...counts };
    },
    // The root route reads it before the first page (routes/__root.tsx): don't ask again at once.
    staleTime: 30_000,
  });
