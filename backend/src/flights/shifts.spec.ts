import { emptyTimes, type Times } from '../providers/observation.js';
import { bigShifts, type RecordedChange } from './shifts.js';

const DAY = '2026-12-09';
const at = (clock: string) => new Date(`${DAY}T${clock}:00.000Z`);
const iso = (clock: string) => at(clock).toISOString();

const times: Times = { ...emptyTimes(), scheduledOut: at('10:00'), scheduledIn: at('14:35') };

let observation = 0;

/** A change recorded at a clock time, each its own answer unless told which. */
function change(
  recorded: string,
  field: string,
  old: string | null,
  value: string | null,
  observationId = (observation += 1),
): RecordedChange {
  return { observationId, field, old, new: value, text: field, createdAt: at(recorded) };
}

/** An estimate of the arrival, given at `recorded`. */
const arrival = (recorded: string, value: string, old: string | null = null) =>
  change(recorded, 'arrival.estimatedIn', old === null ? null : iso(old), iso(value));

const gate = (recorded: string, old: string | null, value: string | null) =>
  change(recorded, 'departure.gate', old, value);

/** The shifts of changes written oldest first, newest first as they're told. */
const shiftsOf = (oldestFirst: RecordedChange[], given: Times = times) =>
  bigShifts(oldestFirst.toReversed(), given);

const minutesOf = (oldestFirst: RecordedChange[], given?: Times) =>
  shiftsOf(oldestFirst, given).map((shift) => shift.minutes);

describe('big shifts', () => {
  it('leaves out a small move', () => {
    expect(shiftsOf([arrival('08:00', '14:42')])).toEqual([]);
    expect(minutesOf([arrival('08:00', '14:49')])).toEqual([]);
    expect(minutesOf([arrival('08:00', '14:50')])).toEqual([15]);
  });

  it('adds small moves up, 20 minutes or hours apart', () => {
    for (const second of ['08:20', '13:00']) {
      expect(shiftsOf([arrival('08:00', '14:42'), arrival(second, '14:50', '14:42')])).toEqual([
        {
          at: at(second),
          field: 'arrival.estimatedIn',
          old: iso('14:35'),
          new: iso('14:50'),
          text: 'arrival.estimatedIn',
          minutes: 15,
          fromSchedule: true,
        },
      ]);
    }
  });

  it('says nothing of moves that cancel out', () => {
    expect(shiftsOf([arrival('08:00', '14:42'), arrival('08:20', '14:35', '14:42')])).toEqual([]);
  });

  it('tells a delay that keeps growing within the hour as one', () => {
    const growing = [
      arrival('08:00', '14:50'),
      arrival('08:50', '15:05', '14:50'),
      arrival('09:40', '15:20', '15:05'),
    ];
    expect(shiftsOf(growing)).toEqual([
      expect.objectContaining({
        at: at('09:40'),
        old: iso('14:35'),
        new: iso('15:20'),
        minutes: 45,
      }),
    ]);
  });

  it('tells a later step, and one the other way, on its own', () => {
    expect(minutesOf([arrival('08:00', '14:50'), arrival('09:01', '15:05', '14:50')])).toEqual([
      15, 15,
    ]);
    const back = shiftsOf([arrival('08:00', '15:05'), arrival('08:10', '14:40', '15:05')]);
    expect(back.map((shift) => [shift.minutes, shift.fromSchedule])).toEqual([
      [-25, false],
      [30, true],
    ]);
  });

  it('compares with the schedule for a flight first seen with an estimate', () => {
    expect(minutesOf([arrival('08:00', '14:51', '14:45')])).toEqual([16]);
  });

  it('tells QF 3 as it went: 20 minutes late away, 27 early in', () => {
    const flight: Times = { ...times, scheduledOut: at('03:55') };
    const shifts = shiftsOf(
      [
        change('00:00', 'aircraft.registration', null, 'VH-ZNH'),
        change('00:00', 'arrival.terminal', null, '8'),
        change('00:00', 'departure.gate', null, '8'),
        change('04:15', 'departure.estimatedOut', null, iso('04:15')),
        change('04:15', 'arrival.scheduledOn', iso('14:25'), iso('14:05')),
        change('04:25', 'departure.actualOut', null, iso('04:15')),
        change('04:35', 'departure.estimatedOff', iso('04:25'), iso('04:32')),
        change('04:35', 'departure.actualOff', null, iso('04:32')),
        arrival('04:35', '14:42'),
        arrival('13:47', '14:08', '14:42'),
        change('14:08', 'arrival.actualOn', null, iso('14:00')),
      ],
      flight,
    );
    expect(shifts.map((shift) => [shift.field, shift.minutes, shift.fromSchedule])).toEqual([
      ['arrival.estimatedIn', -27, true],
      ['departure.estimatedOut', 20, true],
    ]);
  });

  it('counts when it really left, if no estimate said it', () => {
    expect(minutesOf([change('10:30', 'departure.actualOut', null, iso('10:25'))])).toEqual([25]);
  });

  it('goes by the runway for a flight with no gate times', () => {
    const runway: Times = { ...emptyTimes(), scheduledOff: at('10:00'), scheduledOn: at('14:35') };
    expect(
      minutesOf(
        [
          change('09:00', 'departure.estimatedOff', null, iso('10:20')),
          change('13:00', 'arrival.estimatedOn', null, iso('14:15')),
        ],
        runway,
      ),
    ).toEqual([-20, 20]);
  });

  it('tells a new schedule once, with the estimate that moved with it', () => {
    const retimed: Times = { ...times, scheduledIn: at('15:35') };
    const moved = change('08:00', 'arrival.scheduledIn', iso('14:35'), iso('15:35'), 900);
    const estimate = change('08:00', 'arrival.estimatedIn', iso('14:55'), iso('15:36'), 900);
    expect(shiftsOf([moved, estimate], retimed).map((shift) => shift.field)).toEqual([
      'arrival.scheduledIn',
    ]);
    // With an estimate already told.
    expect(
      shiftsOf([arrival('06:00', '14:55'), moved, estimate], retimed).map((shift) => shift.field),
    ).toEqual(['arrival.scheduledIn', 'arrival.estimatedIn']);
  });

  it('says nothing of a schedule moved to when it was already expected', () => {
    const retimed: Times = { ...times, scheduledIn: at('15:35') };
    expect(
      minutesOf(
        [
          arrival('06:00', '15:35'),
          change('08:00', 'arrival.scheduledIn', iso('14:35'), iso('15:35')),
        ],
        retimed,
      ),
    ).toEqual([60]);
  });

  it('has nothing to compare a first time with when there’s no schedule', () => {
    const none: Times = { ...emptyTimes(), estimatedIn: at('15:00') };
    expect(minutesOf([arrival('08:00', '14:30')], none)).toEqual([]);
    expect(
      minutesOf([arrival('08:00', '14:30'), arrival('09:00', '15:00', '14:30')], none),
    ).toEqual([30]);
    // A schedule given later isn't a move, and a time withdrawn isn't one either.
    expect(
      minutesOf([
        change('08:00', 'arrival.scheduledIn', null, iso('14:35')),
        change('09:00', 'arrival.scheduledIn', iso('14:35'), null),
      ]),
    ).toEqual([]);
  });

  it('tells a gate that moved, not one first given', () => {
    expect(shiftsOf([gate('08:00', null, '8')])).toEqual([]);
    expect(shiftsOf([gate('08:00', null, '8'), gate('09:00', '8', '12')])).toEqual([
      expect.objectContaining({ old: '8', new: '12', minutes: null, fromSchedule: false }),
    ]);
    // Taken away and given back: moved only if it's another.
    const taken = [gate('08:00', '8', null), gate('09:00', null, '8')];
    expect(shiftsOf(taken)).toEqual([]);
    expect(shiftsOf([...taken, gate('10:00', '8', null), gate('11:00', null, '9')])).toEqual([
      expect.objectContaining({ old: '8', new: '9' }),
    ]);
  });

  it('tells a cancellation, its end, and a new aircraft type but not its tail', () => {
    expect(
      shiftsOf([
        change('07:00', 'aircraft.registration', 'VH-ZNH', 'VH-ZNA'),
        change('07:00', 'aircraft.typeCode', 'B789', 'A333'),
        change('08:00', 'phase', 'SCHEDULED', 'CANCELLED'),
        change('09:00', 'phase', 'CANCELLED', 'SCHEDULED'),
      ]).map((shift) => shift.field),
    ).toEqual(['phase', 'phase', 'aircraft.typeCode']);
  });

  it('tells a diversion once, and doesn’t take the new airport’s gate for a move', () => {
    expect(
      shiftsOf([
        change('12:00', 'phase', 'EN_ROUTE', 'DIVERTED', 901),
        change('12:00', 'divertedTo', null, 'KBOS', 901),
        change('12:00', 'arrival.gate', '8', 'E5', 901),
      ]).map((shift) => shift.field),
    ).toEqual(['divertedTo']);
    expect(
      shiftsOf([change('12:00', 'phase', 'EN_ROUTE', 'DIVERTED')]).map((shift) => shift.field),
    ).toEqual(['phase']);
  });
});
