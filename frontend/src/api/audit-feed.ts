import { queryOptions, useQuery } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';
import type { Mode } from './mode.ts';
import { useCanManageServer } from './viewer.ts';

// The Activity page's feed: the audit trail's latest events of the kinds
// it has words for (model/feed.ts), in the page's data source. The `audit` topic:
// every event recorded reads it again.

const FEED = graphql(`
  query AuditFeed($limit: Int!, $kinds: [String!]!) {
    latestAuditEvents(limit: $limit, kinds: $kinds) {
      id
      at
      kind
      flightId
      deviceId
      summary
      detail
    }
  }
`);

/** The latest `limit` events of these kinds, newest first. */
const auditFeed = (mode: Mode, kinds: readonly string[], limit = 150) =>
  queryOptions({
    queryKey: queryKey('audit', mode, 'feed', kinds.join(','), limit),
    queryFn: async ({ signal }) =>
      (await request(FEED, { mode, signal, variables: { limit, kinds: [...kinds] } }))
        .latestAuditEvents,
  });

/** The feed, asked only where this browser may manage the server (a Preview Server refuses it). */
export const useAuditFeed = (mode: Mode, kinds: readonly string[]) =>
  useQuery({ ...auditFeed(mode, kinds), enabled: useCanManageServer() === true });
