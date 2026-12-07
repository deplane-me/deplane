import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { NOW } from '@/test/backend.ts';
import { fresh, renderSetupApp as renderApp } from '@/test/setup-backend.tsx';

// Settings › FlightAware with no key, through the whole app (fetch stubbed,
// test/setup-backend.tsx): the one place a key is added. The Overview's card
// and the sidebar's link come here, the key field focused, and how to get a
// key (the website's guide) is under the field, folded.

const sidebar = () => screen.findByRole('navigation', { name: 'Deplane Server' });

describe('Settings › FlightAware, where a key is added', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('goes from the card to Settings › FlightAware, the key field focused, the guide under it', async () => {
    const { router } = renderApp('/', fresh);
    fireEvent.click(await screen.findByRole('link', { name: 'Add a Key' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings');
    });
    expect(router.state.location.hash).toBe('flightaware');
    const field = await screen.findByLabelText(/^AeroAPI key/u);
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    const group = screen.getByRole('region', { name: 'FlightAware' });
    expect(group).toHaveAttribute('id', 'flightaware');
    // The guide is the website's (guide.json), its title and summary on the folded line.
    const show = await within(group).findByRole('button', { name: 'Show the guide' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    expect(within(group).getByText(/about 10 minutes\.$/u)).toHaveTextContent(
      /^Get a FlightAware key: Real flight data comes from FlightAware's AeroAPI/u,
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://deplane.me/flightaware/guide.json',
      expect.objectContaining({ credentials: 'omit' }),
    );
    expect(screen.queryByRole('heading', { name: /Create a FlightAware account/u })).toBeNull();
    fireEvent.click(show);
    expect(within(group).getByRole('button', { name: 'Hide the guide' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(
      within(group).getByRole('heading', { name: /Create a FlightAware account/u }),
    ).toBeInTheDocument();
    // Each step links to FlightAware's page for it, in a new tab.
    expect(within(group).getByRole('link', { name: /Open sign-up/u })).toHaveAttribute(
      'href',
      'https://www.flightaware.com/account/join/',
    );
    expect(within(group).getByRole('link', { name: /Open API Keys/u })).toHaveAttribute(
      'target',
      '_blank',
    );
    // The screenshots are the website's, by their absolute URLs; until one
    // loads (or when it doesn't), its dashed box, never a broken image.
    expect(within(group).getByAltText("FlightAware's sign-up form")).toHaveAttribute(
      'src',
      'https://deplane.me/flightaware/1-account.png',
    );
    expect(within(group).getByText("FlightAware's sign-up form")).toBeVisible();
    // Its notes, what the Personal plan includes free, and the whole page on the website.
    expect(
      within(group).getByText('Without a key, Deplane shows made-up Preview flights, free.'),
    ).toBeVisible();
    expect(within(group).getByText(/includes \$5 of free use every month/u)).toBeVisible();
    expect(within(group).getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
  });

  it('says one line in Settings and links the website’s guide when it can’t be read (offline)', async () => {
    renderApp('/settings', fresh, { guideOffline: true });
    expect(
      await screen.findByText(
        'A FlightAware key gives you real flights: about 10 minutes on FlightAware’s site.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        'https://deplane.me/flightaware/guide.json',
        expect.anything(),
      );
    });
    // Nothing to unfold, and no steps of the app's own.
    expect(screen.queryByRole('button', { name: 'Show the guide' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Create a FlightAware account/u })).toBeNull();
  });

  it('keeps Settings’ guide folded too, with “Not set” in grey', async () => {
    renderApp('/settings', fresh);
    expect(await screen.findByText('Not set')).toHaveClass('text-dim');
    expect(await screen.findByRole('button', { name: 'Show the guide' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    // On Settings the card's link is to the field right here.
    const card = within(await sidebar()).getByRole('region', { name: 'Preview flights' });
    expect(within(card).getByRole('link', { name: 'Add a FlightAware key' })).toHaveAttribute(
      'href',
      '/settings#flightaware',
    );
  });
});
