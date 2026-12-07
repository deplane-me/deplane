import type { OverviewCard } from './overview.ts';
import { keyLine, phoneCount, setupCards, setupHeadline } from './setup-copy.ts';
import type { SetupStatus } from './setup.ts';

// The words setting up shows: the panel's headline, the saved key's line,
// the caps in the fine print, and the Overview's cards while not set up.

const fresh: SetupStatus = { previewOnly: false, keySet: false, phonesPaired: 0, liveFlights: 0 };
const status = (changes: Partial<SetupStatus>): SetupStatus => ({ ...fresh, ...changes });

const cards: OverviewCard[] = [
  { label: 'Server', value: 'Running', words: true, note: 'Up 2 min · deplane.home', tone: 'ok' },
  { label: 'FlightAware', value: '$0.00', note: 'of $5 this month', tone: 'ok' },
  { label: 'Polls today', value: '0', note: 'Nothing to track yet', tone: 'neutral' },
  { label: 'Phones', value: 'None', words: true, note: 'Pair one', tone: 'neutral' },
];

describe('the setup panel’s words', () => {
  it('heads the panel by the steps left', () => {
    expect(setupHeadline(fresh).title).toBe('Two steps to track real flights');
    expect(setupHeadline(status({ phonesPaired: 1 })).title).toBe('One step to track real flights');
    expect(setupHeadline(status({ keySet: true })).title).toBe(
      'Real flights are on. One more step',
    );
    // The key removed with real flights saved: they stopped, and a key starts them again.
    expect(setupHeadline(status({ phonesPaired: 1, liveFlights: 1 }))).toEqual({
      title: 'Add a FlightAware key to start real flights again',
      intro:
        'There’s no FlightAware key, so your 1 real flight stopped updating. Save a key and it picks up where it left off.',
    });
  });

  it('folds the saved key to its ending, the test and the month’s spend', () => {
    expect(
      keyLine({
        hint: '…omkY',
        tested: { ok: true, message: 'ok', monthCostUsd: 0 },
        spentUsd: 0,
      }),
    ).toMatch(/^Key ending omkY · .+ · \$0\.00 used this month$/u);
    expect(keyLine({ hint: null, spentUsd: undefined })).toBe('Key saved');
  });

  it('counts phones with separators', () => {
    expect(phoneCount(1284)).toBe('1,284');
  });
});

describe('the Overview’s cards while setting up', () => {
  it('leaves them alone until the setup is read, and once it’s done', () => {
    expect(setupCards(cards, undefined)).toBe(cards);
    expect(setupCards(cards, status({ keySet: true, phonesPaired: 1, liveFlights: 1 }))).toEqual(
      cards,
    );
  });

  it('says made up, in grey, with no key, and points at step 2 for a phone', () => {
    const [, data, , phones] = setupCards(cards, fresh);
    expect(data).toEqual({
      label: 'Flight data',
      value: 'Made up',
      words: true,
      note: 'No key yet · $0',
      tone: 'neutral',
    });
    expect(phones).toMatchObject({ value: 'None', note: 'Step 2 above', tone: 'neutral' });
  });

  it('says no key in red once real flights are paused, and points up at the reminder in grey', () => {
    const [, data] = setupCards(cards, status({ phonesPaired: 1, liveFlights: 2 }));
    expect(data).toMatchObject({ value: 'No key', tone: 'broken' });
    const [, , , phones] = setupCards(cards, status({ keySet: true, liveFlights: 2 }));
    expect(phones).toMatchObject({ value: 'None', tone: 'neutral', note: 'Pair one above' });
  });

  it('gives a Preview Server its flight data, in grey, and phone count', () => {
    const [, data, , phones] = setupCards(cards, status({ previewOnly: true, phonesPaired: 1284 }));
    expect(data).toMatchObject({
      label: 'Flight data',
      value: 'Made up',
      note: 'This server never uses FlightAware',
      tone: 'neutral',
    });
    expect(phones).toMatchObject({ value: '1,284', tone: 'ok' });
  });
});
