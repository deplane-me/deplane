import { airportOf } from './airports.js';
import {
  type Answer,
  type Context,
  failure,
  invalid,
  isAnswer,
  listed,
  paged,
  type Query,
} from './answers.js';
import { airlineOf, icaoIdent } from './catalog.js';
import { ensureTimetable } from './flights.js';
import { recordsAt, timetableEntry, visibleAt } from './lifecycle.js';
import type { Flight } from './model.js';
import type { AeroFlightRecord } from './record.js';
import { airportInfo, operator } from './reference.js';
import { DAY, parseInstant } from './time.js';
import { track } from './track.js';

// AeroAPI v4's endpoints that the backend calls, answered from the database
// at the caller's `now`, in AeroAPI's shapes and with its limits and errors
// (answers.ts; airports and operators are reference.ts's, a flight's track
// track.ts's).

const LIVE_BACK = 10 * DAY;
const LIVE_AHEAD = 2 * DAY;
const TIMETABLE_BACK = 90 * DAY;
const TIMETABLE_AHEAD = 365 * DAY;

interface Range {
  start: number;
  end: number;
}

async function recordServed(
  context: Context,
  flight: Flight,
  records: AeroFlightRecord[],
): Promise<void> {
  for (const [index, item] of records.entries()) {
    const record = records.length === 1 ? 'flight' : index === 0 ? 'diversion' : 'original';
    await context.log.recordServed(flight.faFlightId, record, context.now, item.status, item);
  }
}

/** /flights/{ident}'s start and end: by default, and at most, 10 days back and 2 ahead. */
function liveRange(query: Query, now: number): Range | Answer {
  const start = query.start === undefined ? now - LIVE_BACK : parseInstant(query.start)?.getTime();
  const end = query.end === undefined ? now + LIVE_AHEAD : parseInstant(query.end)?.getTime();
  if (start === undefined || end === undefined) {
    return invalid('start and end must be ISO 8601 date-times');
  }
  if (end > now + LIVE_AHEAD) {
    return invalid('time is too far in the future (limit: 2 days)');
  }
  if (start < now - LIVE_BACK) {
    return invalid('time is too far in the past (limit: 10 days)');
  }
  if (start >= end) {
    return invalid('start must be before end');
  }
  return { start, end };
}

/** The flights an ident names: an fa_flight_id's, a registration's or a designator's. */
async function find(ident: string, query: Query, range: Range, context: Context) {
  const { store } = context;
  const type = query.ident_type;
  const idMatch = /^[A-Z0-9]+-(\d{9,11})-/u.exec(ident);
  if (type === 'fa_flight_id' || (type === undefined && idMatch !== null)) {
    if (idMatch !== null) {
      const out = Number(idMatch[1]) * 1000;
      await ensureTimetable(store, context.seed, out - DAY, out + DAY);
    }
    const flight = await store.flight(ident);
    return flight === undefined ? [] : [flight];
  }
  await ensureTimetable(store, context.seed, range.start, range.end);
  const designator = icaoIdent(ident);
  if (type === 'registration' || (type === undefined && designator === null)) {
    return store.byRegistration(ident.toUpperCase(), range.start, range.end);
  }
  return designator === null ? [] : store.byIdent(designator, range.start, range.end);
}

/** The records of the flights shown at `now`, newest first, each logged as served. */
async function served(found: Flight[], context: Context): Promise<AeroFlightRecord[]> {
  const { store, now } = context;
  const visible = found
    .filter((flight) => visibleAt(flight, now))
    .toSorted((a, b) => b.scheduledOut - a.scheduledOut);
  const announcements = await store.announcementsOf(visible.map((flight) => flight.faFlightId));
  const records: AeroFlightRecord[] = [];
  for (const flight of visible) {
    const items = recordsAt(flight, announcements.get(flight.faFlightId) ?? [], now);
    await recordServed(context, flight, items);
    records.push(...items);
  }
  return records;
}

/** /flights/{ident}: a designator's, a registration's or an fa_flight_id's flights. */
async function flights(ident: string, query: Query, context: Context): Promise<Answer> {
  const range = liveRange(query, context.now);
  if (isAnswer(range)) {
    return range;
  }
  const records = await served(await find(ident, query, range, context), context);
  const pages = paged(records, query, `/flights/${ident}`);
  if (isAnswer(pages)) {
    return pages;
  }
  return listed(pages, 'flights', [...new Set(pages.page.map((item) => item.fa_flight_id))]);
}

/** /schedules' dates: at most 3 months back and a year ahead. */
function timetableRange(startText: string, endText: string, now: number): Range | Answer {
  const start = parseInstant(startText)?.getTime();
  const end = parseInstant(endText)?.getTime();
  if (start === undefined || end === undefined) {
    return invalid('date_start and date_end must be ISO 8601 dates or date-times');
  }
  if (start >= end) {
    return invalid('date_start must be before date_end');
  }
  if (start < now - TIMETABLE_BACK) {
    return invalid('date_start is too far in the past (limit: 3 months)');
  }
  if (end > now + TIMETABLE_AHEAD) {
    return invalid('date_end is too far in the future (limit: 1 year)');
  }
  return { start, end };
}

/** A code as asked, in ICAO when the catalogue knows it. */
const airlineCode = (code: string | undefined) =>
  code === undefined ? undefined : (airlineOf(code)?.icao ?? code.toUpperCase());
const airportCode = (code: string | undefined) =>
  code === undefined ? undefined : (airportOf(code)?.icao ?? code.toUpperCase());

/** The timetable's entries for flights leaving: each as its operator's, and as its codeshares'. */
function entriesOf(leaving: Flight[], query: Query, now: number) {
  const codeshares = query.include_codeshares !== 'false';
  const airline = airlineCode(query.airline);
  const destination = airportCode(query.destination);
  return leaving.flatMap((flight) => {
    if (destination !== undefined && flight.destination !== destination) {
      return [];
    }
    const sold = [null, ...(codeshares ? flight.codeshares : [])];
    return sold
      .filter((as) => {
        const ident = as ?? flight.ident;
        const ofAirline = airline === undefined || ident.startsWith(airline);
        const ofNumber =
          query.flight_number === undefined || ident.slice(3) === query.flight_number;
        return ofAirline && ofNumber;
      })
      .map((as) => timetableEntry(flight, now, as));
  });
}

/** /schedules/{date_start}/{date_end}: the timetable, by number or by route. */
async function schedules(
  startText: string,
  endText: string,
  query: Query,
  context: Context,
): Promise<Answer> {
  const { store, now } = context;
  const range = timetableRange(startText, endText, now);
  if (isAnswer(range)) {
    return range;
  }
  await ensureTimetable(store, context.seed, range.start, range.end);
  const leaving = await store.leaving(range.start, range.end, airportCode(query.origin));
  const pages = paged(entriesOf(leaving, query, now), query, `/schedules/${startText}/${endText}`);
  if (isAnswer(pages)) {
    return pages;
  }
  return listed(
    pages,
    'scheduled',
    pages.page.flatMap((item) => (item.fa_flight_id === null ? [] : [item.fa_flight_id])),
  );
}

/** Answers a GET under the prefix, by path. */
function route(path: string, query: Query, context: Context): Answer | Promise<Answer> {
  const parts = path
    .split('/')
    .filter((part) => part !== '')
    .map((part) => decodeURIComponent(part));
  const [first, second, third, fourth] = parts;
  if (first === 'flights' && second !== undefined && parts.length === 2) {
    return flights(second, query, context);
  }
  if (first === 'flights' && second !== undefined && third === 'track' && parts.length === 3) {
    return track(second, query, context);
  }
  if (first === 'schedules' && second !== undefined && third !== undefined && parts.length === 3) {
    return schedules(second, third, query, context);
  }
  if (first === 'airports' && second !== undefined && parts.length === 2) {
    return airportInfo(second);
  }
  if (first === 'operators' && second !== undefined && parts.length === 2) {
    return operator(second);
  }
  const what = [first, second, third, fourth].filter((part) => part !== undefined).join('/');
  return failure(
    404,
    'NOT_FOUND',
    `The mock doesn't answer /${what} (TEST-PLAN.md, "Not modelled")`,
  );
}

/** One AeroAPI call: a 401 with no key, an injected fault's error, or the endpoint's answer. */
export function answerCall(
  path: string,
  query: Query,
  key: string | null,
  fault: { match: string; status: number } | undefined,
  context: Context,
): Answer | Promise<Answer> {
  if (key === null || key === '') {
    return failure(401, 'UNAUTHORIZED', 'An API key is required (x-apikey)');
  }
  if (fault !== undefined && fault.status >= 400) {
    return failure(
      fault.status,
      fault.status === 429 ? 'TOO_MANY_REQUESTS' : 'MOCK_FAULT',
      `Injected by POST /api/aeroapi-mock/faults (${fault.match})`,
    );
  }
  return route(path, query, context);
}
