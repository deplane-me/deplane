import { Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import { badInput, notFound } from '../errors.js';
import type { LeavePlan } from '../sourced/gate.js';
import { minutes } from '../time.js';
import { keyOf } from './flight-id.js';
import { FlightsService } from './flights.service.js';
import { PlacementService } from './placement.service.js';
import { type DataSource, type FlightRecord, FlightStore } from './store.js';

const DAY = 1440;
/** How far ahead of the server's a phone's clock may be. */
const SKEW_MS = minutes(5);

/** What's wrong with a plan, as the app shows it, or undefined. */
function planProblem(plan: LeavePlan, now: Date): string | undefined {
  const { minutesBefore, travelMinutes, checkedAt } = plan;
  if (minutesBefore < 1 || minutesBefore > DAY) {
    return `minutesBefore must be 1 to ${String(DAY)}.`;
  }
  if (travelMinutes < 0 || travelMinutes > DAY) {
    return `travelMinutes must be 0 to ${String(DAY)}.`;
  }
  if (minutesBefore < travelMinutes) {
    return 'minutesBefore can’t be less than travelMinutes.';
  }
  return checkedAt.getTime() > now.getTime() + SKEW_MS
    ? 'checkedAt can’t be in the future.'
    : undefined;
}

/**
 * When a user leaves for the airport for a flight they saved (setLeaveBy;
 * docs/api.md, "Leave by"): stored here, sent by push/leave.service.ts. Never
 * asks a provider.
 */
@Injectable()
export class LeaveByService {
  constructor(
    private readonly clock: Clock,
    private readonly placement: PlacementService,
    private readonly store: FlightStore,
    private readonly flights: FlightsService,
  ) {}

  /** Sets the user's plan for a flight, or clears it (null). The flight, as a query answers it. */
  async set(
    dataSource: DataSource,
    userId: string,
    id: string,
    plan: LeavePlan | null,
  ): Promise<FlightRecord> {
    // The phone's clock is the real one, whatever time its data source is at.
    const now = new Date(Math.max(this.clock.now().getTime(), this.clock.at(dataSource).getTime()));
    const problem = plan === null ? undefined : planProblem(plan, now);
    if (problem !== undefined) {
      throw badInput(problem);
    }
    const legId = await this.placement.legFor(dataSource, keyOf(id));
    const forFriend =
      legId !== undefined &&
      plan !== null &&
      (await this.store.forFriendLegs(dataSource, userId, [legId])).has(legId);
    if (forFriend) {
      throw badInput('This is a friend’s flight: there’s no time for you to leave.');
    }
    if (legId === undefined || !(await this.store.setLeavePlan(dataSource, userId, legId, plan))) {
      throw badInput('Save the flight first.');
    }
    const record = await this.flights.flight(dataSource, id);
    if (record === null) {
      throw notFound(`There’s no flight ${id}.`);
    }
    return record;
  }
}
