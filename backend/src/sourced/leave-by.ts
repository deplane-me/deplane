import { and, eq, inArray } from 'drizzle-orm';

import type { DataSource } from '../data-source.js';
import { savedFlights } from '../flights/saved-flights.table.js';
import { type Executor, owned } from './sourced.js';

// When a user leaves for the airport for a flight they saved (docs/api.md,
// "Leave by"): the numbers their phone worked out, on the save's own row,
// through the user's own builder. Nobody else's are ever read here.

/** How long before departure the user leaves, and the travel time in it, as the phone sent them. */
export interface LeavePlan {
  minutesBefore: number;
  travelMinutes: number;
  travelMode: 'driving' | 'transit';
  /** When the phone worked the travel time out. */
  checkedAt: Date;
}

/** A saved row's plan; none (undefined) without one, or for a flight tracked for a friend, whose travel isn't the user's. */
export function leavePlanOf(row: typeof savedFlights.$inferSelect): LeavePlan | undefined {
  const { leaveMinutesBefore, leaveTravelMinutes, leaveCheckedAt } = row;
  if (
    row.forFriend ||
    leaveMinutesBefore === null ||
    leaveTravelMinutes === null ||
    leaveCheckedAt === null
  ) {
    return undefined;
  }
  return {
    minutesBefore: leaveMinutesBefore,
    travelMinutes: leaveTravelMinutes,
    travelMode: row.leaveTravelMode === 'transit' ? 'transit' : 'driving',
    checkedAt: leaveCheckedAt,
  };
}

/** Sets (or, with null, clears) the plan on a user's saved flight; false when they haven't saved it. */
export async function setLeavePlan(
  db: Executor,
  dataSource: DataSource,
  userId: string,
  legId: string,
  plan: LeavePlan | null,
): Promise<boolean> {
  const rows = await owned(db, dataSource, userId)
    .update(savedFlights)
    .set({
      leaveMinutesBefore: plan?.minutesBefore ?? null,
      leaveTravelMinutes: plan?.travelMinutes ?? null,
      leaveTravelMode: plan?.travelMode ?? null,
      leaveCheckedAt: plan?.checkedAt ?? null,
    })
    .where(eq(savedFlights.legId, legId))
    .returning({ legId: savedFlights.legId });
  return rows.length > 0;
}

/** The user's plans for these legs, by leg. */
export async function leavePlans(
  db: Executor,
  dataSource: DataSource,
  userId: string,
  among: readonly string[],
): Promise<Map<string, LeavePlan>> {
  if (among.length === 0) {
    return new Map();
  }
  const rows = await owned(db, dataSource, userId)
    .select()
    .from(savedFlights)
    .where(and(inArray(savedFlights.legId, [...among]), eq(savedFlights.forFriend, false)));
  return new Map(
    rows.flatMap((row) => {
      const plan = leavePlanOf(row);
      return plan === undefined ? [] : [[row.legId, plan] as const];
    }),
  );
}
