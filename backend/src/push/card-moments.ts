import { minutes } from '../time.js';
import type { ContentState } from './activity.js';

// When a Live Activity's card changes what it says with nothing new to send,
// as plain functions (card-moments.spec.ts): boarding starts, the doors shut,
// a new gate stops being news. The widget works these out from the clock, but
// only when iOS draws it: a push, or going stale, once. So each push goes
// stale at the next of them, and one is due a redraw once one has passed
// (redraw.service.ts). The app's own rule (deplane-ios, ActivityCard.swift
// `nextChange`, FlightActivity.swift `boardingAt` and `doorsAt`), so the two
// agree. AeroAPI gives no boarding time: these are estimates.

/** Minutes before departure each airline, by ICAO, says it stops boarding. */
const DOORS_SHUT = new Map([
  ['UAL', 15],
  ['AAL', 15],
  ['SWA', 10],
  ['RYR', 30],
]);
const DOORS_SHUT_ELSE = 20;
/** Every one of them: a push doesn't say which it went by (audit/checks). */
export const EVERY_DOORS_SHUT = [...new Set([...DOORS_SHUT.values(), DOORS_SHUT_ELSE])];

export const doorsShut = (airlineIcao: string): number =>
  DOORS_SHUT.get(airlineIcao) ?? DOORS_SHUT_ELSE;

/** How long a new gate is news. */
const GATE_NEWS_S = minutes(10) / 1000;
const LONG_FLIGHT_S = minutes(6 * 60) / 1000;

/** Boarding starts 50 minutes before a flight of six hours or more leaves, else 35, and 15 before the doors shut at the least. */
function boardingBefore(state: ContentState, doors: number): number {
  const leaves = state.departsScheduled ?? state.departs;
  const arrives = state.arrivesScheduled ?? state.arrives;
  const long = leaves !== null && arrives !== null && arrives - leaves >= LONG_FLIGHT_S;
  return Math.max(long ? 50 : 35, doors + 15);
}

/** The moments its card changes by itself, in the flight's time, whole seconds; `doors` the minutes before departure they shut (doorsShut). */
export function cardMoments(state: ContentState, doors: number): number[] {
  if (state.phase === 'CANCELLED' || state.landed || state.arrived) {
    return [];
  }
  if (state.airborne) {
    return [state.landing ?? state.arrives].filter((each) => each !== null);
  }
  if (state.departed) {
    return state.takeoff === null ? [] : [state.takeoff];
  }
  const news = typeof state.gateChangedAt === 'number' ? [state.gateChangedAt + GATE_NEWS_S] : [];
  const { departs } = state;
  return departs === null
    ? news
    : [...news, departs - boardingBefore(state, doors) * 60, departs - doors * 60];
}
