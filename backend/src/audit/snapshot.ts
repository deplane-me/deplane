import type { NextState } from '../flights/state.js';
import { reportedOf } from '../flights/state.js';

// A flight's state as the audit trail keeps it, before and after each
// ingest: the fields changes are told in (changes.ts' projection, with the
// API's names), and a few more a reader needs to tell why it moved.

export type Snapshot = Record<string, string | number | null>;

export function snapshotOf(state: NextState): Snapshot {
  return {
    ...reportedOf(state),
    plannedDestination: state.plannedDestIcao,
    kind: state.kind,
    providerStatus: state.providerStatus,
    progressPercent: state.progressPercent,
    inboundExternalId: state.inboundExternalId,
    observedAt: state.observedAt.toISOString(),
  };
}

/** Field by field, what differs from `before` (null: nothing stored yet) to `after`. observedAt always moves, so it isn't counted. */
export function diffOf(
  before: Snapshot | null,
  after: Snapshot,
): { field: string; old: string | number | null; new: string | number | null }[] {
  if (before === null) {
    return [];
  }
  return Object.keys(after)
    .filter((field) => field !== 'observedAt' && (before[field] ?? null) !== (after[field] ?? null))
    .map((field) => ({ field, old: before[field] ?? null, new: after[field] ?? null }));
}
