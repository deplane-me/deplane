import type { Mode } from '@/api/mode.ts';

import type { Verdict } from './verdict.ts';

// Setting the server up, and preview flights (docs/PREVIEW-CONTRACT's "Web
// UI"): what the Overview leads with, the sidebar's status card (the one
// place preview is said), the verdict and the cards, all from the server's
// setupStatus. Preview flights are the `preview` data source (made up, free);
// the words people read say "Preview" or "made up".

/** How far the server is set up (api/setup.ts): serverInfo's, flightAwareSettings' and setupStatus's. */
export interface SetupStatus {
  /** A Preview Server: preview flights only, real ones switched off (PREVIEW_ONLY). */
  previewOnly: boolean;
  /** A FlightAware key is configured (never on a Preview Server). */
  keySet: boolean;
  /** Paired phones (the CLI's, scripts' and the Mac app's keys don't count). */
  phonesPaired: number;
  /** Saved flights in the live data source. */
  liveFlights: number;
}

/**
 * What the Overview leads with: a card to add the FlightAware key, above
 * the usual Overview, whenever there's no key (a fresh server, or one whose
 * key was removed: its button goes to Settings › FlightAware, which has the
 * field and how to get one); the phone's step once the key is in and
 * nothing's paired yet; a one-line reminder above the usual Overview (it was
 * set up once, then lost its phone); the Preview Server's own; or the usual
 * Overview.
 */
type OverviewLead = 'key' | 'steps' | 'reminder' | 'preview-server' | 'usual';

/**
 * The sidebar's status card while there's something to say about flight
 * data (model/setup.ts's PreviewCardView): the one place preview is said, in amber (preview flights, a Preview
 * Server), or red once real flights stopped for want of a key. `link` goes
 * to Settings' key field, with the words after it.
 */
interface PreviewCardView {
  tone: 'late' | 'broken';
  title: string;
  text: string;
  link?: { words: string; after: string };
}

/** Everything the shell and the Overview show about setting up. */
export interface SetupView {
  previewServer: boolean;
  /** The data source shown when `?mode=` doesn't say: preview flights until there's a key (or ever, on a Preview Server). */
  defaultMode: Mode;
  lead: OverviewLead;
  /** Steps left of the two (the key, a phone); 0 on a Preview Server. */
  stepsLeft: number;
  keyDone: boolean;
  phoneDone: boolean;
  /** The sidebar's card in place of its usual status; undefined: the usual status. */
  card?: PreviewCardView;
}

const plural = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? '' : 's'}`;

/** The sidebar's card: a Preview Server, preview flights, or real flights stopped for want of a key. */
function card(status: SetupStatus): PreviewCardView | undefined {
  if (status.previewOnly) {
    return {
      tone: 'late',
      title: 'Preview Server',
      text: 'Made-up flights for anyone to try. Real flights are switched off here.',
    };
  }
  if (status.keySet) {
    return undefined;
  }
  if (status.liveFlights > 0) {
    return {
      tone: 'broken',
      title: 'No FlightAware key',
      text: 'Your real flights stopped updating. ',
      link: { words: 'Add a key', after: '.' },
    };
  }
  return {
    tone: 'late',
    title: 'Preview flights',
    text: 'Made up, so you can look around. ',
    link: { words: 'Add a FlightAware key', after: ' for real ones.' },
  };
}

function lead(status: SetupStatus, stepsLeft: number): OverviewLead {
  if (status.previewOnly) {
    return 'preview-server';
  }
  if (stepsLeft === 0) {
    return 'usual';
  }
  // No key, however it got there (a fresh server, or Remove Key): the card
  // that goes to Settings' key field, until one is saved.
  if (!status.keySet) {
    return 'key';
  }
  // Set up once (there are real flights), then the phone unpaired: one line, not the steps again.
  return status.liveFlights > 0 ? 'reminder' : 'steps';
}

/** What setupStatus means for the page. */
export function setupView(status: SetupStatus): SetupView {
  const keyDone = status.keySet;
  const phoneDone = status.phonesPaired > 0;
  const stepsLeft = status.previewOnly ? 0 : Number(!keyDone) + Number(!phoneDone);
  const preview = status.previewOnly || (!status.keySet && status.liveFlights === 0);
  const view: SetupView = {
    previewServer: status.previewOnly,
    defaultMode: preview ? 'preview' : 'live',
    lead: lead(status, stepsLeft),
    stepsLeft,
    keyDone,
    phoneDone,
  };
  const shown = card(status);
  if (shown !== undefined) {
    view.card = shown;
  }
  return view;
}

/** The data source a page shows: `?mode=` when the URL says, else the setup's default (live until it's read). */
export const shownMode = (asked?: Mode, status?: SetupStatus): Mode =>
  asked ?? (status === undefined ? 'live' : setupView(status).defaultMode);

/**
 * The verdict while the server isn't set up, before the usual ones about
 * phones and polls (model/verdict.ts asks after the connection and the
 * provider). A Preview Server is all normal: made-up flights are what it's
 * for. Real flights stopping for want of a key is trouble; preview flights
 * and a step left aren't, so they're neutral. Undefined: set up, the usual
 * verdict.
 */
export function setupVerdict(status: SetupStatus | undefined): Verdict | undefined {
  if (status === undefined) {
    return undefined;
  }
  if (status.previewOnly) {
    return previewServerVerdict;
  }
  const { stepsLeft } = setupView(status);
  const done = `${String(2 - stepsLeft)} of 2`;
  if (!status.keySet && status.liveFlights > 0) {
    return {
      tone: 'broken',
      title: 'No real flight data',
      detail: `There’s no FlightAware key, so your ${plural(status.liveFlights, 'real flight')} stopped updating. ${status.phonesPaired > 0 ? 'The iPhone is paired and still gets alerts, for made-up flights only.' : 'Add a key in Settings to start them again.'}`,
    };
  }
  if (!status.keySet) {
    return {
      tone: 'neutral',
      title: `Preview flights · ${done}`,
      detail: 'No FlightAware key yet: the flights here are made up, and free.',
    };
  }
  if (status.phonesPaired > 0) {
    return undefined;
  }
  if (status.liveFlights === 0) {
    return {
      tone: 'neutral',
      title: `Setting up · ${done}`,
      detail:
        'The key works. Pair your iPhone so the server can send it alerts and Live Activities.',
    };
  }
  return {
    tone: 'neutral',
    title: 'Needs a phone',
    // The reminder above says why; the verdict just what to do.
    detail: 'FlightAware and polling are working. Pair your iPhone to get alerts again.',
  };
}

const previewServerVerdict: Verdict = {
  tone: 'ok',
  title: 'All normal',
  detail:
    'Flights are moving on a real clock: they board, take off, get delayed and land. Search any flight number and it will exist here.',
};
