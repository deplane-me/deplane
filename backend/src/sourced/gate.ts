// The data-source gate, as the app imports it: its query builder
// (sourced.ts) and the sourced tables (those with a `data_source` column) to
// query with it. This is the one place outside the tables' own files that
// imports them: test/sourced-boundary.spec.ts finds them from the schema and
// fails if one is imported from its table file anywhere else.

export { type Executor, owned, sourced } from './sourced.js';
export {
  followsOfShare,
  legsOfUser,
  savedLegs,
  saversOf,
  type Watcher,
  watchedByAnyone,
  watchersOf,
} from './across/saved.js';
export { deviceUser } from './device-user.js';
export { type ForFriend, forFriendLegs, liveSavedCounts, markForFriend } from './for-friend.js';
export { activeUsers, refuseMember, userSpend } from './across/spend.js';
export {
  countTrialFlight,
  followingOf,
  moneyAt,
  trialFlightsUsed,
  trialHasFlight,
} from './trial-count.js';
export { emptyDataSource } from './empty.js';
// What may span data sources: each function says why (across/).
export { pruneAuditBatch } from './across/audit.js';
export { sweepSearchCache } from './across/cache.js';
export {
  clearDeviceToken,
  deviceById,
  deviceCountsOfKeys,
  keyHasOtherDevices,
  notifiableDevices,
  removeDevicesOfKeys,
  outboxSourceOf,
  pendingBySource,
  sweepOutbox,
} from './across/devices.js';
export { reconcileJobs } from './across/jobs.js';
export { undecidedLegs } from './across/usual.js';
export { airportsInUse } from './across/airports.js';
export { pruneMatchStats } from './across/matches.js';
export { type Fold, foldUserFlights } from './across/users.js';
export { legsInTheAir } from './across/redraw.js';
export { idleSandboxes, ownClocks } from './across/sandboxes.js';
export {
  devicesOf,
  followedCandidates,
  savedNotGone,
  startCandidates,
  startTakers,
} from './across/start.js';
export { mockClock } from '../aeroapi-mock/aeroapi-mock.table.js';
export { auditEvents } from '../audit/audit.table.js';
export { searchCache } from '../flights/caches.table.js';
export {
  aircraft,
  flightChanges,
  flightDesignators,
  flightLegs,
  flightObservations,
  flightPositions,
  flightState,
  providerRefs,
  tracking,
} from '../flights/flights.table.js';
export { savedFlights } from '../flights/saved-flights.table.js';
export { usualTerminals } from '../flights/usual-terminals.table.js';
export { layoutMatchStats } from '../airport-layouts/match-stats.table.js';
export { followedFlights } from '../flights/followed-flights.table.js';
export { previewSeeds } from '../flights/preview-seeds.table.js';
export { previewSandboxes } from '../preview/sandboxes.table.js';
export { providerCalls } from '../providers/usage/provider-calls.table.js';
export { devices, liveActivities, pushOutbox } from '../push/push.table.js';
export { trialFlights } from '../trial/trial-flights.table.js';
