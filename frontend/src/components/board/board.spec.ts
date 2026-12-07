import { capShare, dayStripScale, routeLabel } from './rules.ts';
import { capTone } from './tone.ts';

// The Board parts' rules, as plain functions. How they look is in Storybook
// (*.stories.tsx), which `npm test` renders too.

describe('capTone', () => {
  it('is ok under 80% of the cap', () => {
    expect(capTone(0, 5)).toBe('ok');
    expect(capTone(3.99, 5)).toBe('ok');
  });

  it('is late from 80%', () => {
    expect(capTone(4, 5)).toBe('late');
    expect(capTone(0.21, 0.25)).toBe('late');
  });

  it('is broken once the cap is reached, or passed', () => {
    expect(capTone(5, 5)).toBe('broken');
    expect(capTone(7, 5)).toBe('broken');
  });

  it('is neutral with no cap', () => {
    expect(capTone(3)).toBe('neutral');
    expect(capTone(3, 0)).toBe('neutral');
  });
});

describe('capShare', () => {
  it("is the cap's share, rounded, and never fills past the end", () => {
    expect(capShare(0.21, 0.25)).toEqual({ share: 0.84, percent: '84%' });
    expect(capShare(7, 5)).toEqual({ share: 1, percent: '140%' });
  });

  it('says there is no cap', () => {
    expect(capShare(3)).toEqual({ share: 0, percent: 'No cap' });
  });
});

describe('dayStripScale', () => {
  it('scales to the tallest day, leaving 12% headroom', () => {
    const { bars, capAt } = dayStripScale([{ value: 1 }, { value: 0.5 }], 112);
    expect(bars.map((bar) => bar.height)).toEqual([100, 50]);
    expect(capAt).toBeUndefined();
  });

  it('scales to the cap when it is above every day, and draws it', () => {
    const { bars, capAt } = dayStripScale([{ value: 0.1 }], 112, 0.25);
    expect(capAt).toBeCloseTo(100);
    expect(bars[0]?.height).toBeCloseTo(40);
    expect(bars[0]?.over).toBe(false);
  });

  it('marks a day at or over the cap', () => {
    const { bars } = dayStripScale([{ value: 0.25 }, { value: 0.3 }, { value: 0.2 }], 100, 0.25);
    expect(bars.map((bar) => bar.over)).toEqual([true, true, false]);
  });

  it('keeps a quiet day visible, and draws a day with no data full height', () => {
    const { bars } = dayStripScale([{ value: 10 }, { value: 0 }, { value: 0, none: true }], 200);
    expect(bars[1]?.height).toBe(2);
    expect(bars[2]?.height).toBe(200);
  });

  it('copes with nothing at all', () => {
    expect(dayStripScale([{ value: 0 }], 100).bars[0]?.height).toBe(2);
  });
});

describe('routeLabel', () => {
  it('says how far a flight has flown', () => {
    expect(routeLabel('EWR', 'SFO', 0.64)).toBe('EWR to SFO, 64% flown');
  });

  it('is just the route before departure', () => {
    expect(routeLabel('DEN', 'ORD')).toBe('DEN to ORD');
    expect(routeLabel('DEN', 'ORD', 0)).toBe('DEN to ORD');
  });
});
