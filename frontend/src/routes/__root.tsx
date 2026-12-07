import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Link, retainSearchParams } from '@tanstack/react-router';

import { RootSearch } from '@/api/mode.ts';
import { useMode } from '@/api/use-mode.ts';
import { readBeforeFirstPage } from '@/api/viewer.ts';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { AppShell } from '@/components/shell/app-shell.tsx';
import { SignInGate } from '@/components/sign-in.tsx';
import { LiveProvider } from '@/live/live-provider.tsx';

// Every page: the shell (sidebar, toolbar, tab bar) around the route's own
// component, with the live updates for the data source `?mode=` names (zod, a
// Standard Schema validator: live when absent), kept on every link.
// With no `?mode=`, the data source is the setup's (api/use-mode.ts): setupStatus
// is read before the first page, so a server with no key opens on preview
// flights without asking live first (a server too old to say: live). So is
// the viewer, so the admin parts are shown or not from the first page.
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: RootSearch,
  search: { middlewares: [retainSearchParams(['mode'])] },
  loader: ({ context }) => readBeforeFirstPage(context.queryClient),
  component: Root,
  notFoundComponent: NotFound,
});

function Root() {
  const mode = useMode();
  // The Sign in page instead, when the server wants a key (api/auth.ts).
  return (
    <SignInGate>
      <LiveProvider mode={mode}>
        <AppShell />
      </LiveProvider>
    </SignInGate>
  );
}

function NotFound() {
  return (
    <Panel eyebrow="Not found">
      <EmptyState action={<Link to="/">Back to the Overview</Link>}>Nothing here.</EmptyState>
    </Panel>
  );
}
