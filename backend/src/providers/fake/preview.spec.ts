import { flightOn } from './catalog.js';
import { previewDayOf, type PreviewPick, previewPicks } from './preview.js';
import { TEMPLATES } from './templates.js';

// The preview's flights, picked from the catalog relative to the clock: the same
// cases whenever it's asked, each in its interesting state then.

const ids = (picks: PreviewPick[]) =>
  picks.map(
    (pick) =>
      `${pick.why}: ${pick.airlineIcao}${pick.flightNumber}-${pick.originIcao}-${pick.localDepartureDate}`,
  );

/** The catalog's flight a pick names. */
function flightOf(pick: PreviewPick) {
  const template = TEMPLATES.find(
    (each) =>
      each.airline === pick.airlineIcao &&
      each.number === pick.flightNumber &&
      each.origin === pick.originIcao,
  );
  if (template === undefined) {
    throw new Error(`no template for ${pick.flightNumber}`);
  }
  return flightOn(template, pick.localDepartureDate);
}

describe('the preview’s flights', () => {
  it('turns its day at midnight in San Francisco', () => {
    expect(previewDayOf(new Date('2026-11-28T07:59:00Z'))).toBe('2026-11-27');
    expect(previewDayOf(new Date('2026-11-28T08:00:00Z'))).toBe('2026-11-28');
  });

  it('at noon in San Francisco: UA 60 still over the Pacific, the rest of the day’s cases', () => {
    expect(ids(previewPicks(new Date('2026-11-27T20:00:00Z')))).toEqual([
      'in the air: UAL60-KSFO-2026-11-26',
      'delayed, gate changed: UAL2012-KEWR-2026-11-27',
      'later: UAL60-KSFO-2026-11-27',
      'diverted: ASA330-KSEA-2026-11-26',
      'cancelled: AAL100-KJFK-2026-11-27',
      'past: DAL671-KJFK-2026-11-25',
      'past: SWA1234-KMDW-2026-11-25',
    ]);
  });

  it('in the evening: Lisbon’s in the air, today’s diversion, UA 60 tonight', () => {
    // 6:30 PM in San Francisco.
    expect(ids(previewPicks(new Date('2026-11-28T02:30:00Z')))).toEqual([
      'in the air: TAP202-KEWR-2026-11-27',
      'delayed, gate changed: UAL2012-KEWR-2026-11-27',
      'later: UAL60-KSFO-2026-11-27',
      'diverted: ASA330-KSEA-2026-11-27',
      'cancelled: AAL100-KJFK-2026-11-27',
      'past: DAL671-KJFK-2026-11-25',
      'past: SWA1234-KMDW-2026-11-25',
    ]);
  });

  it('with nothing in the air, the next to take off', () => {
    // 10:40 PM in San Francisco: the last shuttle is down, UA 60 not yet off.
    const picks = previewPicks(new Date('2026-11-28T06:40:00Z'));
    expect(picks[0]).toMatchObject({
      why: 'in the air',
      airlineIcao: 'UAL',
      flightNumber: '60',
      localDepartureDate: '2026-11-27',
    });
    // And the later one is tomorrow's.
    expect(picks[2]).toMatchObject({ why: 'later', localDepartureDate: '2026-11-28' });
  });

  it('always has each case, in the state it’s there for, every hour of a week', () => {
    for (let hour = 0; hour < 24 * 7; hour += 1) {
      const now = new Date(Date.UTC(2026, 10, 27, hour, 17));
      const picks = previewPicks(now);
      expect(picks.map((pick) => pick.why)).toEqual([
        'in the air',
        'delayed, gate changed',
        'later',
        'diverted',
        'cancelled',
        'past',
        'past',
      ]);
      const [, delayed, later, diverted, cancelled, ...past] = picks.map((pick) => flightOf(pick));
      expect(delayed?.events.in.getTime()).toBeGreaterThan(now.getTime());
      expect(later?.scheduled.out.getTime()).toBeGreaterThan(now.getTime() + 3 * 3_600_000);
      expect(diverted?.diversion?.at.getTime()).toBeLessThanOrEqual(now.getTime());
      expect(cancelled?.scheduled.out.getTime()).toBeLessThanOrEqual(now.getTime() + 5 * 3_600_000);
      // Over more than a day before: in the log, not the list.
      for (const each of past) {
        expect(each.events.in.getTime()).toBeLessThan(now.getTime() - 24 * 3_600_000);
      }
    }
    // 168 hours of picks: seconds under coverage on a slow runner.
  }, 30_000);
});
