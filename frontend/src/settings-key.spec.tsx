import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { makeRouter } from '@/router.tsx';
import { type Asked, backend, NOW, operation } from '@/test/backend.ts';

// Settings › FlightAware's key, saved and removed, through the whole app
// (fetch stubbed, test/backend.ts): a key saved is tested at once; Remove Key
// says what follows, and removing it brings the setup back at once (the
// guide here, the Overview's key card, with real flights saved the
// sidebar's card in red).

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
        serverInfo: { previewOnly: false },
        setupStatus: { phonesPaired: 1, liveFlights },
      },
    }),
    SetupKey: () => ({ data: { flightAwareSettings: { keySet: key.keySet } } }),
    // As the backend: back to the environment's key, if there is one, else none.
    SetFlightAwareKey: ({ variables }) => {
      if (variables?.['key'] === null) {
        Object.assign(
          key,
          key.environmentKeySet
            ? { keySource: 'ENVIRONMENT', keyHint: '…0b5e' }
            : { keySet: false, keySource: null, keyHint: null },
        );
      }
      if (typeof variables?.['key'] === 'string') {
        Object.assign(key, { keySet: true, keySource: 'SAVED', keyHint: '…teen' });
      }
      return { data: { setFlightAwareKey: { keyHint: key.keyHint } } };
    },
    TestFlightAwareKey: () => ({
      data: {
        testFlightAwareKey: {
          outcome: 'ACCEPTED',
          message: 'FlightAware accepted the key.',
          monthCostUsd: 1.42,
        },
      },
    }),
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
  keySource: 'SAVED',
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

const asked = (stub: ReturnType<typeof server>, name: string) =>
  stub.asked.filter((each) => operation(each.query) === name).map((each) => each.variables);

describe('Settings’ Save Key', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tests a key as it saves it, on FlightAware’s free call', async () => {
    const stub = server({
      keySet: false,
      keyHint: null,
      keySource: null,
      environmentKeySet: false,
    });
    renderApp(stub);
    const field = await screen.findByLabelText(/^AeroAPI key/u);
    fireEvent.change(field, { target: { value: 'a-new-key-of-sixteen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Key' }));
    expect(
      await screen.findByText('The key works. FlightAware says $1.42 used this month.'),
    ).toBeInTheDocument();
    expect(asked(stub, 'SetFlightAwareKey')).toEqual([{ key: 'a-new-key-of-sixteen' }]);
    expect(asked(stub, 'TestFlightAwareKey')).toEqual([{ key: null }]);
  });
});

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
      server({ keySet: true, keyHint: '…0b5e', keySource: 'ENVIRONMENT', environmentKeySet: true }),
    );
    const group = await screen.findByRole('region', { name: 'FlightAware' });
    expect(await within(group).findByText(/from the server’s environment/u)).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: 'Remove Key' })).toBeNull();
  });

  it('says real flights stop, removes the key, and the guide and the Overview’s key card come back', async () => {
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
    // At once: Settings' guide and "Not set", and the Overview leads with the key's card again.
    expect(await within(group).findByRole('button', { name: 'Show the guide' })).toBeVisible();
    expect(within(group).getByText('Not set')).toBeInTheDocument();
    expect(within(group).getByText('Removed the key.')).toBeInTheDocument();
    await router.navigate({ to: '/' });
    expect(
      await screen.findByRole('heading', { name: 'Add a FlightAware key for real flights' }),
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
