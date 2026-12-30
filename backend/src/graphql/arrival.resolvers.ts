import { ArrivalResolver } from './arrival.resolver.js';
import { LeaveByDeviceResolver } from './leave-by-device.resolver.js';
import { LeaveByResolver } from './leave-by.resolver.js';

/**
 * A flight's two ends for the traveller: its arrival, then when to leave for it
 * (docs/api.md, "Leave by"). Imported where arrival.resolver.ts was, so the
 * schema prints its types in the same order.
 */
export const TRAVEL_RESOLVERS = [ArrivalResolver, LeaveByResolver, LeaveByDeviceResolver];
