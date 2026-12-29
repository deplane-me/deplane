import { emptyTimes } from '../providers/observation.js';
import { historyOf, type PastLeg } from './history.js';

const arrived = (date: string, lateMinutes: number, blockMinutes: number): PastLeg => {
  const scheduledIn = new Date(`${date}T20:00:00Z`);
  const actualIn = new Date(scheduledIn.getTime() + lateMinutes * 60_000);
  return {
    localDepartureDate: date,
    phase: 'arrived',
    times: {
      ...emptyTimes(),
      scheduledIn,
      actualIn,
      actualOut: new Date(actualIn.getTime() - blockMinutes * 60_000),
    },
  };
};

describe('historyOf', () => {
  it('is null until something is stored', () => {
    expect(historyOf([])).toBeNull();
    expect(
      historyOf([{ localDepartureDate: '2026-11-01', phase: 'en_route', times: emptyTimes() }]),
    ).toBeNull();
  });

  it('lists the minutes late, oldest first, with cancellations as null', () => {
    const history = historyOf([
      arrived('2026-11-03', 12, 180),
      { localDepartureDate: '2026-11-02', phase: 'cancelled', times: emptyTimes() },
      arrived('2026-11-01', -4, 170),
      { localDepartureDate: '2026-11-04', phase: 'diverted', times: emptyTimes() },
    ]);
    expect(history).toEqual({
      delays: [-4, null, 12],
      usualMinutes: 175,
      divertedCount: 1,
      diverted: 1,
    });
  });

  it('keeps the last 60 days', () => {
    const legs = Array.from({ length: 70 }, (_, day) =>
      arrived(new Date(Date.UTC(2026, 8, 1 + day)).toISOString().slice(0, 10), day, 180),
    );
    const history = historyOf(legs);
    expect(history?.delays).toHaveLength(60);
    expect(history?.delays[0]).toBe(10);
    expect(history?.usualMinutes).toBe(180);
  });
});
