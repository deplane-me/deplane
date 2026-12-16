import {
  checkMemberCap,
  checkShareMaxUses,
  flightText,
  inviteState,
  inviteTitle,
  personDetail,
  redemptionText,
} from './people.ts';

const NOW = new Date('2026-11-28T07:30:00Z');

const invite = {
  kind: 'INVITE' as const,
  name: 'Sam',
  flightId: null,
  createdBy: { name: 'Owner' },
  expiresAt: '2026-12-05T07:00:00Z',
  revokedAt: null,
  maxUses: 1,
  uses: 0,
  open: true,
};

const share = {
  ...invite,
  kind: 'SHARE' as const,
  name: null,
  flightId: 'UAL60-KSFO-2026-11-27',
  createdBy: { name: 'Alex' },
  maxUses: 10,
  uses: 3,
};

describe('invites and shares', () => {
  it('are named for whom, or for the flight and who shared it', () => {
    expect(inviteTitle(invite)).toBe('Invite for Sam');
    expect(inviteTitle({ ...invite, name: null })).toBe('Invite for a friend');
    expect(inviteTitle(share)).toBe('UAL60 from KSFO, Nov 27, shared by Alex');
    expect(inviteTitle({ ...share, flightId: null })).toBe('A flight, shared by Alex');
  });

  it('read a flight id as people do, or leave one they can’t', () => {
    expect(flightText('UAL60-KSFO-2026-11-27')).toBe('UAL60 from KSFO, Nov 27');
    expect(flightText('odd')).toBe('odd');
    expect(flightText('UAL60-KSFO-soon')).toBe('UAL60-KSFO-soon');
  });

  it('say whether they’re open, and why not', () => {
    expect(inviteState(invite, NOW)).toEqual({ text: 'Open until Dec 5', tone: 'ok' });
    expect(inviteState(share, NOW)).toEqual({
      text: 'Open until Dec 5 · 7 of 10 left',
      tone: 'ok',
    });
    expect(
      inviteState({ ...invite, open: false, revokedAt: '2026-11-27T10:00:00Z' }, NOW).text,
    ).toBe('Revoked Nov 27');
    expect(inviteState({ ...invite, open: false, uses: 1 }, NOW).text).toBe('Used');
    expect(inviteState({ ...share, open: false, uses: 10 }, NOW).text).toBe('All used');
    expect(inviteState({ ...invite, open: false, expiresAt: '2026-11-27T07:00:00Z' }, NOW)).toEqual(
      { text: 'Expired Nov 27', tone: 'neutral' },
    );
    expect(inviteState({ ...invite, open: false }, NOW).text).toBe('Closed');
  });

  it('say who joined, or followed with a phone already here', () => {
    const redemption = { user: { name: 'Sam' }, redeemedAt: '2026-11-04T10:00:00Z', newUser: true };
    expect(redemptionText(redemption)).toBe('Sam joined Nov 4');
    expect(redemptionText({ ...redemption, newUser: false })).toBe('Sam followed Nov 4');
  });
});

describe('people', () => {
  const owner = { role: 'OWNER' as const, createdAt: '2026-11-01T00:00:00Z', deviceCount: 2 };

  it('say who owns it, when each joined, how many devices, or that they were removed', () => {
    expect(personDetail(owner)).toBe('Owner · 2 devices');
    expect(
      personDetail({ ...owner, role: 'MEMBER', createdAt: '2026-11-03T12:00:00Z', deviceCount: 1 }),
    ).toBe('Joined Nov 3 · 1 device');
    expect(
      personDetail({
        ...owner,
        role: 'MEMBER',
        removedAt: '2026-11-05T12:00:00Z',
        deviceCount: 0,
      }),
    ).toBe('Removed Nov 5');
  });

  it('take a share’s limit as a whole number from 1 to 100', () => {
    expect(checkMemberCap('')).toEqual({ ok: true, value: null });
    expect(checkMemberCap(' $2.50 ')).toEqual({ ok: true, value: 2.5 });
    expect(checkMemberCap('0')).toEqual({ ok: true, value: 0 });
    for (const bad of ['-1', 'lots']) {
      expect(checkMemberCap(bad).ok).toBe(false);
    }
    expect(checkShareMaxUses(' 12 ')).toEqual({ ok: true, value: 12 });
    expect(checkShareMaxUses('1')).toEqual({ ok: true, value: 1 });
    expect(checkShareMaxUses('100')).toEqual({ ok: true, value: 100 });
    for (const bad of ['', '0', '101', '2.5', 'ten']) {
      expect(checkShareMaxUses(bad)).toEqual({ ok: false, error: 'A whole number from 1 to 100.' });
    }
  });
});
