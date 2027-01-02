import type { AuditEventLike } from './events.ts';
import { byDay, FEED_FILTERS, feedKinds, feedLine, feedLines, pollingStatus } from './feed.ts';

const UA60 = { id: 'UAL60-KSFO-2026-11-27', airline: { iata: 'UA', icao: 'UAL' }, number: '60' };

const event = (kind: string, detail: Record<string, unknown> = {}, more = {}): AuditEventLike => ({
  id: kind,
  at: '2026-11-30T15:00:00Z',
  kind,
  summary: '',
  detail: JSON.stringify(detail),
  ...more,
});

const lineAt = (iso: string) => ({
  id: iso,
  at: iso,
  text: '',
  trailing: '',
  tone: 'neutral' as const,
});

const nextAt = (iso: string, now: Date) =>
  pollingStatus([{ ...UA60, nextPollAt: iso }], undefined, now).text;

const line = (each: AuditEventLike) => {
  const said = feedLine(each, [UA60]);
  return said === null ? null : [said.text, said.trailing, said.tone];
};

describe('the activity feed', () => {
  it('tells a cap hit, by which cap and what it held back', () => {
    expect(
      line(
        event('provider.refused', {
          code: 'BUDGET_EXHAUSTED',
          purpose: 'track',
          message: 'This hour’s flight data budget is used up. Showing what’s stored for now.',
        }),
      ),
    ).toEqual(['The hourly cap held back a poll', 'cap', 'late']);
    expect(
      line(
        event('provider.refused', {
          code: 'BUDGET_EXHAUSTED',
          purpose: 'search',
          message: 'Searching is paused until next month, to keep the rest of the budget.',
        }),
      ),
    ).toEqual(['The search share held back a search', 'cap', 'late']);
    expect(
      line(event('provider.refused', { code: 'BUDGET_EXHAUSTED', message: 'This month’s …' })),
    ).toEqual(['The monthly cap held back a call', 'cap', 'late']);
    expect(
      line(event('provider.refused', { code: 'RATE_LIMITED', message: 'Too many …' })),
    ).toEqual(['The per-minute limit held back a call', 'cap', 'late']);
    expect(line(event('provider.refused', { code: 'ERROR', purpose: 'search' }))).toEqual([
      'Flight data call refused: a search',
      'refused',
      'broken',
    ]);
  });

  it('tells pairing, Settings and key tests', () => {
    expect(line(event('pairing.created'))).toEqual(['Pairing code made', '', 'neutral']);
    expect(line(event('pairing.redeemed'))).toEqual(['An iPhone paired', '', 'ok']);
    expect(line(event('pairing.refused', { reason: 'expired' }))).toEqual([
      'Pairing refused: an expired code',
      '',
      'late',
    ]);
    expect(line(event('pairing.refused', { reason: 'odd' }))?.[0]).toBe('Pairing refused: refused');
    expect(line(event('pairing.revoked', { name: 'phone: Dale’s iPhone' }))).toEqual([
      'Dale’s iPhone revoked',
      '',
      'neutral',
    ]);
    expect(line(event('settings.changed', {}, { summary: 'Monthly cap $5.00 → $10.00' }))).toEqual([
      'Settings: Monthly cap $5.00 → $10.00',
      '',
      'neutral',
    ]);
    expect(line(event('settings.key_tested', { outcome: 'accepted' }))).toEqual([
      'FlightAware accepted the key',
      'free',
      'ok',
    ]);
    expect(line(event('settings.key_tested', { outcome: 'refused' }))?.[2]).toBe('broken');
    expect(line(event('settings.key_tested', {}))?.[0]).toBe('FlightAware key tested');
    expect(line(event('push.test'))).toEqual(['Test notification sent', '', 'neutral']);
  });

  it('tells polls as the Overview does, and leaves out what isn’t worth a line', () => {
    const lines = feedLines(
      [
        event('poll.finished', { outcome: 'ok', costUsd: 0.005 }, { flightId: UA60.id }),
        event('poll.started'),
      ],
      [UA60],
    );
    expect(lines.map((each) => [each.text, each.trailing])).toEqual([['UA 60 polled', '$0.005']]);
  });

  it('tells a FlightAware clean-up: what it cleared, what started it, and a purge', () => {
    const run = (more: Record<string, unknown>) =>
      line(event('flightaware.retention', { run: 'sweep', retentionDays: 25, ...more }));
    expect(
      run({
        by: 'daily',
        counts: {
          observations: 12,
          flightStatuses: 4,
          flightState: 1,
          codeshares: 0,
          airportsExpired: 2,
          odd: 3,
        },
      }),
    ).toEqual([
      'FlightAware clean-up cleared 12 answers’ raw data, 4 flights’ FlightAware statuses, 1 flight’s gates, belt and aircraft, 2 airports reduced to their codes, 3 odd',
      'daily',
      'neutral',
    ]);
    expect(run({ by: 'start', counts: { observations: 0 } })).toEqual([
      'FlightAware clean-up: nothing over 25 days old',
      'start-up',
      'neutral',
    ]);
    expect(
      line(event('flightaware.retention', { run: 'sweep', by: 'cli', counts: {} }))?.slice(0, 2),
    ).toEqual(['FlightAware clean-up: nothing to clear', 'by hand']);
    expect(
      line(
        event('flightaware.retention', { run: 'purge', by: 'cli', counts: { observations: 1 } }),
      )?.[0],
    ).toBe('All FlightAware data purged: 1 answer’s raw data');
    expect(
      line(event('flightaware.retention', { run: 'purge-flights', counts: { flights: 0 } }))?.[0],
    ).toBe('All FlightAware data and every live flight purged: nothing was stored');
  });

  it('folds a day’s clean-ups that found nothing into one line, newest kept', () => {
    const nothing = (id: string, at: string) => ({
      ...event('flightaware.retention', {
        run: 'sweep',
        by: 'start',
        retentionDays: 25,
        counts: {},
      }),
      id,
      at,
    });
    const now = new Date('2026-11-30T20:00:00Z');
    const days = byDay(
      feedLines(
        [
          nothing('a', '2026-11-30T18:00:00Z'),
          event(
            'poll.finished',
            { outcome: 'ok' },
            { flightId: UA60.id, id: 'p', at: '2026-11-30T17:00:00Z' },
          ),
          nothing('b', '2026-11-30T12:00:00Z'),
          nothing('c', '2026-11-30T09:43:00Z'),
          nothing('d', '2026-11-29T09:43:00Z'),
        ],
        [UA60],
      ),
      now,
      'America/New_York',
    );
    expect(days.map((day) => [day.day, day.lines.map((each) => [each.id, each.text])])).toEqual([
      [
        'Today',
        [
          ['a', 'FlightAware clean-up: nothing over 25 days old (3 runs)'],
          ['p', 'UA 60 polled'],
        ],
      ],
      ['Yesterday', [['d', 'FlightAware clean-up: nothing over 25 days old']]],
    ]);
  });

  it('asks for the kinds each filter shows', () => {
    expect(FEED_FILTERS.map((filter) => feedKinds(filter).length)).toEqual([15, 5, 2, 5, 2, 1]);
    expect(feedKinds('Settings')).toEqual(['settings.changed', 'settings.key_tested']);
    // FlightAware's clean-ups are their own filter, not Polls'.
    expect(feedKinds('Clean-ups')).toEqual(['flightaware.retention']);
    expect(feedKinds('Polls')).not.toContain('flightaware.retention');
  });

  it('groups lines by local day, newest first', () => {
    const now = new Date('2026-11-30T20:00:00Z');
    const days = byDay(
      [
        lineAt('2026-11-30T19:00:00Z'),
        lineAt('2026-11-30T04:00:00Z'),
        lineAt('2026-11-29T20:00:00Z'),
        lineAt('2026-11-27T12:00:00Z'),
      ],
      now,
      'America/New_York',
    );
    expect(days.map((day) => [day.day, day.lines.length])).toEqual([
      ['Today', 1],
      ['Yesterday', 2],
      ['Fri, Nov 27', 1],
    ]);
  });
});

describe('whether the server is polling', () => {
  const now = new Date('2026-11-30T15:00:00Z');

  it('says not, with nothing tracked: polls stop when the last flight is done', () => {
    expect(pollingStatus([], { exhausted: false }, now)).toEqual({
      text: 'Not polling: no flight is being tracked. Polls start when you save one.',
      tone: 'neutral',
    });
  });

  it('says paused when the month’s cap is spent', () => {
    expect(pollingStatus([UA60], { exhausted: true }, now).tone).toBe('late');
  });

  it('says not when a tracked flight has no poll planned', () => {
    expect(pollingStatus([{ ...UA60, nextPollAt: null }], undefined, now)).toEqual({
      text: 'Not polling: no poll is planned for the tracked flights.',
      tone: 'late',
    });
  });

  it('names the next poll: soon, now, or a time', () => {
    expect(nextAt('2026-11-30T15:04:00Z', now)).toBe('Polling: UA 60 next, in 4 min.');
    expect(nextAt('2026-11-30T14:59:00Z', now)).toBe('Polling: UA 60 next, now.');
    expect(nextAt('2026-11-30T17:00:00Z', now)).toMatch(
      /^Polling: UA 60 next, at \d{1,2}(:\d\d)? (AM|PM)\.$/u,
    );
  });
});
