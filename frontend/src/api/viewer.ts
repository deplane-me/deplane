import { type QueryClient, queryOptions, useQuery } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';
import { setupStatus } from './setup.ts';

// Who's asking, and whether they may manage this server (backend's
// viewer.canManageServer): false on a Preview Server (PREVIEW_ONLY), where
// every admin field (server, usage, the audit trail, the paired devices)
// answers FORBIDDEN, and for a member (role MEMBER: a friend the owner
// invited), who gets FORBIDDEN for everything but their own flights and
// devices, setupStatus included (docs/api.md, "Users"). The same in every
// data source, so it always asks live.

const VIEWER = graphql(`
  query Viewer {
    viewer {
      id
      userId
      name
      role
      canManageServer
    }
  }
`);

/** The viewer (no topic: refetched on reconnect). */
const viewer = () =>
  queryOptions({
    queryKey: queryKey('server', 'live', 'viewer'),
    queryFn: async ({ signal }) => (await request(VIEWER, { signal })).viewer,
    // The root route reads it before the first page (routes/__root.tsx): don't ask again at once.
    staleTime: 30_000,
  });

/**
 * What the root route reads before the first page (routes/__root.tsx): the
 * viewer, whether the admin parts show, then the setup, which picks the data
 * source, unless the viewer is a member, who'd be refused it. Neither
 * failing stops the page.
 */
export async function readBeforeFirstPage(queryClient: QueryClient) {
  const who = await queryClient.query(viewer()).catch(() => null);
  if (who?.role === 'MEMBER') {
    return;
  }
  await queryClient.query(setupStatus()).catch(() => null);
}

/**
 * Whether this browser may manage the server, so the admin parts (the
 * build, the spend, the activity, the people) show and their queries are
 * sent: true or false once the server said, undefined until then. A server
 * that couldn't say is managed as before.
 */
export function useCanManageServer(): boolean | undefined {
  const answer = useQuery(viewer());
  return answer.data?.canManageServer ?? (answer.isError ? true : undefined);
}

/**
 * Whether the viewer is a member (a friend the owner invited): their own
 * flights only, and nothing of the server's, not even its setup. False
 * until the server said.
 */
export const useIsMember = (): boolean => useQuery(viewer()).data?.role === 'MEMBER';

/** The viewer's name, as the owner gave it; undefined until it's read. */
export const useViewerName = (): string | undefined => useQuery(viewer()).data?.name;
