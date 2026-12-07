import { type SetupStatus, setupVerdict, setupView, shownMode } from './setup.ts';

// When the Overview leads with the key's card, the phone's step, a reminder,
// or a Preview Server's own; what the sidebar's status card says (the one place preview
// is said, and when it turns red); the data source shown; the verdict.

const fresh: SetupStatus = { previewOnly: false, keySet: false, phonesPaired: 0, liveFlights: 0 };
const status = (changes: Partial<SetupStatus>): SetupStatus => ({ ...fresh, ...changes });

describe('setting the server up', () => {
  it('leads a fresh server with the key’s card, on preview flights, said once in the sidebar’s card', () => {
    expect(setupView(fresh)).toEqual({
      previewServer: false,
      defaultMode: 'preview',
      lead: 'key',
      stepsLeft: 2,
      keyDone: false,
      phoneDone: false,
      card: {
        tone: 'late',
        title: 'Preview flights',
        text: 'Made up, so you can look around. ',
        link: { words: 'Add a FlightAware key', after: ' for real ones.' },
      },
    });
  });

  it('leads with the phone’s step once the key is saved, live, with the sidebar’s usual status', () => {
    const view = setupView(status({ keySet: true }));
    expect(view).toMatchObject({ defaultMode: 'live', lead: 'steps', stepsLeft: 1, keyDone: true });
    expect(view.card).toBeUndefined();
  });

  it('keeps the key’s card when a phone is paired first, still on preview flights', () => {
    const view = setupView(status({ phonesPaired: 1 }));
    expect(view).toMatchObject({ lead: 'key', stepsLeft: 1, defaultMode: 'preview' });
    expect(view.card?.title).toBe('Preview flights');
  });

  it('shows the usual Overview once both are done', () => {
    const view = setupView(status({ keySet: true, phonesPaired: 2, liveFlights: 3 }));
    expect(view).toMatchObject({ lead: 'usual', stepsLeft: 0 });
    expect(view.card).toBeUndefined();
  });

  it('reminds in one line, not the steps, when a server with real flights loses its phone', () => {
    const view = setupView(status({ keySet: true, liveFlights: 2 }));
    expect(view).toMatchObject({ lead: 'reminder', stepsLeft: 1, phoneDone: false });
    expect(view.card).toBeUndefined();
  });

  it('leads with the key’s card again, turns the sidebar’s card red and stays live when the key goes with real flights saved', () => {
    const view = setupView(status({ phonesPaired: 1, liveFlights: 2 }));
    expect(view).toMatchObject({
      lead: 'key',
      stepsLeft: 1,
      defaultMode: 'live',
      card: {
        tone: 'broken',
        title: 'No FlightAware key',
        text: 'Your real flights stopped updating. ',
        link: { words: 'Add a key', after: '.' },
      },
    });
  });

  it('gives a Preview Server no steps, its own card with no link, and preview flights always', () => {
    const view = setupView(status({ previewOnly: true, phonesPaired: 1284 }));
    expect(view).toEqual({
      previewServer: true,
      defaultMode: 'preview',
      lead: 'preview-server',
      stepsLeft: 0,
      keyDone: false,
      phoneDone: true,
      card: {
        tone: 'late',
        title: 'Preview Server',
        text: 'Made-up flights for anyone to try. Real flights are switched off here.',
      },
    });
  });
});

describe('the data source shown', () => {
  it('is ?mode= when the URL says, else the setup’s, else live until it’s read', () => {
    expect(shownMode('mock', fresh)).toBe('mock');
    expect(shownMode('live', fresh)).toBe('live');
    expect(shownMode(undefined, fresh)).toBe('preview');
    expect(shownMode(undefined, status({ keySet: true }))).toBe('live');
    expect(shownMode(undefined, status({ liveFlights: 1 }))).toBe('live');
    expect(shownMode(undefined, status({ previewOnly: true }))).toBe('preview');
    expect(shownMode()).toBe('live');
  });
});

describe('the setup’s verdict', () => {
  it('says nothing once it’s set up, or before it’s read', () => {
    expect(setupVerdict(undefined)).toBeUndefined();
    expect(setupVerdict(status({ keySet: true, phonesPaired: 1 }))).toBeUndefined();
  });

  it('says preview flights, then setting up, with the steps done, in grey', () => {
    expect(setupVerdict(fresh)).toMatchObject({
      tone: 'neutral',
      title: 'Preview flights · 0 of 2',
    });
    expect(setupVerdict(status({ phonesPaired: 1 }))).toMatchObject({
      title: 'Preview flights · 1 of 2',
    });
    expect(setupVerdict(status({ keySet: true }))).toMatchObject({
      tone: 'neutral',
      title: 'Setting up · 1 of 2',
    });
  });

  it('says a phone is needed, or that real flight data stopped (in red), once it was set up', () => {
    expect(setupVerdict(status({ keySet: true, liveFlights: 2 }))).toMatchObject({
      tone: 'neutral',
      title: 'Needs a phone',
    });
    const removed = setupVerdict(status({ phonesPaired: 1, liveFlights: 2 }));
    expect(removed).toMatchObject({ tone: 'broken', title: 'No real flight data' });
    expect(removed?.detail).toContain('The iPhone is paired');
    expect(setupVerdict(status({ liveFlights: 1 }))?.detail).toContain('Add a key in Settings');
  });

  it('calls a Preview Server all normal, with what its made-up flights do', () => {
    const shown = setupVerdict(status({ previewOnly: true }));
    expect(shown).toMatchObject({ tone: 'ok', title: 'All normal' });
    expect(shown?.detail).toMatch(/^Flights are moving on a real clock/u);
  });
});
