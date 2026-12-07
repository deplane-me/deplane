import { releaseUrl, updatesText, upgradeSteps, versionParts } from './version.ts';

describe('the Version row', () => {
  it('links a release to its release page', () => {
    expect(versionParts('0.2.0', '0.2.0')).toEqual([
      { text: '0.2.0', href: 'https://github.com/deplane-me/deplane/releases/tag/v0.2.0' },
    ]);
  });

  it('links a build of main to its commit', () => {
    expect(versionParts('0.2.1-dev', '95-81a4937')).toEqual([
      { text: '0.2.1-dev', href: null },
      { text: '95-81a4937', href: 'https://github.com/deplane-me/deplane/commit/81a4937' },
    ]);
  });

  it('links nothing for a build by hand, or one it can’t tell', () => {
    expect(versionParts('0.2.0', 'unknown')).toEqual([
      { text: '0.2.0', href: null },
      { text: 'build unknown', href: null },
    ]);
    expect(versionParts('unknown', 'unknown')).toEqual([{ text: 'unknown', href: null }]);
    // The Mac app's build is its own: "0.1.0 (202612062221)".
    expect(versionParts('0.1.0', '0.1.0 (202612062221)')).toEqual([
      { text: '0.1.0', href: null },
      { text: 'build 0.1.0 (202612062221)', href: null },
    ]);
  });

  it('names a release’s page by its tag', () => {
    expect(releaseUrl('1.2.3')).toBe('https://github.com/deplane-me/deplane/releases/tag/v1.2.3');
  });
});

describe('the Updates row', () => {
  it('says where the server stands, in a tone', () => {
    expect(updatesText('UP_TO_DATE', '0.2.0')).toEqual({ text: 'Up to date', tone: 'ok' });
    expect(updatesText('AVAILABLE', '0.3.0')).toEqual({ text: '0.3.0 available', tone: 'late' });
    expect(updatesText('AVAILABLE', null).text).toBe('A newer release available');
    // Counted in releases, never merges.
    expect(updatesText('AVAILABLE', '0.3.0', 2)).toEqual({
      text: '2 releases behind — 0.3.0 available',
      tone: 'late',
    });
    expect(updatesText('AVAILABLE', '0.2.0', 1).text).toBe('1 release behind — 0.2.0 available');
    expect(updatesText('AHEAD', '0.2.0')).toEqual({ text: 'Ahead of latest release', tone: 'air' });
    expect(updatesText('CHECKING', null).text).toBe('Checking…');
    expect(updatesText('OFF', null).text).toBe('Off');
    expect(updatesText('UNKNOWN', null)).toEqual({ text: 'Couldn’t check', tone: 'neutral' });
    // A status from a newer server.
    expect(updatesText('SOMETHING_NEW', null).text).toBe('Couldn’t check');
  });

  it('gives each platform’s steps to take a release', () => {
    expect(upgradeSteps('docker', '0.3.0')).toContainEqual({
      command: 'docker compose pull && docker compose up -d',
    });
    expect(upgradeSteps('kubernetes', '0.3.0')).toEqual([
      { words: 'On latest, restart it to pull the new image:' },
      { command: 'kubectl -n deplane rollout restart deploy/deplane' },
      { words: 'On a pinned tag, change it to 0.3.0 and apply.' },
    ]);
    expect(upgradeSteps('macos', '0.3.0')).toEqual([
      {
        words:
          'Deplane Server updates itself: Check for Updates… in its menu, or let it install the update.',
      },
    ]);
    expect(upgradeSteps('other', '0.3.0')).toEqual([
      { words: 'Update what it runs from, then restart it.' },
    ]);
  });
});
