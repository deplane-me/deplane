import { Args, Context, ID, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { LeaveReach } from '../push/leave-reach.service.js';
import type { LeaveByParent } from './leave-by.resolver.js';
import type { GraphqlContext } from './loaders.js';
import { LeaveBy } from './models/leave-by.js';

/** Whether the server alerts one of the caller's devices when it's time to leave (docs/api.md, "Leave by"). */
@Resolver(() => LeaveBy)
export class LeaveByDeviceResolver {
  constructor(private readonly reach: LeaveReach) {}

  @ResolveField(() => Boolean, {
    description:
      'Whether this server will send, or has sent, the alert to that device. False whenever it can’t be sure, so the app alerts by itself: a device of someone else’s or none it knows, with notifications off, silenced (notify off) or with no token this server can send to; a server that sends no pushes; an alert that failed; a time to leave more than 15 minutes gone.',
  })
  alertsDevice(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Parent() leaveBy: LeaveByParent,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    const { dataSource, legId, phase } = leaveBy.flight;
    const flight = { dataSource, legId, phase, leaveAt: leaveBy.leaveAt };
    return this.reach.alertsDevice(flight, context.userId, deviceId);
  }
}
