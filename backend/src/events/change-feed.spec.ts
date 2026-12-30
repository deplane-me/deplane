import { ChangeFeed, COALESCE_MS, isServerWide, type Topic, topicsOf } from './change-feed.js';

/** A stream's stand-in: what it was told, and whether it was ended. */
function listen(feed: ChangeFeed, dataSource?: string) {
  const told: Topic[][] = [];
  const end = vi.fn<() => void>();
  const unsubscribe = feed.subscribe({
    dataSource,
    changed: (topics) => {
      told.push(topics);
    },
    end,
  });
  return { told, end, unsubscribe };
}

describe('the change feed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tells a burst once, after the wait, with every topic in it', () => {
    const feed = new ChangeFeed();
    const { told } = listen(feed, 'live');
    feed.publish('live', ['flights', 'audit']);
    feed.publish('live', ['usage', 'audit']);
    vi.advanceTimersByTime(COALESCE_MS - 1);
    expect(told).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(told).toEqual([['audit', 'flights', 'usage']]);
    feed.publish('live', ['audit']);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(told).toEqual([['audit', 'flights', 'usage'], ['audit']]);
  });

  it('tells a stream its own data source’s changes, and every data source’s', () => {
    const feed = new ChangeFeed();
    const live = listen(feed, 'live');
    const preview = listen(feed, 'preview');
    const all = listen(feed);
    feed.publish('preview', ['flights']);
    feed.publish(undefined, ['iroh']);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(live.told).toEqual([['iroh']]);
    expect(preview.told).toEqual([['flights'], ['iroh']]);
    expect(all.told).toEqual([['flights'], ['iroh']]);
  });

  it('stops telling a stream that went, and ends the rest when the app stops', () => {
    const feed = new ChangeFeed();
    const gone = listen(feed, 'live');
    const staying = listen(feed, 'live');
    gone.unsubscribe();
    expect(feed.size).toBe(1);
    feed.publish('live', ['audit']);
    feed.close();
    vi.advanceTimersByTime(COALESCE_MS);
    expect(gone.told).toEqual([]);
    expect(staying.told).toEqual([]);
    expect(staying.end).toHaveBeenCalledOnce();
    expect(gone.end).not.toHaveBeenCalled();
    expect(feed.size).toBe(0);
  });

  it('names what an audit event changes', () => {
    expect(topicsOf('provider.call')).toEqual(['usage', 'audit']);
    expect(topicsOf('provider.refused')).toEqual(['usage', 'audit']);
    expect(topicsOf('flight.saved')).toEqual(['flights', 'audit']);
    expect(topicsOf('flight.removed')).toEqual(['flights', 'audit']);
    expect(topicsOf('ingest')).toEqual(['flights', 'audit']);
    expect(topicsOf('poll.planned')).toEqual(['flights', 'audit']);
    expect(topicsOf('pairing.redeemed')).toEqual(['phones', 'audit']);
    expect(topicsOf('device.registered')).toEqual(['phones', 'audit']);
    expect(topicsOf('trial.started')).toEqual(['phones', 'audit']);
    expect(isServerWide('trial.started')).toBe(true);
    expect(topicsOf('push.queued')).toEqual(['audit']);
    expect(topicsOf('client.app_opened')).toEqual(['audit']);
  });

  it('tells a flight’s change to the users it’s about, and a member only their flights', () => {
    const feed = new ChangeFeed();
    const heard = (userId: string, member: boolean) => {
      const told: Topic[][] = [];
      feed.subscribe({
        dataSource: 'live',
        userId,
        member,
        changed: (topics) => {
          told.push(topics);
        },
        end: vi.fn<() => void>(),
      });
      return told;
    };
    const owner = heard('owner', false);
    const sam = heard('sam', true);
    const ana = heard('ana', true);
    feed.publish('live', ['flights', 'audit'], new Set(['sam']));
    feed.publish('live', ['usage', 'audit']);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(owner).toEqual([['audit', 'usage']]);
    expect(sam).toEqual([['flights']]);
    expect(ana).toEqual([]);
    // About no one in particular (no leg, no key): everyone's.
    feed.publish('live', ['flights', 'audit'], new Set(['sam']));
    feed.publish('live', ['flights', 'audit']);
    vi.advanceTimersByTime(COALESCE_MS);
    expect(ana).toEqual([['flights']]);
    expect(owner.at(-1)).toEqual(['audit', 'flights']);
  });

  it('tells Settings’ and pairing’s changes to every data source, a flight’s to its own', () => {
    expect(isServerWide('settings.changed')).toBe(true);
    expect(isServerWide('pairing.redeemed')).toBe(true);
    expect(isServerWide('pairing.revoked')).toBe(true);
    expect(isServerWide('device.registered')).toBe(false);
    expect(isServerWide('flight.saved')).toBe(false);
  });
});
