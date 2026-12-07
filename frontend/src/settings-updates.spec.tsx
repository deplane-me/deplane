import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, operation } from '@/test/backend.ts';

// Settings › Server's Version and Updates rows, through the whole app (fetch
// stubbed, test/backend.ts), as serverInfo.updates says each case (the
// server asks GitHub; the page never does). server-pages.spec.tsx has a
// build of main, ahead of the latest release.

const V020 = { version: '0.2.0', url: 'https://github.com/deplane-me/deplane/releases/tag/v0.2.0' };

/** The backend, with ServerDetails answering a release 0.1.0 on Docker and these updates. */
function server(updates: unknown) {
  const stub = backend();
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) =>
    operation(asked.query) === 'ServerDetails'
      ? {
          data: {
            server: {
              image: '0.1.0',
              version: '0.1.0',
              runningAs: 'Docker',
              database: 'PGlite',
              openAccess: true,
            },
            serverInfo: { platform: 'docker', release: '0.1.0', updates },
          },
        }
      : fallback(asked);
  return stub;
}

function renderSettings(stub: ReturnType<typeof server>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: ['/settings'] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('Settings › Server’s version and updates', () => {
  it('links a release to its release page, and says a newer one is out with how to take it', async () => {
    renderSettings(server({ status: 'AVAILABLE', latest: V020, releasesBehind: 1, problem: null }));
    expect(await screen.findByText('1 release behind — 0.2.0 available')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '0.1.0' })).toHaveAttribute(
      'href',
      'https://github.com/deplane-me/deplane/releases/tag/v0.1.0',
    );
    expect(screen.getByRole('link', { name: 'What’s new in 0.2.0' })).toHaveAttribute(
      'href',
      V020.url,
    );
    expect(screen.getByText('docker compose pull && docker compose up -d')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How to upgrade' })).toHaveAttribute(
      'href',
      'https://github.com/deplane-me/deplane/blob/main/docs/server.md#upgrading',
    );
  });

  it('says it’s up to date', async () => {
    renderSettings(
      server({ status: 'UP_TO_DATE', latest: { ...V020, version: '0.1.0' }, problem: null }),
    );
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    expect(screen.queryByText('How to upgrade')).toBeNull();
  });

  it('says it couldn’t check, and why, when GitHub couldn’t be asked', async () => {
    renderSettings(server({ status: 'UNKNOWN', latest: null, problem: 'GitHub answered 502.' }));
    expect(await screen.findByText('Couldn’t check')).toBeInTheDocument();
    expect(screen.getByText('GitHub answered 502.')).toBeInTheDocument();
  });

  it('says the check is off', async () => {
    renderSettings(server({ status: 'OFF', latest: null, problem: null }));
    expect(await screen.findByText('Off')).toBeInTheDocument();
    expect(screen.getByText(/UPDATE_CHECK=off/u)).toBeInTheDocument();
  });
});
