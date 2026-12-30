import { Injectable } from '@nestjs/common';

import type { Kind } from '../audit/events.js';
import type { DataSource } from '../data-source.js';

/**
 * What a client shows that can change, as GET /api/events names it:
 * `flights` (the saved flights and their data), `usage` (the provider's
 * calls and spend), `phones` (paired devices and pairing codes), `iroh` (the
 * phone's connections), `audit` (the trail: every event).
 */
export type Topic = 'flights' | 'usage' | 'phones' | 'iroh' | 'audit';

/** What an audit event of a kind changes: the trail always, and what it's about. */
export function topicsOf(kind: Kind): Topic[] {
  // Settings' caps are usage's (Usage.capUsd …), and its key with them.
  if (kind.startsWith('provider.') || kind.startsWith('settings.')) {
    return ['usage', 'audit'];
  }
  if (
    kind.startsWith('poll.') ||
    kind === 'ingest' ||
    kind.startsWith('flight.') ||
    kind.startsWith('usual.')
  ) {
    return ['flights', 'audit'];
  }
  // The people on the server are its phones' too (the owner's People page).
  if (
    kind.startsWith('device.') ||
    kind.startsWith('pairing.') ||
    kind.startsWith('invite.') ||
    kind === 'trial.started' ||
    kind.startsWith('user.')
  ) {
    return ['phones', 'audit'];
  }
  return ['audit'];
}

/**
 * Whether an event of a kind is the server's own, not a data source's: Settings'
 * (the key, the caps) and pairing's (phones paired and revoked). Its topics
 * go to every data source's streams, so a web UI showing the preview still hears that
 * the key was set or a phone paired (setupStatus).
 */
export const isServerWide = (kind: Kind): boolean =>
  kind.startsWith('settings.') ||
  kind.startsWith('pairing.') ||
  kind.startsWith('invite.') ||
  kind === 'trial.started' ||
  kind.startsWith('user.');

/** A stream's end of the feed: told what changed (once per burst), and to end when the app stops. */
export interface Subscriber {
  /** Its data source's changes; undefined for every data source's. */
  dataSource?: DataSource;
  /**
   * Whose stream it is (docs/DESIGN.md, "Users"): told of `flights` only for
   * the flights that user has saved (or just changed); undefined for every
   * flight's.
   */
  userId?: string;
  /** A member's stream: told only `flights` (the rest is the owner's: usage, phones, iroh, audit). */
  member?: boolean;
  changed: (topics: Topic[]) => void;
  end: () => void;
}

/** Who a change to flights is about: the users it's told to, or undefined for everyone. */
export type Audience = ReadonlySet<string> | undefined;

/** What a member's stream is told of: their flights. */
const MEMBER_TOPICS: ReadonlySet<Topic> = new Set(['flights']);

/** How long a burst is gathered before it's told: one `changed` for it. */
export const COALESCE_MS = 250;

/**
 * Who changed what, in process: the audit trail's events and Iroh's
 * connections are published (EventsModule wires them), the open event
 * streams (stream.ts) subscribe. Changes are gathered per data source
 * for COALESCE_MS from the first, then told once, so a poll's dozen events
 * are one `changed`. In process on purpose: the backend runs one replica,
 * and PGlite has no LISTEN/NOTIFY to lean on.
 *
 * A change written in a transaction is told when it's recorded, a little
 * before the commit; the wait covers that in practice, and one rolled back
 * only costs the client a read.
 */
@Injectable()
export class ChangeFeed {
  private readonly subscribers = new Set<Subscriber>();
  /**
   * Per data source (undefined: every data source's), what's gathered, who
   * its `flights` are about (undefined: everyone), and the timer that'll
   * tell it.
   */
  private readonly pending = new Map<
    DataSource | undefined,
    { topics: Set<Topic>; flightsTo: Set<string> | undefined; timer: NodeJS.Timeout }
  >();

  /**
   * Something in a data source (or, undefined, every data source) changed.
   * A change to `flights` is told to `audience` only (the users who saved
   * the flight, and whoever changed it), or everyone when that's undefined.
   */
  publish(dataSource: DataSource | undefined, topics: Topic[], audience?: Audience): void {
    const about = topics.includes('flights') ? audience : new Set<string>();
    const waiting = this.pending.get(dataSource);
    if (waiting !== undefined) {
      for (const topic of topics) {
        waiting.topics.add(topic);
      }
      waiting.flightsTo =
        waiting.flightsTo === undefined || about === undefined
          ? undefined
          : new Set([...waiting.flightsTo, ...about]);
      return;
    }
    const timer = setTimeout(() => {
      this.flush(dataSource);
    }, COALESCE_MS);
    // A change waiting to be told mustn't keep the process up.
    timer.unref();
    this.pending.set(dataSource, {
      topics: new Set(topics),
      flightsTo: about === undefined ? undefined : new Set(about),
      timer,
    });
  }

  /** Told of changes until the returned function is called. */
  subscribe(subscriber: Subscriber): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  /** How many streams are open. */
  get size(): number {
    return this.subscribers.size;
  }

  private flush(dataSource: DataSource | undefined): void {
    const waiting = this.pending.get(dataSource);
    this.pending.delete(dataSource);
    if (waiting === undefined) {
      return;
    }
    const topics = [...waiting.topics].toSorted();
    for (const subscriber of this.subscribers) {
      if (
        dataSource !== undefined &&
        subscriber.dataSource !== undefined &&
        subscriber.dataSource !== dataSource
      ) {
        continue;
      }
      const theirs = topics.filter(
        (topic) =>
          (subscriber.member !== true || MEMBER_TOPICS.has(topic)) &&
          (topic !== 'flights' ||
            waiting.flightsTo === undefined ||
            subscriber.userId === undefined ||
            waiting.flightsTo.has(subscriber.userId)),
      );
      if (theirs.length > 0) {
        subscriber.changed(theirs);
      }
    }
  }

  /**
   * The app is stopping: what's waiting dropped, and every stream ended, so
   * the server can close (EventsModule calls it, early in the shutdown).
   */
  close(): void {
    for (const { timer } of this.pending.values()) {
      clearTimeout(timer);
    }
    this.pending.clear();
    for (const subscriber of this.subscribers) {
      subscriber.end();
    }
    this.subscribers.clear();
  }
}
