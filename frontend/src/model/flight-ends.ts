import type { Tone } from '@/components/board/tone.ts';

import { type FlightDetailLike, landsAt, type PlaceLike, placeCode } from './flight-detail.ts';

// A flight's two ends on its page: the scheduled, estimated and actual times
// (at the gate, or on the runway when the provider gives no gate times), in
// each airport's zone, and the gate, belt and lateness as chips.

/** One of an end's three times. */
interface EndTime {
  label: string;
  /** "7:06 AM", or "—". */
  value: string;
  tone: Tone | 'text';
}

/** One end of the flight, as its panel shows it. */
export interface End {
  /** "DEPARTS", "DEPARTED", "ARRIVES", "ARRIVED", "DIVERTED TO". */
  label: string;
  /** "Sat 28 Nov": the day it's scheduled there; "" with no time. */
  day: string;
  /** "Newark Liberty · Terminal C". */
  place: string;
  code: string;
  times: EndTime[];
  /** "Gate C71", "Gate was C70", "Belt 4", "+7 min". */
  chips: string[];
}

type Time = string | null | undefined;

const at = (time: Time): Date | null =>
  time === null || time === undefined ? null : new Date(time);

const has = (text: string | null | undefined): text is string =>
  text !== null && text !== undefined && text !== '';

const minutesBetween = (from: Date, to: Date) =>
  Math.round((to.getTime() - from.getTime()) / 60_000);

/** "11:42 AM" in a zone. */
function timeIn(date: Date, timeZone?: string | null): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timeZone ?? undefined,
  }).format(date);
}

/** "Sat 28 Nov" in a zone. */
function dayIn(date: Date, timeZone?: string | null): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: timeZone ?? undefined,
  })
    .format(date)
    .replaceAll(',', '');
}

/** How late a time is against the schedule: "+7 min", "-3 min", or nothing within a minute. */
function lateness(scheduled: Date | null, other: Date | null): string | undefined {
  if (scheduled === null || other === null) {
    return undefined;
  }
  const minutes = minutesBetween(scheduled, other);
  if (minutes === 0) {
    return undefined;
  }
  return minutes > 0 ? `+${String(minutes)} min` : `${String(minutes)} min`;
}

/** An estimate's tone: late 5 min or more after the schedule, else ok; neutral with none. */
function estimateTone(scheduled: Date | null, estimate: Date | null): Tone {
  if (estimate === null) {
    return 'neutral';
  }
  return scheduled !== null && minutesBetween(scheduled, estimate) >= 5 ? 'late' : 'ok';
}

const placeLine = (place: PlaceLike, terminal?: string | null) =>
  [place.name ?? place.city ?? placeCode(place), has(terminal) ? `Terminal ${terminal}` : undefined]
    .filter((part) => part !== undefined)
    .join(' · ');

/** An end's times: the gate's, else the runway's. */
interface Times {
  gate: boolean;
  scheduled: Time;
  estimated: Time;
  actual: Time;
  /** The runway's actual time, shown as a chip when the gate's are the figures. */
  runway: Time;
}

function endOf(
  words: { label: string; actual: string; runway: string },
  place: PlaceLike,
  zone: string | null | undefined,
  times: Times,
  facts: { terminal?: string | null; chips: (string | undefined)[] },
): End {
  const [scheduled, estimated, actual] = [
    at(times.scheduled),
    at(times.estimated),
    at(times.actual),
  ];
  const show = (date: Date | null) => (date === null ? '—' : timeIn(date, zone));
  const runway = at(times.runway);
  const chips = [
    ...facts.chips,
    times.gate && runway !== null ? `${words.runway} ${timeIn(runway, zone)}` : undefined,
    lateness(scheduled, actual ?? estimated),
  ];
  return {
    label: words.label,
    day: scheduled === null ? '' : dayIn(scheduled, zone),
    place: placeLine(place, facts.terminal),
    code: placeCode(place),
    times: [
      { label: 'Scheduled', value: show(scheduled), tone: 'neutral' },
      { label: 'Estimated', value: show(estimated), tone: estimateTone(scheduled, estimated) },
      { label: times.gate ? words.actual : 'Runway', value: show(actual), tone: 'text' },
    ],
    chips: chips.filter((chip) => chip !== undefined),
  };
}

/** Where it leaves from: off the gate (or the runway), in the origin's zone, and the gate. */
export function departureEnd(flight: FlightDetailLike): End {
  const d = flight.departure;
  const gate = has(d.scheduledOut);
  const actual = gate ? d.actualOut : d.actualOff;
  return endOf(
    { label: has(actual) ? 'DEPARTED' : 'DEPARTS', actual: 'Left gate', runway: 'Wheels up' },
    flight.origin,
    d.timeZone,
    {
      gate,
      scheduled: gate ? d.scheduledOut : d.scheduledOff,
      estimated: gate ? d.estimatedOut : d.estimatedOff,
      actual,
      runway: d.actualOff,
    },
    {
      terminal: d.terminal,
      chips: [
        has(d.gate) ? `Gate ${d.gate}` : undefined,
        has(d.gateWas) ? `Gate was ${d.gateWas}` : undefined,
      ],
    },
  );
}

/**
 * Where it lands: at the gate (or on the runway), in the zone it lands in,
 * and the gate and baggage belt. A diverted flight's is where it went.
 */
export function arrivalEnd(flight: FlightDetailLike): End {
  const a = flight.arrival;
  const gate = has(a.scheduledIn);
  const actual = gate ? a.actualIn : a.actualOn;
  const place = landsAt(flight);
  let label = has(actual) ? 'ARRIVED' : 'ARRIVES';
  if (place !== flight.destination) {
    label = 'DIVERTED TO';
  }
  return endOf(
    { label, actual: 'At gate', runway: 'Landed' },
    place,
    a.timeZone,
    {
      gate,
      scheduled: gate ? a.scheduledIn : a.scheduledOn,
      estimated: gate ? a.estimatedIn : a.estimatedOn,
      actual,
      runway: a.actualOn,
    },
    {
      terminal: a.terminal,
      chips: [
        has(a.gate) ? `Gate ${a.gate}` : undefined,
        has(a.baggage) ? `Belt ${a.baggage}` : undefined,
      ],
    },
  );
}
