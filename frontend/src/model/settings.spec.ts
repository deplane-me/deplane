import {
  capsChange,
  capsText,
  capText,
  checkCaps,
  keyTestText,
  maskedKey,
  removeKeyText,
} from './settings.ts';

const OK = { monthly: '5.00', daily: '2', hourly: '0.50' };

describe('the caps as typed', () => {
  it('are dollars, "$" or not', () => {
    expect(checkCaps({ monthly: '$5', daily: ' 2.5 ', hourly: '.125' })).toEqual({
      ok: true,
      caps: { monthly: 5, daily: 2.5, hourly: 0.125 },
    });
  });

  it('say what’s wrong with each field', () => {
    expect(checkCaps({ monthly: 'lots', daily: '-1', hourly: '0.0001' })).toEqual({
      ok: false,
      errors: {
        monthly: 'Type the monthly cap in dollars, like 0.50.',
        daily: 'Type the daily cap in dollars, like 0.50.',
        hourly: 'Type the hourly cap in dollars, like 0.50.',
      },
    });
    expect(checkCaps({ ...OK, monthly: '0' })).toEqual({
      ok: false,
      errors: { monthly: 'The monthly cap must be over $0.' },
    });
    expect(checkCaps({ ...OK, daily: '1001' })).toEqual({
      ok: false,
      errors: { daily: 'The daily cap can’t be over $1000.' },
    });
  });

  it('fit inside each other, 0 turning the daily and hourly off', () => {
    expect(checkCaps({ ...OK, daily: '6' })).toEqual({
      ok: false,
      errors: { daily: 'The daily cap can’t be more than the monthly cap.' },
    });
    expect(checkCaps({ ...OK, hourly: '3' })).toEqual({
      ok: false,
      errors: { hourly: 'The hourly cap can’t be more than the daily cap.' },
    });
    expect(checkCaps({ ...OK, daily: '0', hourly: '6' })).toEqual({
      ok: false,
      errors: { hourly: 'The hourly cap can’t be more than the monthly cap.' },
    });
    expect(checkCaps({ ...OK, daily: '0', hourly: '0' }).ok).toBe(true);
  });
});

describe('the caps in their fields', () => {
  it('show cents, or as many places as they have', () => {
    expect([5, 0.5, 0.005, 12.25].map((value) => capText(value))).toEqual([
      '5.00',
      '0.50',
      '0.005',
      '12.25',
    ]);
    expect(capsText({ monthlyCapUsd: 5, dailyCapUsd: 2, hourlyCapUsd: 0.5 })).toEqual({
      monthly: '5.00',
      daily: '2.00',
      hourly: '0.50',
    });
  });

  it('send only what changed', () => {
    const before = { monthly: 5, daily: 2, hourly: 0.5 };
    expect(capsChange(before, { ...before, daily: 3 })).toEqual({ dailyCapUsd: 3 });
    expect(capsChange(before, before)).toEqual({});
  });
});

describe('the key', () => {
  it('is shown by its last 4 only', () => {
    expect(maskedKey('…8Q2c')).toBe('•••••••• 8Q2c');
    expect(maskedKey('…')).toBe('••••••••');
    expect(maskedKey(null)).toBe('No key set');
  });

  it('test says what FlightAware said', () => {
    expect(
      keyTestText({
        outcome: 'ACCEPTED',
        message: 'FlightAware accepted the key.',
        monthCostUsd: 1.42,
      }),
    ).toBe('The key works. FlightAware says $1.42 used this month.');
    expect(keyTestText({ outcome: 'ACCEPTED', message: 'x', monthCostUsd: null })).toBe(
      'The key works.',
    );
    expect(keyTestText({ outcome: 'REFUSED', message: 'FlightAware refused the key (401).' })).toBe(
      'FlightAware refused the key (401).',
    );
  });

  it('removed, falls back to the environment’s key, or else to Preview flights', () => {
    expect(removeKeyText(true)).toMatch(/goes back to the key in its environment \(AEROAPI_KEY\)/u);
    expect(removeKeyText(false)).toBe(
      'Your real flights stop updating, and the server falls back to made-up Preview flights until you add a key again.',
    );
  });
});
