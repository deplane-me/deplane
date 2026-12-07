import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { backend, operation } from '@/test/backend.ts';

// Settings › Diagnostics, through the whole app (fetch stubbed,
// test/backend.ts): whether the server sends traces, logs and metrics to an
// OpenTelemetry backend, and where, as its `telemetry` field says.

/** The backend, with `telemetry` answering this. */
function server(telemetry: unknown) {
  const stub = backend();
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) =>
    operation(asked.query) === 'Telemetry' ? { data: { telemetry } } : fallback(asked);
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

describe('Settings › Diagnostics', () => {
  it('says where the server sends its traces and logs', async () => {
    renderSettings(
      server({
        enabled: true,
        traces: 'otel-collector:4318',
        logs: 'otel-collector:4318',
        metrics: null,
      }),
    );
    const diagnostics = await screen.findByRole('region', { name: 'Diagnostics' });
    expect(
      await within(diagnostics).findByText('Sending traces and logs to otel-collector:4318'),
    ).toBeInTheDocument();
  });

  it('says Off when it sends nothing', async () => {
    renderSettings(server({ enabled: false, traces: null, logs: null, metrics: null }));
    const diagnostics = await screen.findByRole('region', { name: 'Diagnostics' });
    expect(await within(diagnostics).findByText('Off')).toBeInTheDocument();
  });
});
