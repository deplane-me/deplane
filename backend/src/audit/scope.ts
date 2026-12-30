import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import type { DataSource } from '../data-source.js';

// What the trail knows about the work under way: one scope per poll, GraphQL
// request or push sent, carried through its awaits by AsyncLocalStorage, so
// the ledger, the ingest and the planner can say which poll their events
// belong to, and a request's which API key asked, without being passed it.

/** A provider call made in this scope, as the poll's summary lists it. */
export interface ScopeCall {
  id: number;
  eventId: number;
  endpoint: string;
  status: string;
  costUsd: number;
}

export interface AuditScope {
  correlationId: string;
  dataSource?: DataSource;
  /**
   * The API key a GraphQL request came with (access/access.ts's Caller), its
   * id only; unset for a poll, a job or a request with no key. The ledger's
   * calls and the trail's events in this scope are recorded as its.
   */
  apiKeyId?: string | null;
  /** The request is adding a flight (addingFlight): a trial with none left may still look up one it had before. */
  adding?: boolean;
  legId?: string | null;
  flightId?: string | null;
  /** The event that opened the scope (a poll.started), which later ones name as their cause. */
  rootEventId?: number;
  /** The calls made so far, the last one being what an ingest came from. */
  calls: ScopeCall[];
}

const storage = new AsyncLocalStorage<AuditScope>();

export const currentScope = (): AuditScope | undefined => storage.getStore();

/** Says the work under way is adding a flight it was let add (flights.service.ts). */
export function addingFlight(): void {
  const scope = storage.getStore();
  if (scope !== undefined) {
    scope.adding = true;
  }
}

/** Runs `fn` in a new scope; inside one already, in that one (a poll's refresh stays the poll's). */
export function withScope<T>(
  info: Omit<AuditScope, 'correlationId' | 'calls'> & { correlationId?: string },
  fn: () => T,
): T {
  if (storage.getStore() !== undefined) {
    return fn();
  }
  return storage.run({ ...info, correlationId: info.correlationId ?? randomUUID(), calls: [] }, fn);
}

/** The last provider call in this scope, which an ingest's observation came from. */
export const lastCall = (): ScopeCall | undefined => storage.getStore()?.calls.at(-1);
