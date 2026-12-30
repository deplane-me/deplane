import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { NOW, operation } from '@/test/backend.ts';
import { fresh, renderSetupApp as renderApp } from '@/test/setup-backend.tsx';

// Preview flights through the whole app (fetch stubbed, test/backend.ts):
// said once, in the sidebar's card; the toolbar's pill, the flights and the
// nav as they are for real flights; the Overview's card for the key, which
// goes to Settings › FlightAware, where the key field and the guide are
// (settings-guide.spec.tsx).

const sidebar = () => screen.findByRole('navigation', { name: 'Deplane Server' });

describe('preview flights, said once', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says preview in the sidebar’s card only, with a link to the key', async () => {
    renderApp('/', fresh);
    const card = await within(await sidebar()).findByRole('region', { name: 'Preview flights' });
    expect(card).toHaveTextContent(
      'Made up, so you can look around. Add a FlightAware key for real ones.',
    );
    expect(within(card).getByRole('link', { name: 'Add a FlightAware key' })).toHaveAttribute(
      'href',
      '/settings#flightaware',
    );
    // The status box stays above it; no badges, no tags, the pill as it is.
    expect(
      await within(await sidebar()).findByRole('link', { name: /^Deplane Server,/u }),
    ).toBeInTheDocument();
    expect(within(await sidebar()).getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(
      await within(await sidebar()).findByRole('link', { name: 'Phones 2' }),
    ).toBeInTheDocument();
    expect(within(await sidebar()).getByText('Open on your network')).toBeInTheDocument();
    expect(screen.queryByText(/^PREVIEW$/iu)).toBeNull();
    expect(screen.queryByText('Preview', { exact: true })).toBeNull();
  });

  it('leads the Overview with a card for the key, and nothing of the key’s own', async () => {
    renderApp('/', fresh);
    const card = await screen.findByRole('region', {
      name: 'Add a FlightAware key for real flights',
    });
    expect(card).toHaveTextContent('Until then, flights are Preview flights: made up, and free.');
    expect(within(card).getByRole('link', { name: 'Add a Key' })).toHaveAttribute(
      'href',
      '/settings#flightaware',
    );
    // The key field, the guide and the steps are Settings’ alone.
    expect(screen.queryByLabelText(/AeroAPI key/u)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show the guide' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Set up' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /steps? to track real flights/u })).toBeNull();
    // The usual Overview under it, on the preview flights.
    const cards = screen.getByRole('region', { name: 'At a glance' });
    expect(within(cards).getByText('Made up')).toBeInTheDocument();
    expect(within(cards).getByText('No key yet · $0')).toBeInTheDocument();
    expect(within(cards).getByText('Pair one on Phones')).toBeInTheDocument();
    expect(await screen.findAllByText('Tracked flights')).not.toHaveLength(0);
  });

  it('once the key is in, leads with the phone’s step, the key done in a line whose Change goes to Settings', async () => {
    renderApp('/', { ...fresh, keySet: true });
    expect(
      await screen.findByRole('heading', { name: 'Real flights are on. One more step' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'FlightAware key saved' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change' })).toHaveAttribute(
      'href',
      '/settings#flightaware',
    );
    expect(screen.queryByLabelText(/AeroAPI key/u)).toBeNull();
  });

  it('pairs the iPhone in step 2 by QR code, or by Open in Deplane beside Copy Link', async () => {
    renderApp('/', { ...fresh, keySet: true });
    const open = await screen.findByRole('link', { name: 'Open in Deplane' });
    expect(open).toHaveAttribute('href', 'deplane://pair?code=K7QM-3XPD-9T4B');
    const qr = screen.getByTitle('Pairing QR code');
    expect(qr.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeInTheDocument();
    expect(screen.queryByText('On this iPhone? Tap to connect.')).toBeNull();
  });

  it('on a phone-sized screen, puts step 2’s Open in Deplane first, above the QR code', async () => {
    // jsdom has no matchMedia: a stand-in with what the hook reads.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 640px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderApp('/', { ...fresh, keySet: true });
    const open = await screen.findByRole('link', { name: 'Open in Deplane' });
    expect(open.getAttribute('href')).toMatch(/^deplane:\/\/pair\?/u);
    expect(screen.getByText('On this iPhone? Tap to connect.')).toBeInTheDocument();
    const qr = screen.getByTitle('Pairing QR code');
    expect(open.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeInTheDocument();
  });

  it('turns the card red when the key goes with real flights saved', async () => {
    renderApp('/', { ...fresh, phonesPaired: 1, liveFlights: 2 });
    const card = await within(await sidebar()).findByRole('region', { name: 'No FlightAware key' });
    expect(card).toHaveClass('border-red/45');
    expect(card).toHaveTextContent('Your real flights stopped updating. Add a key.');
    expect(within(card).getByRole('link', { name: 'Add a key' })).toHaveAttribute(
      'href',
      '/settings#flightaware',
    );
  });

  it('leads the Overview with the key’s card again once the key is removed, above the real flights, until a key is saved', async () => {
    const setup = { ...fresh, phonesPaired: 1, liveFlights: 2 };
    const { router } = renderApp('/', setup);
    const card = await screen.findByRole('region', {
      name: 'Add a FlightAware key to start real flights again',
    });
    expect(card).toHaveTextContent(
      'Your 2 real flights stopped updating, and pick up where they left off once there’s a key.',
    );
    // No key field here: the card goes to Settings'.
    expect(screen.queryByLabelText(/AeroAPI key/u)).toBeNull();
    // The real flights stay, below.
    expect(await screen.findAllByText('Tracked flights')).not.toHaveLength(0);

    fireEvent.click(within(card).getByRole('link', { name: 'Add a Key' }));
    const field = await screen.findByLabelText(/^AeroAPI key/u);
    fireEvent.change(field, { target: { value: 'a-new-key-of-sixteen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Key' }));
    await waitFor(() => {
      expect(setup.keySet).toBe(true);
    });
    await router.navigate({ to: '/' });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /FlightAware key/u })).toBeNull();
    });
  });

  it('calls a Preview Server all normal, says what it is in the card, and invites a phone', async () => {
    renderApp('/', { ...fresh, previewOnly: true, phonesPaired: 41 });
    const card = await within(await sidebar()).findByRole('region', { name: 'Preview Server' });
    expect(card).toHaveClass('border-amber/45');
    expect(within(card).queryByRole('link')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'All normal' })).toBeInTheDocument();
    expect(screen.getByText('This server never uses FlightAware')).toBeInTheDocument();
    const invite = screen.getByRole('region', { name: 'Try it on your iPhone' });
    expect(within(invite).queryByRole('button', { name: 'Run Your Own' })).toBeNull();
    expect(within(await sidebar()).getByRole('link', { name: 'Phones 41' })).toBeInTheDocument();
    expect(within(await sidebar()).queryByRole('link', { name: 'Spend' })).toBeNull();
  });

  it('on a Preview Server, offers the app, which opens there by itself, and never makes a pairing link', async () => {
    const { stub, router } = renderApp('/', { ...fresh, previewOnly: true, phonesPaired: 41 });
    const invite = await screen.findByRole('region', { name: 'Try it on your iPhone' });
    expect(invite).toHaveTextContent(
      'Deplane opens on this demo by itself the first time you launch it.',
    );
    // The App Store's link; no pairing, no Open in Deplane.
    expect(
      within(invite).getByRole('link', { name: 'Get Deplane on the App Store' }),
    ).toHaveAttribute('href', 'https://apps.apple.com/app/deplane/id6843504940');
    expect(within(invite).queryByRole('button', { name: 'Show Pairing Link' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open in Deplane' })).toBeNull();

    // Phones says the same in place of making a link, and counts the phones.
    await router.navigate({ to: '/phones' });
    const phones = await screen.findByRole('region', { name: 'Try it on your iPhone' });
    expect(phones).toHaveTextContent(
      'Deplane opens on this demo by itself the first time you launch it.',
    );
    expect(screen.queryByRole('button', { name: 'Make a Pairing Link' })).toBeNull();
    expect(await screen.findByRole('region', { name: 'Paired phones' })).toHaveTextContent('41');
    expect(stub.asked.map((each) => operation(each.query))).not.toContain('CreatePairing');
  });
});
