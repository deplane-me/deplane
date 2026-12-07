import {
  apiKeys,
  isPhone,
  keyName,
  lastSeen,
  madeText,
  pairedPhones,
  phoneName,
  seenStatus,
  usedText,
} from './phones.ts';

describe('paired phones', () => {
  const devices = [
    { name: 'phone: Dale’s iPhone', current: false, lastUsedAt: '2026-11-15T10:00:00Z' },
    { name: 'mac-app', current: false, lastUsedAt: '2026-11-15T11:00:00Z' },
    { name: 'cli', current: true, lastUsedAt: '2026-11-15T11:30:00Z' },
    { name: 'iPad', current: false, lastUsedAt: null, paired: true },
    { name: 'cli on build-box', current: false, lastUsedAt: '2026-11-15T12:00:00Z' },
    { name: 'phone', current: false, lastUsedAt: null },
  ];

  it('are the keys a pairing made, or named as it names them: not the CLI’s, the asker’s or the Mac app’s', () => {
    expect(pairedPhones(devices).map((device) => phoneName(device))).toEqual([
      'Dale’s iPhone',
      'iPad',
      'A phone',
    ]);
    expect(isPhone({ name: 'phonebook-sync', current: false })).toBe(false);
    expect(isPhone({ name: 'Home Assistant', current: false, paired: false })).toBe(false);
    // A browser that signed in with a code: a key, not a phone.
    expect(isPhone({ name: 'browser: Web browser (Firefox)', current: false, paired: true })).toBe(
      false,
    );
  });

  it('leave the rest as API keys, never the one asking', () => {
    expect(apiKeys(devices).map((device) => keyName(device))).toEqual([
      'Deplane Server (Mac app)',
      'cli on build-box',
    ]);
  });

  it('were last seen when any of them last asked: a CLI key’s use isn’t a phone’s', () => {
    expect(lastSeen(devices)).toEqual(new Date('2026-11-15T10:00:00Z'));
    expect(lastSeen([])).toBeNull();
  });

  it('are named without the pairing’s prefix', () => {
    expect(phoneName({ name: 'phone:  Sam’s iPhone ' })).toBe('Sam’s iPhone');
    expect(phoneName({ name: 'phone:' })).toBe('A phone');
    expect(phoneName({ name: 'Kitchen iPad' })).toBe('Kitchen iPad');
  });
});

describe('a phone’s last contact', () => {
  const now = new Date('2026-11-30T12:00:00Z');

  it('is green within a day, grey after, amber past 3 days', () => {
    expect(seenStatus('2026-11-30T11:59:00Z', now)).toEqual({ text: 'Seen 1 min ago', tone: 'ok' });
    expect(seenStatus('2026-11-29T23:00:00Z', now)).toEqual({ text: 'Seen 13 h ago', tone: 'ok' });
    expect(seenStatus('2026-11-28T12:00:00Z', now)).toEqual({
      text: 'Seen 2 days ago',
      tone: 'neutral',
    });
    expect(seenStatus('2026-11-26T12:00:00Z', now)).toEqual({
      text: 'Seen 4 days ago',
      tone: 'late',
    });
    expect(seenStatus(null, now)).toEqual({ text: 'Never seen', tone: 'neutral' });
  });

  it('and a key’s last use, in words', () => {
    expect(usedText('2026-11-30T11:56:00Z', now)).toBe('Used 4 min ago');
    expect(usedText(undefined, now)).toBe('Never used');
  });

  it('with when it was paired or made', () => {
    expect(madeText('2026-11-03T15:00:00Z', true)).toBe('Paired Nov 3');
    expect(madeText('2026-11-29T15:00:00Z', false)).toBe('Made Nov 29');
    expect(madeText('', true)).toBe('');
  });
});
