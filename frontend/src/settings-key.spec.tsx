import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { type Asked, backend, NOW, operation } from '@/test/backend.ts';

// Settings › FlightAware's key, removed, through the whole app (fetch
// stubbed, test/backend.ts): Remove Key says what follows, and removing it
// brings the setup back at once (the guide here, the Overview's steps, or
// with real flights saved the sidebar's reminder).

interface Key {
  keySet: boolean;
  keyHint: string | null;
  keySource: string | null;
  environmentKeySet: boolean;
}

function server(key: Key, liveFlights = 0) {
  const stub = backend();
  const answers: Record<string, (asked: Asked) => unknown> = {
    FlightAwareSettings: () => ({
      data: { flightAwareSettings: key, serverInfo: { flightData: { madeUp: false } } },
    }),
    SetupStatus: () => ({
      data: {
        setupStatus: { previewOnly: false, keySet: key.keySet, phonesPaired: 1, liveFlights },
      },
    }),
    // As the backend: back to the environment's key, if there is one, else none.
    SetFlightAwareKey: ({ variables }) => {
      if (variables?.['key'] === null) {
        Object.assign(
          key,
          key.environmentKeySet
            ? { keySource: 'environment', keyHint: '…0b5e' }
            : { keySet: false, keySource: null, keyHint: null },
        );
      }
      return { data: { setFlightAwareKey: { keyHint: key.keyHint } } };
    },
  };
  // backend()'s answer reads its own `self`, never `this`.
  // oxlint-disable-next-line typescript/unbound-method
  const fallback = stub.answer;
  stub.answer = (asked) => {
    const mine = answers[operation(asked.query)];
    if (mine === undefined) {
      return fallback(asked);
    }
    stub.asked.push(asked);
    return mine(asked);
  };
  return stub;
}

function renderApp(stub: ReturnType<typeof server>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(stub.fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: ['/settings'] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const saved = (environmentKeySet: boolean): Key => ({
  keySet: true,
  keyHint: '…8Q2c',
  keySource: 'saved',
  environmentKeySet,
});

/** Remove Key, then the dialog's Remove Key; the dialog, as it asked. */
async function removeKey() {
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Key' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Remove the FlightAware key?' });
  const said = dialog.textContent;
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Key' }));
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  return said;
}

describe('Settings’ Remove Key', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('isn’t offered for the environment’s key, and says where that one’s from', async () => {
    renderApp(
      server({ keySet: true, keyHint: '…0b5e', keySource: 'environment', environmentKeySet: true }),
    );
    const group = await screen.findByRole('region', { name: 'FlightAware' });
    expect(await within(group).findByText(/from the server’s environment/u)).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: 'Remove Key' })).toBeNull();
  });

  it('says real flights stop, removes the key, and the guide and the steps come back', async () => {
    const stub = server(saved(false));
    const router = renderApp(stub);
    const group = await screen.findByRole('region', { name: 'FlightAware' });
    expect(within(group).queryByRole('button', { name: 'Show the guide' })).toBeNull();
    expect(await removeKey()).toContain(
      'Your real flights stop updating, and the server falls back to made-up Preview flights until you add a key again.',
    );
    expect(
      stub.asked
        .filter((each) => operation(each.query) === 'SetFlightAwareKey')
        .map((each) => each.variables),
    ).toEqual([{ key: null }]);
    // At once: Settings' guide and "Not set", and the Overview leads with the steps again.
    expect(await within(group).findByRole('button', { name: 'Show the guide' })).toBeVisible();
    expect(within(group).getByText('Not set')).toBeInTheDocument();
    expect(within(group).getByText('Removed the key.')).toBeInTheDocument();
    await router.navigate({ to: '/' });
    expect(
      await screen.findByRole('heading', { name: 'Add your FlightAware key' }),
    ).toBeInTheDocument();
  });

  it('with real flights saved, brings the sidebar’s reminder at once', async () => {
    renderApp(server(saved(false), 2));
    await removeKey();
    const sidebar = screen.getByRole('navigation', { name: 'Deplane Server' });
    expect(
      await within(sidebar).findByRole('region', { name: 'No FlightAware key' }),
    ).toHaveTextContent('Your real flights stopped updating. Add a key.');
  });

  it('says it goes back to the environment’s key, when the server has one', async () => {
    renderApp(server(saved(true)));
    expect(await removeKey()).toContain(
      'The server goes back to the key in its environment (AEROAPI_KEY), and your flights carry on with that one.',
    );
    expect(await screen.findByText('Removed the key: back to the server’s own.')).toBeVisible();
    expect(await screen.findByLabelText('AeroAPI key')).toHaveAttribute(
      'placeholder',
      '•••••••• 0b5e',
    );
    expect(screen.queryByRole('button', { name: 'Remove Key' })).toBeNull();
  });
});
