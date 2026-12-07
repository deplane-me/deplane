import { activityDays } from './activity.js';

// The trail counted by day: made-up counts, as the reader's GROUP BY gives them.

describe('the daily activity', () => {
  it('has every day, oldest first, even with nothing in it', () => {
    const days = activityDays([], '2026-11-28', 3);
    expect(days.map((day) => day.date)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30']);
    expect(days[0]).toEqual({
      date: '2026-11-28',
      polls: 0,
      pollsRefused: 0,
      pollsFailed: 0,
      pushesSent: 0,
      pushesFailed: 0,
      clientEvents: 0,
      appOpens: 0,
    });
  });

  it('counts polls by how they ended, pushes by what APNs said, and the phone’s reports', () => {
    const [day] = activityDays(
      [
        { date: '2026-11-28', kind: 'poll.finished', outcome: 'ok', count: 10 },
        { date: '2026-11-28', kind: 'poll.finished', outcome: 'not found', count: 1 },
        { date: '2026-11-28', kind: 'poll.finished', outcome: 'refused', count: 2 },
        { date: '2026-11-28', kind: 'poll.finished', outcome: 'failed', count: 3 },
        { date: '2026-11-28', kind: 'poll.finished', outcome: 'error', count: 1 },
        { date: '2026-11-28', kind: 'apns.attempt', outcome: 'sent', count: 5 },
        { date: '2026-11-28', kind: 'apns.attempt', outcome: 'retry', count: 4 },
        { date: '2026-11-28', kind: 'apns.attempt', outcome: 'dropped', count: 1 },
        { date: '2026-11-28', kind: 'apns.attempt', outcome: 'failed', count: 1 },
        { date: '2026-11-28', kind: 'client.push_received', outcome: null, count: 4 },
        { date: '2026-11-28', kind: 'client.app_opened', outcome: null, count: 2 },
        // Not counted: the rest of the trail.
        { date: '2026-11-28', kind: 'ingest', outcome: null, count: 9 },
      ],
      '2026-11-28',
      1,
    );
    expect(day).toEqual({
      date: '2026-11-28',
      polls: 17,
      pollsRefused: 2,
      pollsFailed: 4,
      pushesSent: 5,
      pushesFailed: 2,
      clientEvents: 6,
      appOpens: 2,
    });
  });

  it('leaves out days before the first or after the last', () => {
    const days = activityDays(
      [
        { date: '2026-11-27', kind: 'poll.finished', outcome: 'ok', count: 1 },
        { date: '2026-11-29', kind: 'poll.finished', outcome: 'ok', count: 2 },
        { date: '2026-11-30', kind: 'poll.finished', outcome: 'ok', count: 4 },
      ],
      '2026-11-28',
      2,
    );
    expect(days.map((day) => day.polls)).toEqual([0, 2]);
  });
});
