import { Args, Context, ID, Mutation, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { LeaveByService } from '../flights/leave-by.service.js';
import type { FlightRecord } from '../flights/store.js';
import { leaveAtOf } from '../push/leave.js';
import type { LeavePlan } from '../sourced/gate.js';
import type { GraphqlContext } from './loaders.js';
import { Flight } from './models/flight.js';
import { LeaveBy, LeaveByInput, LeaveByTravelMode } from './models/leave-by.js';

/** A leaveBy as its own fields need it (leave-by-device.resolver.ts): with the flight it's for. */
export type LeaveByParent = LeaveBy & { flight: FlightRecord & { legId: string } };

const planOf = (input: LeaveByInput): LeavePlan => ({
  minutesBefore: input.minutesBefore,
  travelMinutes: input.travelMinutes,
  travelMode: input.travelMode === LeaveByTravelMode.TRANSIT ? 'transit' : 'driving',
  checkedAt: input.checkedAt,
});

/** When the caller leaves for a flight (docs/api.md, "Leave by"): theirs alone, whoever else has the flight. */
@Resolver(() => Flight)
export class LeaveByResolver {
  constructor(private readonly leaveBys: LeaveByService) {}

  @ResolveField(() => LeaveBy, {
    nullable: true,
    description:
      'Added: when the caller leaves for the airport (setLeaveBy). Null when they set none, for a friend’s flight, and while the flight has no departure time.',
  })
  async leaveBy(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<LeaveByParent | null> {
    const { legId } = flight;
    const plan = legId === null ? undefined : await context.loaders.leaveByMe.load(legId);
    const leaveAt = plan === undefined ? null : leaveAtOf(flight.times, plan);
    if (legId === null || plan === undefined || leaveAt === null) {
      return null;
    }
    const travelMode =
      plan.travelMode === 'transit' ? LeaveByTravelMode.TRANSIT : LeaveByTravelMode.DRIVING;
    return { ...plan, travelMode, leaveAt, flight: { ...flight, legId } };
  }

  @Mutation(() => Flight, {
    description:
      'Added: sets when the caller leaves for the airport for a flight they saved, in place of what they set before; with no input, or null, clears it. At that time the server alerts their devices that take notifications, once per flight per device (LeaveBy.alertsDevice). BAD_INPUT outside the input’s limits, for a flight they haven’t saved, and for one they track for a friend.',
  })
  setLeaveBy(
    @Args('flightId', { type: () => ID }) flightId: string,
    @Context() context: GraphqlContext,
    @Args('input', { type: () => LeaveByInput, nullable: true }) input?: LeaveByInput | null,
  ) {
    const plan = input === undefined || input === null ? null : planOf(input);
    return this.leaveBys.set(context.dataSource, context.userId, flightId, plan);
  }
}
