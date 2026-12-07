import { addDays, hours, localDateOf } from '../../time.js';
import { type FakeFlight, flightOn } from './catalog.js';
import { fakeAirport, ident, type Template, TEMPLATES } from './templates.js';

// The preview's saved flights (flights/preview-seed.service.ts saves them): picked
// from the fake's catalog relative to now, so whenever the preview is opened it
// shows each of the cases the catalog has, in its interesting state.

/** A leg to save, as the flights' ids name it (flights/flight-id.ts). */
export interface PreviewPick {
  why: 'in the air' | 'delayed, gate changed' | 'later' | 'diverted' | 'cancelled' | 'past';
  airlineIcao: string;
  flightNumber: string;
  originIcao: string;
  localDepartureDate: string;
}

const template = (name: string, origin?: string): Template => {
  const found = TEMPLATES.find(
    (each) => ident(each) === name && (origin === undefined || each.origin === origin),
  );
  if (found === undefined) {
    throw new Error(`The fake catalog has no ${name}`);
  }
  return found;
};

/** Today, where the template's flight leaves. */
const localDayOf = (of: Template, now: Date) => localDateOf(now, fakeAirport(of.origin).timeZone);

/** A template's flights on the local dates around now (two days back to one ahead), earliest first. */
function around(of: Template, now: Date): FakeFlight[] {
  const today = localDayOf(of, now);
  return [-2, -1, 0, 1].map((offset) => flightOn(of, addDays(today, offset)));
}

const pick = (why: PreviewPick['why'], flight: FakeFlight): PreviewPick => ({
  why,
  airlineIcao: flight.template.airline,
  flightNumber: flight.template.number,
  originIcao: flight.template.origin,
  localDepartureDate: flight.localDate,
});

const first = <T>(items: T[]): T[] => items.slice(0, 1);
const latest = <T>(items: T[]): T[] => items.slice(-1);

/** Where the preview's day turns: the fake's flights are mostly American, so midnight in San Francisco. */
const PREVIEW_DAY_ZONE = 'America/Los_Angeles';

/** The preview day `now` is in: the seed's day (flights/preview-seed.service.ts). */
export const previewDayOf = (now: Date): string => localDateOf(now, PREVIEW_DAY_ZONE);

// The ones each case uses, so "in the air" doesn't take one of them.
const DELAYED = template('UAL2012');
const LATER = template('UAL60');
const DIVERTED = template('ASA330');
const CANCELLED = template('AAL100');
const PAST = [template('DAL671'), template('SWA1234', 'KMDW')];
const SPECIAL = new Set([DELAYED, DIVERTED, CANCELLED, ...PAST]);

/**
 * The preview's flights at `now`: one in the air (the one with longest still to
 * fly, else the next to take off), the late one with its gate change (the
 * next not yet in), UA 60 later today or tomorrow (the next leaving more
 * than 3 hours on), the diversion and the cancellation (the latest already
 * diverted or cancelled), and two from two days ago for the log.
 */
export function previewPicks(now: Date): PreviewPick[] {
  const t = now.getTime();
  const flights = TEMPLATES.filter((each) => !SPECIAL.has(each)).flatMap((each) =>
    around(each, now),
  );
  const flying = flights
    .filter((flight) => flight.events.off.getTime() <= t && t < flight.events.on.getTime())
    .toSorted((a, b) => b.events.on.getTime() - a.events.on.getTime());
  const next = flights
    .filter((flight) => flight.events.off.getTime() > t)
    .toSorted((a, b) => a.events.off.getTime() - b.events.off.getTime());
  // UA 60 can be the one in the air (it has been for hours by morning in
  // San Francisco) and later too: the later one is always another day's.
  return [
    ...first([...flying, ...next]).map((flight) => pick('in the air', flight)),
    ...first(around(DELAYED, now).filter((flight) => flight.events.in.getTime() > t)).map(
      (flight) => pick('delayed, gate changed', flight),
    ),
    ...first(
      around(LATER, now).filter((flight) => flight.scheduled.out.getTime() > t + hours(3)),
    ).map((flight) => pick('later', flight)),
    ...latest(
      around(DIVERTED, now).filter(
        (flight) => flight.diversion !== null && flight.diversion.at.getTime() <= t,
      ),
    ).map((flight) => pick('diverted', flight)),
    ...latest(
      around(CANCELLED, now).filter((flight) => flight.scheduled.out.getTime() - hours(5) <= t),
    ).map((flight) => pick('cancelled', flight)),
    ...PAST.map((each) => pick('past', flightOn(each, addDays(localDayOf(each, now), -2)))),
  ];
}
