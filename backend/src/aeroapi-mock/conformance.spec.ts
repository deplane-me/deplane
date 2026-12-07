import { PGlite } from '@electric-sql/pglite';

import {
  conformanceOf,
  conformanceReport,
  conformanceText,
  type ObservationRow,
  tracesOf,
} from './conformance.js';
import type { Answer } from './invariants.js';

// Made-up records in AeroAPI's shape (AGENTS.md: nothing of FlightAware's in
// the repo), each breaking one invariant the way a real one might.

const LEG = '00000000-0000-4000-8000-000000000001';
const at = (time: string) => new Date(`2026-12-01T${time}:00Z`);
const iso = (time: string) => at(time).toISOString().replace('.000', '');

const base = {
  fa_flight_id: 'DAL9001-1764500000-airline-0001',
  ident: 'DAL9001',
  scheduled_out: iso('14:00'),
  scheduled_in: iso('19:00'),
};

/** One leg's answers: [when it was asked, the record]. */
const rows = (...answers: [string, Answer & Record<string, unknown>][]): ObservationRow[] =>
  answers.map(([time, record]) => ({
    legId: LEG,
    observedAt: at(time),
    payload: { ...base, ...record },
  }));

const brokenIds = (observations: ObservationRow[]) =>
  conformanceOf(tracesOf(observations))
    .invariants.filter((invariant) => invariant.broken > 0)
    .map((invariant) => invariant.id);

describe('tracesOf', () => {
  it('splits a leg by fa_flight_id, orders by when it was asked, and skips what isn’t a record', () => {
    const traces = tracesOf([
      { legId: LEG, observedAt: at('14:10'), payload: { ...base, status: 'Taxiing / Left Gate' } },
      { legId: LEG, observedAt: at('14:00'), payload: { ...base, status: 'Scheduled' } },
      { legId: LEG, observedAt: at('14:05'), payload: { ...base, fa_flight_id: 'other' } },
      { legId: LEG, observedAt: at('14:06'), payload: {} },
    ]);
    expect(traces.map((trace) => [trace.faFlightId, trace.steps.length])).toEqual([
      [base.fa_flight_id, 2],
      ['other', 1],
    ]);
    expect(traces[0]?.steps[0]?.answers[0]?.status).toBe('Scheduled');
    expect(traces[0]?.label).toBe(`DAL9001 ${base.scheduled_out}`);
  });
});

describe('conformanceOf', () => {
  it('finds nothing in a flight that goes as the mock assumes', () => {
    const observations = rows(
      ['13:00', { status: 'Scheduled', progress_percent: 0 }],
      [
        '15:00',
        {
          status: 'En Route / On Time',
          progress_percent: 20,
          actual_out: iso('14:00'),
          actual_off: iso('14:15'),
          estimated_off: iso('14:15'),
          estimated_on: iso('18:45'),
        },
      ],
      [
        '18:40',
        {
          status: 'En Route / On Time',
          progress_percent: 98,
          actual_out: iso('14:00'),
          actual_off: iso('14:15'),
          estimated_off: iso('14:15'),
          estimated_on: iso('18:45'),
        },
      ],
      [
        '19:10',
        {
          status: 'Arrived / Gate Arrival',
          progress_percent: 100,
          actual_out: iso('14:00'),
          actual_off: iso('14:15'),
          estimated_off: iso('14:15'),
          actual_on: iso('18:45'),
          estimated_on: iso('18:45'),
          actual_in: iso('18:55'),
        },
      ],
    );
    const result = conformanceOf(tracesOf(observations));
    expect(result).toMatchObject({ traces: 1, answers: 4, clean: 1 });
    expect(result.invariants.find((invariant) => invariant.id === 'I7')?.checked).toBe(0);
  });

  it('labels a status that goes back (I1)', () => {
    expect(
      brokenIds(
        rows(['14:10', { status: 'Taxiing / Left Gate' }], ['14:20', { status: 'Scheduled' }]),
      ),
    ).toEqual(['I1']);
  });

  it('labels an actual time that changes, is in the future, or out of order (I2, I3)', () => {
    expect(
      brokenIds(
        rows(
          ['14:10', { actual_out: iso('14:05') }],
          ['14:20', { actual_out: iso('14:07') }],
          ['14:30', { actual_out: iso('14:40') }],
          [
            '14:50',
            { actual_out: iso('14:40'), actual_off: iso('14:30'), estimated_off: iso('14:30') },
          ],
        ),
      ),
    ).toEqual(['I2']);
  });

  it('labels an estimate that isn’t the actual (I4)', () => {
    expect(
      brokenIds(rows(['14:30', { actual_off: iso('14:15'), estimated_off: iso('14:10') }])),
    ).toEqual(['I4']);
  });

  it('labels progress that goes back (I5)', () => {
    const air = { actual_off: iso('14:15'), estimated_off: iso('14:15') };
    expect(
      brokenIds(
        rows(
          ['15:00', { ...air, progress_percent: 45 }],
          ['15:10', { ...air, progress_percent: 40 }],
        ),
      ),
    ).toEqual(['I5']);
  });

  it('labels a landing estimate far out just before landing (I6)', () => {
    const air = { actual_off: iso('14:15'), estimated_off: iso('14:15') };
    expect(
      brokenIds(
        rows(
          ['18:40', { ...air, estimated_on: iso('18:30') }],
          ['19:00', { ...air, actual_on: iso('18:45'), estimated_on: iso('18:45') }],
        ),
      ),
    ).toEqual(['I6']);
  });

  it('checks delays only where a record has them (I7)', () => {
    const result = conformanceOf(
      tracesOf(
        rows([
          '13:00',
          {
            estimated_out: iso('14:30'),
            estimated_in: iso('19:00'),
            departure_delay: 600,
            arrival_delay: 0,
          },
        ]),
      ),
    );
    expect(result.invariants.find((invariant) => invariant.id === 'I7')).toMatchObject({
      checked: 1,
      broken: 1,
    });
  });
});

describe('conformanceText', () => {
  it('says what broke, where, and what couldn’t be checked', () => {
    const text = conformanceText(
      conformanceOf(
        tracesOf(
          rows(['14:10', { status: 'Taxiing / Left Gate' }], ['14:20', { status: 'Scheduled' }]),
        ),
      ),
    );
    expect(text).toContain('1 flights, 2 answers; 0 broke no invariant.');
    expect(text).toContain(
      `DAL9001 ${base.scheduled_out} (${base.fa_flight_id}, 2 answers, 1 breaks): at 2026-12-01T14:20:00.000Z Taxiing / Left Gate → Scheduled`,
    );
    expect(text).toContain('I7 delays match the times they’re from\n  not checked');
  });
});

// A PGlite takes a second or more to start, more beside the other test files.
describe('conformanceReport', { timeout: 60_000 }, () => {
  it('reads the live AeroAPI answers of the last days', async () => {
    const db = new PGlite();
    await db.exec(`create table flight_observations (
      id bigint generated always as identity primary key, leg_id uuid, data_source text,
      provider text, observed_at timestamptz, payload jsonb)`);
    const insert = (source: string, provider: string, ago: string, status: string) =>
      db.query(
        `insert into flight_observations (leg_id, data_source, provider, observed_at, payload)
         values ($1, $2, $3, now() - $4::interval, $5)`,
        [LEG, source, provider, ago, { ...base, status }],
      );
    await insert('live', 'aeroapi', '2 hours', 'Taxiing / Left Gate');
    await insert('live', 'aeroapi', '1 hour', 'Scheduled');
    await insert('preview', 'aeroapi', '1 hour', 'Arrived / Gate Arrival');
    await insert('live', 'fake', '1 hour', 'Arrived / Gate Arrival');
    await insert('live', 'aeroapi', '40 days', 'Arrived / Gate Arrival');
    const report: unknown = JSON.parse(await conformanceReport(db, ['--json', '--days', '30']));
    expect(report).toMatchObject({ traces: 1, answers: 2, clean: 0 });
    expect(await conformanceReport(db, [])).toContain('I1 ');
    await db.close();
  });
});
