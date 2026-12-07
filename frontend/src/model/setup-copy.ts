import type { OverviewCard } from './overview.ts';
import { type SetupStatus, type SetupView, setupView } from './setup.ts';
import { money } from './text.ts';

// The words and figures setting up shows (model/setup.ts decides when): the
// Overview's key card, the setup panel's headline, the key step's line, the
// Overview's cards while the server isn't set up, a Preview Server's phone
// count.

/**
 * The Overview's card while there's no key (its button goes to Settings ›
 * FlightAware): a title and one sentence. The Mac app's Overview says the
 * same (platforms/macos/App/Models/KeyGuide.swift, setupCopy).
 */
export function keyPrompt(status: SetupStatus): { title: string; text: string } {
  if (status.liveFlights > 0) {
    const one = status.liveFlights === 1;
    return {
      title: 'Add a FlightAware key to start real flights again',
      text: `Your ${String(status.liveFlights)} real flight${one ? '' : 's'} stopped updating, and ${one ? 'picks' : 'pick'} up where ${one ? 'it' : 'they'} left off once there’s a key.`,
    };
  }
  return {
    title: 'Add a FlightAware key for real flights',
    text: 'Until then, flights are Preview flights: made up, and free.',
  };
}

/** The setup panel's headline and why: the key is in, the phone's step is left. */
export const SETUP_HEADLINE = {
  title: 'Real flights are on. One more step',
  intro:
    'The key works and preview flights are off. Pair your iPhone so the server can send alerts and Live Activities to it.',
} as const;

/** "Key ending omkY": the key's hint (its last 4, after "…"). */
const keyEnding = (hint: string | null | undefined): string =>
  hint === null || hint === undefined ? 'Key saved' : `Key ending ${hint.replace(/^…/u, '')}`;

/** The saved key's step, folded to one line: its ending and the month's spend. */
export function keyLine({
  hint,
  spentUsd,
}: {
  hint: string | null | undefined;
  spentUsd: number | undefined;
}): string {
  return [
    keyEnding(hint),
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
    // With no key, the card above is the key's: a phone is paired on Phones.
    note:
      view.lead === 'steps'
        ? 'Step 2 above'
        : view.lead === 'key'
          ? 'Pair one on Phones'
          : 'Pair one above',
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
