import { flightAwareKeyOf, keyHint, keyToTest, nextCaps, savedOf, SETTING } from './settings.js';

const CAPS = { capUsd: 5, dayCapUsd: 2, hourCapUsd: 0.5 };

describe('a FlightAware key', () => {
  it('is what was typed, trimmed', () => {
    expect(flightAwareKeyOf('  abcDEF123456789xyz \n', 'empty')).toBe('abcDEF123456789xyz');
  });

  it('is never blank, spaced or too long (BAD_INPUT)', () => {
    expect(() => flightAwareKeyOf('   ', 'Type one.')).toThrow('Type one.');
    expect(() => flightAwareKeyOf('two words', 'x')).toThrow(/isn’t a FlightAware key/u);
    expect(() => flightAwareKeyOf('k'.repeat(201), 'x')).toThrow(/isn’t a FlightAware key/u);
  });

  it('to test is the one typed, else the one in use', () => {
    expect(keyToTest(' typed-key ', 'in-use')).toBe('typed-key');
    expect(keyToTest(null, 'in-use')).toBe('in-use');
    expect(() => keyToTest(null)).toThrow('No FlightAware key is set.');
    expect(() => keyToTest('', 'in-use')).toThrow('Type a FlightAware key to test.');
  });

  it('shows only its last 4, and nothing of a short one', () => {
    expect(keyHint('abcdefghijkl8Q2c')).toBe('…8Q2c');
    expect(keyHint('short-key')).toBe('…');
  });
});

describe('the caps', () => {
  it('change what’s given and keep the rest', () => {
    expect(nextCaps(CAPS, { dailyUsd: 3 })).toEqual({ ...CAPS, dayCapUsd: 3 });
    expect(nextCaps(CAPS, { monthlyUsd: 10, hourlyUsd: null })).toEqual({ ...CAPS, capUsd: 10 });
  });

  it('are rounded to the tenth of a cent', () => {
    expect(nextCaps(CAPS, { hourlyUsd: 0.123_456 }).hourCapUsd).toBe(0.123);
  });

  it('may turn the daily and hourly off with 0, never the monthly', () => {
    expect(nextCaps(CAPS, { dailyUsd: 0, hourlyUsd: 0 })).toEqual({
      capUsd: 5,
      dayCapUsd: 0,
      hourCapUsd: 0,
    });
    expect(() => nextCaps(CAPS, { monthlyUsd: 0 })).toThrow('The monthly cap must be over $0.');
  });

  it('fit inside each other', () => {
    expect(() => nextCaps(CAPS, { dailyUsd: 6 })).toThrow(
      'The daily cap can’t be more than the monthly cap.',
    );
    expect(() => nextCaps(CAPS, { hourlyUsd: 3 })).toThrow(
      'The hourly cap can’t be more than the daily cap.',
    );
    expect(() => nextCaps({ ...CAPS, dayCapUsd: 0 }, { hourlyUsd: 6 })).toThrow(
      'The hourly cap can’t be more than the monthly cap.',
    );
    // With the daily off, the hourly answers only to the monthly.
    expect(nextCaps({ ...CAPS, dayCapUsd: 0 }, { hourlyUsd: 4 }).hourCapUsd).toBe(4);
  });

  it('are dollars: never below 0, over $1000, or not a number', () => {
    expect(() => nextCaps(CAPS, { hourlyUsd: -1 })).toThrow('The hourly cap can’t be below $0.');
    expect(() => nextCaps(CAPS, { monthlyUsd: 1001 })).toThrow(
      'The monthly cap can’t be over $1000.',
    );
    expect(() => nextCaps(CAPS, { dailyUsd: Number.NaN })).toThrow(
      'The daily cap must be a number of dollars.',
    );
  });
});

describe('the saved settings', () => {
  it('are read from their rows, skipping any that don’t read', () => {
    expect(
      savedOf([
        { name: SETTING.key, value: 'saved-key' },
        { name: SETTING.monthly, value: '12.5' },
        { name: SETTING.daily, value: 'lots' },
        { name: SETTING.hourly, value: '0' },
      ]),
    ).toEqual({ key: 'saved-key', caps: { capUsd: 12.5, hourCapUsd: 0 } });
    expect(savedOf([{ name: SETTING.monthly, value: '0' }])).toEqual({
      key: undefined,
      caps: {},
    });
  });
});
