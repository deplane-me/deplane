import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';

import type { SetupStatus } from '@/model/setup.ts';
import { makeRouter } from '@/router.tsx';

import { backend, operation } from './backend.ts';

// The whole app on a server being set up (setup.spec.tsx,
// settings-guide.spec.tsx): test/backend.ts, with setupStatus as `setup` says,
// and saving a key setting it.

/** A server with nothing set up. */
export const fresh: SetupStatus = {
  previewOnly: false,
  keySet: false,
  phonesPaired: 0,
  liveFlights: 0,
};

export function renderSetupApp(path: string, setup: SetupStatus, { guideOffline = false } = {}) {
  const stub = backend();
  stub.guideOffline = guideOffline;
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) => {
    const name = operation(asked.query);
    if (name === 'SetupStatus') {
      const { previewOnly, phonesPaired, liveFlights } = setup;
      return { data: { serverInfo: { previewOnly }, setupStatus: { phonesPaired, liveFlights } } };
    }
    if (name === 'SetupKey') {
      return { data: { flightAwareSettings: { keySet: setup.keySet } } };
    }
    // Saving a key, as the backend does: setupStatus says so from then on.
    if (name === 'SetFlightAwareKey') {
      setup.keySet = true;
      return { data: { setFlightAwareKey: { keyHint: '…8Q2c' } } };
    }
    if (name === 'FlightAwareSettings') {
      return {
        data: {
          flightAwareSettings: {
            keySet: setup.keySet,
            keyHint: null,
            keySource: null,
            environmentKeySet: false,
          },
          serverInfo: { flightData: { madeUp: true } },
        },
      };
    }
    return fallback(asked);
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { stub, router };
}
