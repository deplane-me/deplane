import {
  freesAt,
  nextMonthStart,
  projectedMonthUsd,
  purposeLabel,
  refusalReason,
} from './breakdown.js';
import { DAY_MS, HOUR_MS, REFUSAL_MESSAGES } from './budget.js';
import { unitPriceOf } from './prices.js';

const reasonOf = (code: string | null, message: string | null) =>
  refusalReason(code, message).reason;

describe('where the spend goes', () => {
  it('names each purpose as the app shows it, and an unknown one as itself', () => {
    expect(purposeLabel('track').label).toBe('Tracking saved flights');
    expect(purposeLabel('search').label).toBe('Searches');
    // Airports' conditions are gone; a month's old calls for them still show.
    expect(purposeLabel('conditions').label).toBe('conditions');
    expect(purposeLabel('teleport')).toEqual({
      label: 'teleport',
      description: 'Calls made for “teleport”.',
    });
  });

  it('tells a refusal’s window from the ledger’s sentence', () => {
    expect(reasonOf('RATE_LIMITED', REFUSAL_MESSAGES.rateLimited)).toBe('RATE_LIMITED');
    expect(reasonOf('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.hour)).toBe('HOUR_CAP');
    expect(reasonOf('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.day)).toBe('DAY_CAP');
    expect(reasonOf('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.month)).toBe('MONTH_CAP');
    expect(reasonOf('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.searchShare)).toBe('SEARCH_SHARE');
    // A member's own share is theirs, not the server's month.
    expect(reasonOf('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.member)).toBe('MEMBER_CAP');
    // A sentence it doesn't know is the month's: the cap that has no window.
    expect(reasonOf('BUDGET_EXHAUSTED', null)).toBe('MONTH_CAP');
  });

  it('gives an error’s code beside ERROR, and none for a cap or the rate limit', () => {
    expect(refusalReason('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.day)).toEqual({
      reason: 'DAY_CAP',
      errorCode: null,
    });
    expect(refusalReason('RATE_LIMITED', null)).toEqual({
      reason: 'RATE_LIMITED',
      errorCode: null,
    });
    expect(refusalReason('PROVIDER_UNAVAILABLE', 'down')).toEqual({
      reason: 'ERROR',
      errorCode: 'PROVIDER_UNAVAILABLE',
    });
    // The trail's own ERROR, or no code at all, is an error with no code.
    expect(refusalReason('ERROR', 'boom')).toEqual({ reason: 'ERROR', errorCode: null });
    expect(refusalReason(null, null)).toEqual({ reason: 'ERROR', errorCode: null });
  });

  it('starts the month over at the next month’s UTC midnight, December into January', () => {
    expect(nextMonthStart(new Date('2026-11-27T20:00:00Z'))).toEqual(
      new Date('2026-12-01T00:00:00Z'),
    );
    expect(nextMonthStart(new Date('2026-12-31T23:59:59Z'))).toEqual(
      new Date('2027-01-01T00:00:00Z'),
    );
  });

  it('projects the month linearly from the time it has run', () => {
    // Half of November (15 of 30 days) gone, $1 spent: $2 for the month.
    expect(projectedMonthUsd(1, new Date('2026-11-16T00:00:00Z'))).toBeCloseTo(2, 9);
    // At its last instant, what's spent.
    expect(projectedMonthUsd(3, new Date('2026-11-30T23:59:59.999Z'))).toBeCloseTo(3, 6);
    // Ten minutes in, it counts an hour: 1 cent is 7.2 dollars over 720 hours.
    expect(projectedMonthUsd(0.01, new Date('2026-11-01T00:10:00Z'))).toBeCloseTo(7.2, 9);
    expect(projectedMonthUsd(0, new Date('2026-11-16T00:00:00Z'))).toBe(0);
  });

  it('frees a rolling window when its oldest paid call ages out', () => {
    const now = new Date('2026-11-27T20:00:00Z');
    // Out of the day already, then free (it doesn't count), then two paid.
    const charges = [
      { at: new Date('2026-11-26T19:00:00Z'), costUsd: 0.5 },
      { at: new Date('2026-11-27T08:00:00Z'), costUsd: 0 },
      { at: new Date('2026-11-27T10:00:00Z'), costUsd: 0.02 },
      { at: new Date('2026-11-27T19:30:00Z'), costUsd: 0.01 },
    ];
    expect(freesAt(charges, DAY_MS, now)).toEqual(new Date('2026-11-28T10:00:00Z'));
    expect(freesAt(charges, HOUR_MS, now)).toEqual(new Date('2026-11-27T20:30:00Z'));
    expect(freesAt([], HOUR_MS, now)).toBeUndefined();
  });

  it('prices an endpoint per result set, and none for one the list doesn’t have', () => {
    expect(unitPriceOf('/flights/{ident}')).toBe(0.005);
    expect(unitPriceOf('/nowhere')).toBeNull();
  });
});
