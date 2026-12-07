import { boundedBody, boundedDetail, MAX_BODY_BYTES, prefixOf } from './events.js';
import { diffOf } from './snapshot.js';

// What every trail writer leans on: tokens as 8 characters, sizes bounded,
// jsonb's refusal of NUL kept out, diffs field by field.

describe('the trail’s helpers', () => {
  it('shows a token as its first 8 characters', () => {
    expect(prefixOf('0123456789abcdef')).toBe('01234567');
    expect(prefixOf(null)).toBeNull();
  });

  it('keeps an answer as it came when it’s small, and the start of it, marked, when it’s not', () => {
    expect(boundedBody({ flights: [{ ident: 'UAL2012' }] })).toEqual({
      flights: [{ ident: 'UAL2012' }],
    });
    const big = boundedBody({ text: 'x'.repeat(MAX_BODY_BYTES) });
    expect(big).toMatchObject({ truncated: true, bytes: MAX_BODY_BYTES + 11 });
    expect(JSON.stringify(big).length).toBeLessThan(MAX_BODY_BYTES);
  });

  it('takes out what jsonb won’t hold, and bounds a detail too', () => {
    expect(boundedBody({ status: 'a\u0000b' })).toEqual({ status: 'ab' });
    expect(boundedDetail({ at: new Date('2026-11-28T03:00:00Z'), gone: undefined })).toEqual({
      at: '2026-11-28T03:00:00.000Z',
    });
    expect(boundedDetail({ body: 'x'.repeat(70 * 1024), push: 'alert' })).toMatchObject({
      truncated: true,
      keys: ['body', 'push'],
    });
  });

  it('diffs two states field by field, observedAt aside; nothing for a first sight', () => {
    expect(diffOf(null, { 'departure.gate': 'C71' })).toEqual([]);
    expect(
      diffOf(
        { 'departure.gate': 'C71', observedAt: '1', progressPercent: null },
        { 'departure.gate': 'C93', observedAt: '2', progressPercent: 40 },
      ),
    ).toEqual([
      { field: 'departure.gate', old: 'C71', new: 'C93' },
      { field: 'progressPercent', old: null, new: 40 },
    ]);
  });
});
