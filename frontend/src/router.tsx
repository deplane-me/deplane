import { QueryClient } from '@tanstack/react-query';
import { createRouter, type RouterHistory } from '@tanstack/react-router';

import { routeTree } from './routeTree.gen.ts';

// Tests pass a memory history; the app uses the browser's.
export function makeRouter(queryClient = new QueryClient(), history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: 'intent',
    // TanStack Query is the cache: the router doesn't keep its own.
    defaultPreloadStaleTime: 0,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
  interface StaticDataRouteOption {
    /** The page's title, in the toolbar and the tab (components/shell/app-shell.tsx). */
    title?: string;
  }
}
