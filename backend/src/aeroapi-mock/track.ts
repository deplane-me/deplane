import { taxiTrack } from '../providers/fake/taxi.js';
import { knownAirport } from './airports.js';
import { type Answer, type Context, failure, type Query } from './answers.js';
import { timelineOf, visibleAt } from './lifecycle.js';
import type { Announcement, Flight } from './model.js';
import { iso } from './time.js';

const MPH_PER_KNOT = 1.15078;

const span = (from: number, to: number) => ({ from: new Date(from), to: new Date(to) });

/** Where it has been on the ground by `now`: taxiing out, then in, wherever it landed. */
function onTheGround(flight: Flight, announcements: Announcement[], now: number) {
  const t = timelineOf(flight, announcements);
  if (t.cancelAt !== null) {
    return [];
  }
  const landing =
    t.divert !== null && now >= t.divert.at
      ? t.divert
      : { to: flight.destination, on: t.on, in: t.in };
  const at = new Date(now);
  return [
    ...taxiTrack(knownAirport(flight.origin), 'out', span(t.out, t.off), at),
    ...taxiTrack(knownAirport(landing.to), 'in', span(landing.on, landing.in), at),
  ];
}

/** /flights/{id}/track: only the ground's positions, none in the air (TEST-PLAN.md, "Not modelled"). */
export async function track(id: string, query: Query, context: Context): Promise<Answer> {
  const { store, now } = context;
  const flight = await store.flight(id);
  if (flight === undefined || !visibleAt(flight, now)) {
    return failure(404, 'NOT_FOUND', `No flight ${id}`);
  }
  // As AeroAPI: nothing on the ground unless it's asked for.
  const seen =
    query.include_surface_positions === 'true'
      ? onTheGround(flight, await store.announcements(id), now)
      : [];
  const positions = seen.map((position) => ({
    timestamp: iso(position.at),
    latitude: position.latitude,
    longitude: position.longitude,
    altitude: 0,
    groundspeed: Math.round((position.groundSpeedMph ?? 0) / MPH_PER_KNOT),
    heading: position.heading,
    update_type: 'X',
  }));
  return { status: 200, body: { positions }, resultSets: 1, faFlightIds: [id] };
}
