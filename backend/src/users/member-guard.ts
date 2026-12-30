import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import type { GraphQLResolveInfo } from 'graphql';

import { forbidden } from '../errors.js';
import type { Role } from './users.service.js';

// What a member (docs/api.md, "Members") may use: their own flights,
// searches, their own devices and Live Activities, and what the server is.
// Nothing that manages the server (its settings, FlightAware key and spend
// caps, usage, the audit trail, keys, pairing others' phones, the mock's
// controls, invites, the people on it): that's the owner's, and a member
// gets FORBIDDEN ("Only this server’s admin can do this."), before the field
// reads its arguments. Like a Preview Server's list (preview/preview.ts),
// it's an allowlist: a field added later is the owner's until it's listed
// here. test/member-leak.e2e-spec.ts runs every field of the schema as a
// member.

/** The root fields a member may use, as `Type.field`. */
const MEMBER_FIELDS: ReadonlySet<string> = new Set([
  'Query.myFlights',
  'Query.flight',
  'Query.flightsByNumber',
  'Query.flightsByRoute',
  'Query.airportConditions',
  'Query.pushStatus',
  'Query.pushRegistration',
  'Query.viewer',
  'Query.serverInfo',
  'Mutation.addFlight',
  'Mutation.removeFlight',
  'Mutation.registerDevice',
  'Mutation.setDeviceNotify',
  'Mutation.removeDevice',
  'Mutation.registerLiveActivity',
  'Mutation.endLiveActivity',
  'Mutation.testNotification',
  'Mutation.sendTestNotification',
  'Mutation.reportClientEvents',
  // Another device of their own (a code for them, not a new member), and whether it's been used.
  'Mutation.createPairing',
  'Query.pairing',
  // Friends' flights: theirs to follow, and their own flights to share (invites/friends.service.ts).
  'Query.friendsFlights',
  'Mutation.shareFlight',
  'Mutation.followSharedFlight',
  'Mutation.unfollowFlight',
  'Mutation.revokeInvite',
  // Sharing a flight straight with someone on the server, and who's on it (names only).
  'Query.people',
  'Mutation.shareFlightWith',
  'Mutation.unshareFlightWith',
  // Their own saves, as their own or a friend's.
  'Mutation.setFlightForFriend',
  // What their own calls cost this month, against their cap.
  'Query.myUsage',
]);

/**
 * The root fields a trial may use (POST /api/trial, src/trial/): a member
 * who looks up, adds and follows a few flights of their own, and no more.
 * Its own list, not the members' less a few, so a field added for members is
 * refused a trial until it's listed here too. Nothing shares, invites, pairs
 * or names anyone: no one vouched for a trial, and a friend's flight followed
 * would be one more than its limit. No flightsByRoute: a search costs up to
 * $0.06, most of what a trial's searches may cost.
 * test/trial-leak.e2e-spec.ts runs every field of the schema as a trial.
 */
const TRIAL_FIELDS: ReadonlySet<string> = new Set([
  'Query.myFlights',
  'Query.flight',
  'Query.flightsByNumber',
  'Query.airportConditions',
  'Query.pushStatus',
  'Query.pushRegistration',
  'Query.viewer',
  'Query.serverInfo',
  'Query.myUsage',
  'Mutation.addFlight',
  'Mutation.removeFlight',
  'Mutation.registerDevice',
  'Mutation.setDeviceNotify',
  'Mutation.removeDevice',
  'Mutation.registerLiveActivity',
  'Mutation.endLiveActivity',
  'Mutation.testNotification',
  'Mutation.sendTestNotification',
  'Mutation.reportClientEvents',
]);

/** What a trial is told of a field a member may use and it may not. */
const NOT_IN_TRIAL = 'This isn’t part of trying real flights.';

/**
 * Global (access/access.module.ts), on every root field: the owner's
 * requests (and open access's, and a sandbox's: the owner's too) go through;
 * a member's only to MEMBER_FIELDS, and a trial's only to TRIAL_FIELDS, else
 * FORBIDDEN.
 */
@Injectable()
export class MemberGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType<GqlContextType>() !== 'graphql') {
      return true;
    }
    const gql = GqlExecutionContext.create(context);
    const { role, trial } = gql.getContext<{ role?: Role; trial?: boolean }>();
    if (role !== 'member') {
      return true;
    }
    const info = gql.getInfo<GraphQLResolveInfo>();
    const field = `${info.parentType.name}.${info.fieldName}`;
    if (!MEMBER_FIELDS.has(field)) {
      throw forbidden();
    }
    if (trial === true && !TRIAL_FIELDS.has(field)) {
      throw forbidden(NOT_IN_TRIAL);
    }
    return true;
  }
}
