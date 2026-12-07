import type { OverviewCard } from './overview.ts';
import { keyTestText } from './settings.ts';
import { type SetupStatus, type SetupView, setupView } from './setup.ts';
import { money } from './text.ts';

// The words and figures setting up shows (model/setup.ts decides when): the
// setup panel's headline, the key step's line and fine print, the Overview's
// cards while the server isn't set up, a Preview Server's phone count.

/** The setup panel's headline and why, for the steps left. */
export function setupHeadline(status: SetupStatus): { title: string; intro: string } {
  if (status.keySet) {
    return {
      title: 'Real flights are on. One more step',
      intro:
        'The key works and preview flights are off. Pair your iPhone so the server can send alerts and Live Activities to it.',
    };
  }
  if (status.liveFlights > 0) {
    const one = status.liveFlights === 1;
    const flights = `${String(status.liveFlights)} real flight${one ? '' : 's'}`;
    return {
      title: 'Add a FlightAware key to start real flights again',
      intro: `There’s no FlightAware key, so your ${flights} stopped updating. Save a key and ${one ? 'it picks up where it' : 'they pick up where they'} left off.`,
    };
  }
  if (status.phonesPaired > 0) {
    return {
      title: 'One step to track real flights',
      intro:
        'Your iPhone is paired and shows made-up flights for now. Real flight times come from FlightAware with your own key.',
    };
  }
  return {
    title: 'Two steps to track real flights',
    intro:
      'Look around with made-up flights first if you like. Real flight times come from FlightAware with your own key, and alerts go to a paired iPhone.',
  };
}

/** "Key ending omkY": the key's hint (its last 4, after "…"). */
const keyEnding = (hint: string | null | undefined): string =>
  hint === null || hint === undefined ? 'Key saved' : `Key ending ${hint.replace(/^…/u, '')}`;

/**
 * The saved key's step, folded to one line: its ending, what testing it
 * just said (if it was just saved here), and the month's spend.
 */
export function keyLine({
  hint,
  tested,
  spentUsd,
}: {
  hint: string | null | undefined;
  tested?: { ok: boolean; message: string; monthCostUsd?: number | null } | undefined;
  spentUsd: number | undefined;
}): string {
  return [
    keyEnding(hint),
    tested === undefined ? undefined : keyTestText(tested),
    spentUsd === undefined ? undefined : `${money(spentUsd)} used this month`,
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
}

const count = new Intl.NumberFormat('en-US');

/** A number of phones as the sidebar and the cards show it: "1,284". */
export const phoneCount = (value: number): string => count.format(value);

/** Made-up flight data: grey, since it's not a problem (the sidebar's card says preview). */
const madeUp = (note: string): OverviewCard => ({
  label: 'Flight data',
  value: 'Made up',
  words: true,
  note,
  tone: 'neutral',
});

function flightDataCard(card: OverviewCard, status: SetupStatus): OverviewCard {
  if (status.previewOnly) {
    return madeUp('This server never uses FlightAware');
  }
  if (status.keySet) {
    return card;
  }
  if (status.liveFlights > 0) {
    return {
      label: 'FlightAware',
      value: 'No key',
      words: true,
      note: 'Real flights paused until a key is back',
      tone: 'broken',
    };
  }
  return madeUp('No key yet · $0');
}

function phonesCard(card: OverviewCard, status: SetupStatus, view: SetupView): OverviewCard {
  if (status.previewOnly) {
    return {
      label: 'Phones',
      value: phoneCount(status.phonesPaired),
      note: 'All share the same flights',
      tone: status.phonesPaired > 0 ? 'ok' : 'neutral',
    };
  }
  if (status.phonesPaired > 0) {
    return card;
  }
  return {
    label: 'Phones',
    value: 'None',
    words: true,
    note: view.lead === 'steps' ? 'Step 2 above' : 'Pair one above',
    tone: 'neutral',
  };
}

/**
 * The Overview's cards while the server isn't set up: the flight data says
 * made up (or no key), the phones say where to pair one. Set up: as they are.
 */
export function setupCards(cards: OverviewCard[], status: SetupStatus | undefined): OverviewCard[] {
  if (status === undefined) {
    return cards;
  }
  const view = setupView(status);
  return cards.map((card) => {
    if (card.label === 'Flight data' || card.label === 'FlightAware') {
      return flightDataCard(card, status);
    }
    if (card.label === 'Phones') {
      return phonesCard(card, status, view);
    }
    return card;
  });
}
