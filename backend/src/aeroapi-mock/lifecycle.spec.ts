import { dec1, golden } from './support.js';

// TEST-PLAN.md, level 1: the golden flight's answers at chosen instants, for
// each scenario, with jitter off.

describe('on time (L1.1–L1.9)', () => {
  const { at } = golden('on-time');

  it('is scheduled with no gates until 2 hours before', () => {
    expect(at('13:59')).toMatchObject({
      status: 'Scheduled',
      gate_origin: null,
      gate_destination: null,
      estimated_out: dec1('16:00'),
      estimated_off: dec1('16:15'),
      estimated_on: dec1('17:25'),
      estimated_in: dec1('17:35'),
      departure_delay: 0,
      arrival_delay: 0,
      progress_percent: 0,
      actual_out: null,
    });
    expect(at('13:59').terminal_origin).toEqual(expect.any(String));
    expect(at('14:00').gate_origin).toEqual(expect.any(String));
    expect(at('14:00').gate_destination).toEqual(expect.any(String));
  });

  it('leaves the gate at 16:00', () => {
    expect(at('15:59')).toMatchObject({ status: 'Scheduled', actual_out: null });
    expect(at('16:00')).toMatchObject({
      status: 'Taxiing / Left Gate',
      actual_out: dec1('16:00'),
      estimated_off: dec1('16:15'),
      actual_off: null,
      progress_percent: 0,
    });
  });

  it('takes off at 16:15, its progress still 0 for 3 minutes', () => {
    expect(at('16:15')).toMatchObject({
      status: 'En Route / On Time',
      actual_off: dec1('16:15'),
      estimated_off: dec1('16:15'),
      progress_percent: 0,
      actual_runway_off: '1R',
      actual_runway_on: null,
    });
    expect(at('16:17').progress_percent).toBe(0);
    expect(at('16:18').progress_percent).toBe(4);
    expect(at('16:50').progress_percent).toBe(50);
  });

  it('has a baggage claim from 30 minutes before landing', () => {
    expect(at('16:54').baggage_claim).toBeNull();
    expect(at('16:55').baggage_claim).toEqual(expect.any(String));
  });

  it('lands at 17:25 and reaches the gate at 17:35', () => {
    expect(at('17:24')).toMatchObject({ status: 'En Route / On Time', progress_percent: 98 });
    expect(at('17:25')).toMatchObject({
      status: 'Landed / Taxiing',
      actual_on: dec1('17:25'),
      actual_runway_on: '24R',
      estimated_on: dec1('17:25'),
      estimated_in: dec1('17:35'),
      progress_percent: 100,
      actual_in: null,
    });
    expect(at('17:35')).toMatchObject({
      status: 'Arrived / Gate Arrival',
      actual_in: dec1('17:35'),
      arrival_delay: 0,
    });
  });
});

describe('delayed (L1.10–L1.13)', () => {
  const { at } = golden('delayed');

  it('moves the estimate when each delay is announced, not before', () => {
    expect(at('14:29')).toMatchObject({
      status: 'Scheduled',
      estimated_out: dec1('16:00'),
      departure_delay: 0,
    });
    expect(at('14:30')).toMatchObject({
      status: 'Scheduled / Delayed',
      estimated_out: dec1('16:25'),
      estimated_in: dec1('18:00'),
      departure_delay: 1500,
    });
    expect(at('15:24').estimated_out).toBe(dec1('16:25'));
    expect(at('15:25')).toMatchObject({ estimated_out: dec1('16:45'), departure_delay: 2700 });
  });

  it('is still at the gate past its scheduled time, then goes', () => {
    expect(at('16:00')).toMatchObject({ status: 'Scheduled / Delayed', actual_out: null });
    expect(at('16:44')).toMatchObject({ status: 'Scheduled / Delayed', actual_out: null });
    expect(at('16:45')).toMatchObject({ status: 'Taxiing / Left Gate', actual_out: dec1('16:45') });
    expect(at('17:00')).toMatchObject({
      status: 'En Route / Delayed',
      actual_off: dec1('17:00'),
      arrival_delay: 2700,
    });
    expect(at('18:20')).toMatchObject({
      status: 'Arrived / Gate Arrival',
      actual_in: dec1('18:20'),
    });
  });
});

describe('the other scenarios', () => {
  it('late-delay: past its time with nothing said, then 30 minutes (L1.14)', () => {
    const { at } = golden('late-delay');
    expect(at('16:04')).toMatchObject({
      status: 'Scheduled',
      estimated_out: dec1('16:00'),
      actual_out: null,
    });
    expect(at('16:05')).toMatchObject({
      status: 'Scheduled / Delayed',
      estimated_out: dec1('16:30'),
    });
    expect(at('16:30').actual_out).toBe(dec1('16:30'));
  });

  it('early: pushes back 5 minutes early and lands 20 minutes early (L1.15)', () => {
    const { at } = golden('early');
    expect(at('15:55')).toMatchObject({ actual_out: dec1('15:55'), departure_delay: -300 });
    expect(at('17:05')).toMatchObject({ actual_on: dec1('17:00'), status: 'Landed / Taxiing' });
    expect(at('17:10')).toMatchObject({ actual_in: dec1('17:10'), arrival_delay: -1500 });
  });

  it('gate-change: the departure gate at S − 45 min, the arrival gate halfway (L1.16–L1.17)', () => {
    const { at } = golden('gate-change');
    expect(at('15:15').gate_origin).not.toBe(at('15:14').gate_origin);
    expect(at('16:50').gate_destination).not.toBe(at('16:49').gate_destination);
    expect(at('15:15').gate_origin).toBe(at('18:00').gate_origin);
  });

  it('cancelled: from S − 2 h, and nothing happens after (L1.18)', () => {
    const { at } = golden('cancelled');
    expect(at('13:59')).toMatchObject({ status: 'Scheduled', cancelled: false });
    for (const time of ['14:00', '16:00', '16:20', '18:00']) {
      expect(at(time)).toMatchObject({
        status: 'Cancelled',
        cancelled: true,
        actual_out: null,
        actual_off: null,
        progress_percent: 0,
      });
    }
  });

  it('diverted: two records with one id from the diversion, the diversion’s landing (L1.19–L1.20)', () => {
    const { all } = golden('diverted');
    expect(all('16:56')).toHaveLength(1);
    const [diversion, original] = all('16:57');
    expect(diversion).toMatchObject({
      diverted: true,
      destination: { code: 'KSJC' },
      status: 'En Route / On Time',
      gate_destination: null,
    });
    expect(original).toMatchObject({
      fa_flight_id: diversion?.fa_flight_id,
      diverted: true,
      destination: { code: 'KLAX' },
      status: 'Diverted',
      actual_on: null,
    });
    const [landed, abandoned] = all('17:40');
    expect(landed).toMatchObject({
      status: 'Arrived / Gate Arrival',
      actual_on: dec1('17:27'),
      actual_in: dec1('17:37'),
      destination: { code: 'KSJC', timezone: 'America/Los_Angeles' },
    });
    expect(abandoned).toMatchObject({ status: 'Diverted', actual_on: null, actual_in: null });
  });

  it('runway-only: never a gate time (L1.21)', () => {
    const { at } = golden('runway-only');
    expect(at('16:05')).toMatchObject({ status: 'Scheduled', actual_out: null });
    expect(at('16:15')).toMatchObject({
      status: 'En Route / On Time',
      actual_out: null,
      actual_off: dec1('16:15'),
    });
    expect(at('18:00')).toMatchObject({
      status: 'Arrived / Gate Arrival',
      actual_out: null,
      actual_on: dec1('17:25'),
      actual_in: null,
    });
  });

  it('over the date line: SFO 22:55 local to Melbourne two local dates later (L1.24)', () => {
    const { at } = golden('on-time', {
      destination: 'YMML',
      departure: '2026-12-02T06:55:00Z',
      airMinutes: 917,
      taxiInMinutes: 8,
    });
    const arrived = at('2026-12-03T00:00:00Z');
    expect(arrived).toMatchObject({
      actual_out: '2026-12-02T06:55:00Z',
      actual_in: '2026-12-02T22:35:00Z',
      destination: { timezone: 'Australia/Melbourne' },
    });
    // 22:35Z is 09:35 on 3 Dec in Melbourne: two local dates after 1 Dec in San Francisco.
    expect(
      new Date(String(arrived.actual_in)).toLocaleDateString('en-CA', {
        timeZone: 'Australia/Melbourne',
      }),
    ).toBe('2026-12-03');
  });
});
