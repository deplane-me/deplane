import { shareUrl } from '../pairing/code.js';
import { friendSettingsOf } from './friend-settings.js';

describe('the friends’ settings', () => {
  it('let friends share, 10 phones a share, until the owner says otherwise', () => {
    expect(friendSettingsOf([])).toEqual({
      friendsCanShare: true,
      shareMaxUses: 10,
      memberMonthlyCapUsd: null,
    });
    expect(
      friendSettingsOf([
        { name: 'friends_can_share', value: 'off' },
        { name: 'share_max_uses', value: '3' },
        { name: 'member_monthly_cap_usd', value: '2.5' },
      ]),
    ).toEqual({ friendsCanShare: false, shareMaxUses: 3, memberMonthlyCapUsd: 2.5 });
    expect(
      friendSettingsOf([{ name: 'member_monthly_cap_usd', value: '' }]).memberMonthlyCapUsd,
    ).toBeNull();
  });

  it('ignore a share limit that isn’t one', () => {
    for (const value of ['0', '101', '2.5', 'many']) {
      expect(friendSettingsOf([{ name: 'share_max_uses', value }]).shareMaxUses).toBe(10);
    }
  });
});

describe('a share URL', () => {
  it('is deplane.me/join with the link’s query, and what the page shows, after the #', () => {
    expect(
      shareUrl('code=K7QM-3XPD-9T4B&invite=1&flight=UAL60-KSFO-2026-11-27', {
        fn: 'UA 60',
        from: 'SFO',
        to: 'MEL',
        fromCity: null,
        by: 'Sam',
      }),
    ).toBe(
      'https://deplane.me/join#code=K7QM-3XPD-9T4B&invite=1&flight=UAL60-KSFO-2026-11-27&fn=UA%2060&from=SFO&to=MEL&by=Sam',
    );
  });
});
