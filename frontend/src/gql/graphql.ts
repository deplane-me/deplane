/* eslint-disable */
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
/** How a provider call went: PENDING (sent, not answered yet: counted at its estimate), OK, or ERROR (failed, not billed). */
export type CallStatus =
  | 'ERROR'
  | 'OK'
  | 'PENDING';

export type FlightPhase =
  | 'ARRIVED'
  | 'CANCELLED'
  | 'DEPARTED'
  | 'DIVERTED'
  | 'EN_ROUTE'
  | 'LANDED'
  | 'SCHEDULED';

/** Added: what to change of the friends’ settings; what’s left out stays. */
export type FriendSettingsInput = {
  friendsCanShare?: boolean | null | undefined;
  /** Dollars a month; null for an equal share; left out, unchanged. */
  memberMonthlyCapUsd?: number | null | undefined;
  shareMaxUses?: number | null | undefined;
};

/** Added: INVITE, the owner’s for one friend; SHARE, a flight shared with friends. */
export type InviteKind =
  | 'INVITE'
  | 'SHARE';

/** Where the FlightAware key is from: SAVED in Settings (setFlightAwareKey), or the ENVIRONMENT’s AEROAPI_KEY. */
export type KeySource =
  | 'ENVIRONMENT'
  | 'SAVED';

/** ACCEPTED: the key works. REFUSED: FlightAware said no (401 or 403). UNREACHABLE: no answer, or another status. */
export type KeyTestOutcome =
  | 'ACCEPTED'
  | 'REFUSED'
  | 'UNREACHABLE';

/** Added: where this server’s pushes go (PUSH): nowhere, straight to Apple with its own APNs key, or through a push relay that holds the key. */
export type PushMode =
  | 'APNS'
  | 'OFF'
  | 'RELAY';

/** Added: this server’s release against the latest on GitHub. OFF (UPDATE_CHECK=off), CHECKING (no check has finished since the start), UP_TO_DATE, AVAILABLE (a newer release is out: latest), AHEAD (newer than the latest release, such as a build of main) or UNKNOWN (no check has worked yet, no release is out, or this server’s release can’t be read: problem says which). A client treats a value it doesn’t know as UNKNOWN. */
export type UpdateStatus =
  | 'AHEAD'
  | 'AVAILABLE'
  | 'CHECKING'
  | 'OFF'
  | 'UNKNOWN'
  | 'UP_TO_DATE';

/** Added: OWNER set the server up and manages it; a MEMBER was invited by the owner, and has flights of their own but manages nothing. */
export type UserRole =
  | 'MEMBER'
  | 'OWNER';

export type AuditFeedQueryVariables = Exact<{
  limit: number;
  kinds: Array<string> | string;
}>;


export type AuditFeedQuery = { latestAuditEvents: Array<{ id: string, at: string, kind: string, flightId: string | null, deviceId: string | null, summary: string, detail: string }> };

export type FlightListQueryVariables = Exact<{ [key: string]: never; }>;


export type FlightListQuery = { myFlights: { flights: Array<{ id: string, number: string, localDepartureDate: string, phase: FlightPhase, nextPollAt: string | null, progress: number | null, airline: { iata: string | null, icao: string }, origin: { iata: string | null, icao: string }, destination: { iata: string | null, icao: string }, departure: { scheduledOut: string | null, estimatedOut: string | null, actualOut: string | null, scheduledOff: string | null, timeZone: string }, arrival: { scheduledIn: string | null, estimatedIn: string | null, actualIn: string | null, scheduledOn: string | null, estimatedOn: string | null, actualOn: string | null, timeZone: string } }>, past: Array<{ id: string, number: string, localDepartureDate: string, phase: FlightPhase, nextPollAt: string | null, progress: number | null, airline: { iata: string | null, icao: string }, origin: { iata: string | null, icao: string }, destination: { iata: string | null, icao: string }, departure: { scheduledOut: string | null, estimatedOut: string | null, actualOut: string | null, scheduledOff: string | null, timeZone: string }, arrival: { scheduledIn: string | null, estimatedIn: string | null, actualIn: string | null, scheduledOn: string | null, estimatedOn: string | null, actualOn: string | null, timeZone: string } }> } };

export type ListedFlightFragment = { id: string, number: string, localDepartureDate: string, phase: FlightPhase, nextPollAt: string | null, progress: number | null, airline: { iata: string | null, icao: string }, origin: { iata: string | null, icao: string }, destination: { iata: string | null, icao: string }, departure: { scheduledOut: string | null, estimatedOut: string | null, actualOut: string | null, scheduledOff: string | null, timeZone: string }, arrival: { scheduledIn: string | null, estimatedIn: string | null, actualIn: string | null, scheduledOn: string | null, estimatedOn: string | null, actualOn: string | null, timeZone: string } };

export type FlightDetailQueryVariables = Exact<{
  id: string | number;
}>;


export type FlightDetailQuery = { flight: { id: string, number: string, localDepartureDate: string, saved: boolean, phase: FlightPhase, progress: number | null, nextPollAt: string | null, observedAt: string | null, distanceMiles: number | null, codeshares: Array<string>, airline: { iata: string | null, icao: string, name: string }, aircraft: { type: string | null, typeCode: string | null, registration: string | null } | null, origin: { icao: string, iata: string | null, name: string, city: string | null, coordinates: { latitude: number, longitude: number } | null }, destination: { icao: string, iata: string | null, name: string, city: string | null, coordinates: { latitude: number, longitude: number } | null }, divertedTo: { icao: string, iata: string | null, name: string, city: string | null, coordinates: { latitude: number, longitude: number } | null } | null, departure: { terminal: string | null, gate: string | null, gateWas: string | null, scheduledOut: string | null, estimatedOut: string | null, actualOut: string | null, scheduledOff: string | null, estimatedOff: string | null, actualOff: string | null, timeZone: string }, arrival: { terminal: string | null, gate: string | null, baggage: string | null, scheduledIn: string | null, estimatedIn: string | null, actualIn: string | null, scheduledOn: string | null, estimatedOn: string | null, actualOn: string | null, timeZone: string }, position: { latitude: number, longitude: number, altitudeFeet: number | null, groundSpeedMph: number | null } | null, changes: Array<{ at: string, field: string, text: string }> } | null };

export type MapAirportFragment = { icao: string, iata: string | null, name: string, city: string | null, coordinates: { latitude: number, longitude: number } | null };

export type FlightCallsQueryVariables = Exact<{
  id: string | number;
}>;


export type FlightCallsQuery = { flight: { id: string, calls: Array<{ at: string, endpoint: string, purpose: string, status: CallStatus, costUsd: number }>, spend: { calls: number, spentUsd: number } } | null };

export type AddFlightMutationVariables = Exact<{
  id: string | number;
}>;


export type AddFlightMutation = { addFlight: { id: string } };

export type RemoveFlightMutationVariables = Exact<{
  id: string | number;
}>;


export type RemoveFlightMutation = { removeFlight: boolean };

export type OverviewFlightsQueryVariables = Exact<{ [key: string]: never; }>;


export type OverviewFlightsQuery = { myFlights: { flights: Array<{ id: string, number: string, phase: FlightPhase, nextPollAt: string | null, progress: number | null, airline: { iata: string | null, icao: string }, origin: { iata: string | null, icao: string, coordinates: { latitude: number, longitude: number } | null }, destination: { iata: string | null, icao: string, coordinates: { latitude: number, longitude: number } | null }, departure: { scheduledOut: string | null, estimatedOut: string | null, timeZone: string }, arrival: { scheduledIn: string | null, estimatedIn: string | null, actualIn: string | null, actualOn: string | null, timeZone: string }, position: { latitude: number, longitude: number } | null }> } };

export type OverviewActivityQueryVariables = Exact<{
  timeZone: string;
}>;


export type OverviewActivityQuery = { dailyActivity: Array<{ date: string, polls: number, pollsRefused: number, pollsFailed: number, pushesSent: number }>, latest: Array<{ id: string, at: string, kind: string, flightId: string | null, deviceId: string | null, summary: string, detail: string }>, lastCall: Array<{ id: string, at: string, kind: string, summary: string, detail: string }>, lastPoll: Array<{ id: string, at: string, kind: string, summary: string, detail: string }> };

export type CreatePairingMutationVariables = Exact<{
  name?: string | null | undefined;
}>;


export type CreatePairingMutation = { createPairing: { id: string, code: string, link: string, expiresAt: string } };

export type PairingStatusQueryVariables = Exact<{
  id: string | number;
}>;


export type PairingStatusQuery = { pairing: { id: string, expiresAt: string, redeemedAt: string | null, deviceName: string | null } | null };

export type PairedDevicesQueryVariables = Exact<{ [key: string]: never; }>;


export type PairedDevicesQuery = { pairedDevices: Array<{ keyId: string, name: string, createdAt: string, lastUsedAt: string | null, current: boolean, paired: boolean }> };

export type RevokePairedDeviceMutationVariables = Exact<{
  keyId: string | number;
}>;


export type RevokePairedDeviceMutation = { revokePairedDevice: boolean };

export type PeopleQueryVariables = Exact<{ [key: string]: never; }>;


export type PeopleQuery = { users: Array<{ id: string, name: string, role: UserRole, createdAt: string, removedAt: string | null, deviceCount: number }> };

export type InvitesQueryVariables = Exact<{ [key: string]: never; }>;


export type InvitesQuery = { invites: Array<{ id: string, kind: InviteKind, name: string | null, flightId: string | null, createdAt: string, expiresAt: string, revokedAt: string | null, maxUses: number, uses: number, open: boolean, createdBy: { name: string }, redemptions: Array<{ redeemedAt: string, newUser: boolean, user: { name: string } }> }> };

export type FriendSettingsQueryVariables = Exact<{ [key: string]: never; }>;


export type FriendSettingsQuery = { friendSettings: { friendsCanShare: boolean, shareMaxUses: number, memberMonthlyCapUsd: number | null } };

export type CreateInviteMutationVariables = Exact<{
  name?: string | null | undefined;
}>;


export type CreateInviteMutation = { createInvite: { id: string, code: string, link: string, shareUrl: string, expiresAt: string } };

export type RevokeInviteMutationVariables = Exact<{
  id: string | number;
}>;


export type RevokeInviteMutation = { revokeInvite: boolean };

export type RemoveUserMutationVariables = Exact<{
  id: string | number;
}>;


export type RemoveUserMutation = { removeUser: boolean };

export type SetFriendSettingsMutationVariables = Exact<{
  input: FriendSettingsInput;
}>;


export type SetFriendSettingsMutation = { setFriendSettings: { friendsCanShare: boolean, shareMaxUses: number, memberMonthlyCapUsd: number | null } };

export type SpendCapsQueryVariables = Exact<{ [key: string]: never; }>;


export type SpendCapsQuery = { spendCaps: { monthlyCapUsd: number, dailyCapUsd: number, hourlyCapUsd: number } };

export type FlightAwareSettingsQueryVariables = Exact<{ [key: string]: never; }>;


export type FlightAwareSettingsQuery = { flightAwareSettings: { keySet: boolean, keyHint: string | null, keySource: KeySource | null, environmentKeySet: boolean }, serverInfo: { flightData: { madeUp: boolean } } };

export type SetFlightAwareKeyMutationVariables = Exact<{
  key?: string | null | undefined;
}>;


export type SetFlightAwareKeyMutation = { setFlightAwareKey: { keyHint: string | null } };

export type SetSpendCapsMutationVariables = Exact<{
  monthlyCapUsd?: number | null | undefined;
  dailyCapUsd?: number | null | undefined;
  hourlyCapUsd?: number | null | undefined;
}>;


export type SetSpendCapsMutation = { setSpendCaps: { monthlyCapUsd: number } };

export type TestFlightAwareKeyMutationVariables = Exact<{
  key?: string | null | undefined;
}>;


export type TestFlightAwareKeyMutation = { testFlightAwareKey: { outcome: KeyTestOutcome, message: string, monthCostUsd: number | null } };

export type ServerDetailsQueryVariables = Exact<{ [key: string]: never; }>;


export type ServerDetailsQuery = { serverInfo: { build: string, runningAs: string | null, database: string | null, openAccess: boolean, platform: string, release: string, uptime: { percent: number | null, recordingSince: string } | null, updates: { status: UpdateStatus, releasesBehind: number | null, problem: string | null, latest: { version: string, url: string } | null } } };

export type PushSettingsQueryVariables = Exact<{ [key: string]: never; }>;


export type PushSettingsQuery = { pushSettings: { mode: PushMode, topic: string, relayUrl: string | null, ours: boolean, notifiableDevices: number, relay: { reachable: boolean, servesTopic: boolean, topics: Array<string>, version: string | null, error: string | null } | null } };

export type SendTestNotificationsMutationVariables = Exact<{ [key: string]: never; }>;


export type SendTestNotificationsMutation = { sendTestNotifications: Array<{ deviceId: string, name: string | null, sent: boolean, reason: string | null }> };

export type SetupStatusQueryVariables = Exact<{ [key: string]: never; }>;


export type SetupStatusQuery = { serverInfo: { previewOnly: boolean }, setupStatus: { phonesPaired: number, liveFlights: number } };

export type SetupKeyQueryVariables = Exact<{ [key: string]: never; }>;


export type SetupKeyQuery = { flightAwareSettings: { keySet: boolean } };

export type ServerQueryVariables = Exact<{ [key: string]: never; }>;


export type ServerQuery = { serverInfo: { startedAt: string, build: string, openAccess: boolean } };

export type UsageSummaryQueryVariables = Exact<{ [key: string]: never; }>;


export type UsageSummaryQuery = { usage: { month: string, spentUsd: number, exhausted: boolean, caps: { monthlyCapUsd: number }, flightData: { id: string, name: string, madeUp: boolean } }, serverInfo: { realFlightData: { name: string } } };

export type TrackedFlightsQueryVariables = Exact<{ [key: string]: never; }>;


export type TrackedFlightsQuery = { myFlights: { flights: Array<{ id: string, number: string, phase: FlightPhase, nextPollAt: string | null, progress: number | null, airline: { iata: string | null, icao: string }, origin: { iata: string | null, icao: string }, destination: { iata: string | null, icao: string }, departure: { scheduledOut: string | null, estimatedOut: string | null, timeZone: string } }> } };

export type KeyCheckQueryVariables = Exact<{ [key: string]: never; }>;


export type KeyCheckQuery = { viewer: { userId: string } };

export type SpendDetailQueryVariables = Exact<{
  timeZone: string;
}>;


export type SpendDetailQuery = { usage: { month: string, spentUsd: number, calls: number, exhausted: boolean, projectedMonthUsd: number, monthResetsAt: string, hourSpentUsd: number, hourFreesAt: string | null, daySpentUsd: number, dayFreesAt: string | null, caps: { monthlyCapUsd: number, dailyCapUsd: number, hourlyCapUsd: number }, byDay: Array<{ date: string, calls: number, spentUsd: number, purposes: Array<{ purpose: string, label: string, spentUsd: number }> }>, byPurpose: Array<{ purpose: string, label: string, calls: number, spentUsd: number }>, recentCalls: Array<{ at: string, endpoint: string, purpose: string, status: CallStatus, costUsd: number, flightId: string | null, flightName: string | null }>, flightData: { id: string, name: string, madeUp: boolean } }, serverInfo: { realFlightData: { name: string } } };

export type TelemetryQueryVariables = Exact<{ [key: string]: never; }>;


export type TelemetryQuery = { telemetry: { enabled: boolean, traces: string | null, logs: string | null, metrics: string | null } };

export type ViewerQueryVariables = Exact<{ [key: string]: never; }>;


export type ViewerQuery = { viewer: { userId: string, name: string, role: UserRole, canManageServer: boolean } };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}
export const ListedFlightFragmentDoc = new TypedDocumentString(`
    fragment ListedFlight on Flight {
  id
  number
  localDepartureDate
  airline {
    iata
    icao
  }
  phase
  nextPollAt
  progress
  origin {
    iata
    icao
  }
  destination {
    iata
    icao
  }
  departure {
    scheduledOut
    estimatedOut
    actualOut
    scheduledOff
    timeZone
  }
  arrival {
    scheduledIn
    estimatedIn
    actualIn
    scheduledOn
    estimatedOn
    actualOn
    timeZone
  }
}
    `, {"fragmentName":"ListedFlight"}) as unknown as TypedDocumentString<ListedFlightFragment, unknown>;
export const MapAirportFragmentDoc = new TypedDocumentString(`
    fragment MapAirport on Airport {
  icao
  iata
  name
  city
  coordinates {
    latitude
    longitude
  }
}
    `, {"fragmentName":"MapAirport"}) as unknown as TypedDocumentString<MapAirportFragment, unknown>;
export const AuditFeedDocument = new TypedDocumentString(`
    query AuditFeed($limit: Int!, $kinds: [String!]!) {
  latestAuditEvents(limit: $limit, kinds: $kinds) {
    id
    at
    kind
    flightId
    deviceId
    summary
    detail
  }
}
    `) as unknown as TypedDocumentString<AuditFeedQuery, AuditFeedQueryVariables>;
export const FlightListDocument = new TypedDocumentString(`
    query FlightList {
  myFlights {
    flights {
      ...ListedFlight
    }
    past {
      ...ListedFlight
    }
  }
}
    fragment ListedFlight on Flight {
  id
  number
  localDepartureDate
  airline {
    iata
    icao
  }
  phase
  nextPollAt
  progress
  origin {
    iata
    icao
  }
  destination {
    iata
    icao
  }
  departure {
    scheduledOut
    estimatedOut
    actualOut
    scheduledOff
    timeZone
  }
  arrival {
    scheduledIn
    estimatedIn
    actualIn
    scheduledOn
    estimatedOn
    actualOn
    timeZone
  }
}`) as unknown as TypedDocumentString<FlightListQuery, FlightListQueryVariables>;
export const FlightDetailDocument = new TypedDocumentString(`
    query FlightDetail($id: ID!) {
  flight(id: $id) {
    id
    number
    localDepartureDate
    saved
    airline {
      iata
      icao
      name
    }
    phase
    progress
    nextPollAt
    observedAt
    distanceMiles
    codeshares
    aircraft {
      type
      typeCode
      registration
    }
    origin {
      ...MapAirport
    }
    destination {
      ...MapAirport
    }
    divertedTo {
      ...MapAirport
    }
    departure {
      terminal
      gate
      gateWas
      scheduledOut
      estimatedOut
      actualOut
      scheduledOff
      estimatedOff
      actualOff
      timeZone
    }
    arrival {
      terminal
      gate
      baggage
      scheduledIn
      estimatedIn
      actualIn
      scheduledOn
      estimatedOn
      actualOn
      timeZone
    }
    position {
      latitude
      longitude
      altitudeFeet
      groundSpeedMph
    }
    changes {
      at
      field
      text
    }
  }
}
    fragment MapAirport on Airport {
  icao
  iata
  name
  city
  coordinates {
    latitude
    longitude
  }
}`) as unknown as TypedDocumentString<FlightDetailQuery, FlightDetailQueryVariables>;
export const FlightCallsDocument = new TypedDocumentString(`
    query FlightCalls($id: ID!) {
  flight(id: $id) {
    id
    calls {
      at
      endpoint
      purpose
      status
      costUsd
    }
    spend {
      calls
      spentUsd
    }
  }
}
    `) as unknown as TypedDocumentString<FlightCallsQuery, FlightCallsQueryVariables>;
export const AddFlightDocument = new TypedDocumentString(`
    mutation AddFlight($id: ID!) {
  addFlight(id: $id) {
    id
  }
}
    `) as unknown as TypedDocumentString<AddFlightMutation, AddFlightMutationVariables>;
export const RemoveFlightDocument = new TypedDocumentString(`
    mutation RemoveFlight($id: ID!) {
  removeFlight(id: $id)
}
    `) as unknown as TypedDocumentString<RemoveFlightMutation, RemoveFlightMutationVariables>;
export const OverviewFlightsDocument = new TypedDocumentString(`
    query OverviewFlights {
  myFlights {
    flights {
      id
      number
      airline {
        iata
        icao
      }
      phase
      nextPollAt
      progress
      origin {
        iata
        icao
        coordinates {
          latitude
          longitude
        }
      }
      destination {
        iata
        icao
        coordinates {
          latitude
          longitude
        }
      }
      departure {
        scheduledOut
        estimatedOut
        timeZone
      }
      arrival {
        scheduledIn
        estimatedIn
        actualIn
        actualOn
        timeZone
      }
      position {
        latitude
        longitude
      }
    }
  }
}
    `) as unknown as TypedDocumentString<OverviewFlightsQuery, OverviewFlightsQueryVariables>;
export const OverviewActivityDocument = new TypedDocumentString(`
    query OverviewActivity($timeZone: String!) {
  dailyActivity(days: 7, timeZone: $timeZone) {
    date
    polls
    pollsRefused
    pollsFailed
    pushesSent
  }
  latest: latestAuditEvents(limit: 40) {
    id
    at
    kind
    flightId
    deviceId
    summary
    detail
  }
  lastCall: latestAuditEvents(limit: 1, kinds: ["provider.call"]) {
    id
    at
    kind
    summary
    detail
  }
  lastPoll: latestAuditEvents(limit: 1, kinds: ["poll.finished"]) {
    id
    at
    kind
    summary
    detail
  }
}
    `) as unknown as TypedDocumentString<OverviewActivityQuery, OverviewActivityQueryVariables>;
export const CreatePairingDocument = new TypedDocumentString(`
    mutation CreatePairing($name: String) {
  createPairing(name: $name) {
    id
    code
    link
    expiresAt
  }
}
    `) as unknown as TypedDocumentString<CreatePairingMutation, CreatePairingMutationVariables>;
export const PairingStatusDocument = new TypedDocumentString(`
    query PairingStatus($id: ID!) {
  pairing(id: $id) {
    id
    expiresAt
    redeemedAt
    deviceName
  }
}
    `) as unknown as TypedDocumentString<PairingStatusQuery, PairingStatusQueryVariables>;
export const PairedDevicesDocument = new TypedDocumentString(`
    query PairedDevices {
  pairedDevices {
    keyId
    name
    createdAt
    lastUsedAt
    current
    paired
  }
}
    `) as unknown as TypedDocumentString<PairedDevicesQuery, PairedDevicesQueryVariables>;
export const RevokePairedDeviceDocument = new TypedDocumentString(`
    mutation RevokePairedDevice($keyId: ID!) {
  revokePairedDevice(keyId: $keyId)
}
    `) as unknown as TypedDocumentString<RevokePairedDeviceMutation, RevokePairedDeviceMutationVariables>;
export const PeopleDocument = new TypedDocumentString(`
    query People {
  users {
    id
    name
    role
    createdAt
    removedAt
    deviceCount
  }
}
    `) as unknown as TypedDocumentString<PeopleQuery, PeopleQueryVariables>;
export const InvitesDocument = new TypedDocumentString(`
    query Invites {
  invites {
    id
    kind
    name
    flightId
    createdBy {
      name
    }
    createdAt
    expiresAt
    revokedAt
    maxUses
    uses
    open
    redemptions {
      user {
        name
      }
      redeemedAt
      newUser
    }
  }
}
    `) as unknown as TypedDocumentString<InvitesQuery, InvitesQueryVariables>;
export const FriendSettingsDocument = new TypedDocumentString(`
    query FriendSettings {
  friendSettings {
    friendsCanShare
    shareMaxUses
    memberMonthlyCapUsd
  }
}
    `) as unknown as TypedDocumentString<FriendSettingsQuery, FriendSettingsQueryVariables>;
export const CreateInviteDocument = new TypedDocumentString(`
    mutation CreateInvite($name: String) {
  createInvite(name: $name) {
    id
    code
    link
    shareUrl
    expiresAt
  }
}
    `) as unknown as TypedDocumentString<CreateInviteMutation, CreateInviteMutationVariables>;
export const RevokeInviteDocument = new TypedDocumentString(`
    mutation RevokeInvite($id: ID!) {
  revokeInvite(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeInviteMutation, RevokeInviteMutationVariables>;
export const RemoveUserDocument = new TypedDocumentString(`
    mutation RemoveUser($id: ID!) {
  removeUser(id: $id)
}
    `) as unknown as TypedDocumentString<RemoveUserMutation, RemoveUserMutationVariables>;
export const SetFriendSettingsDocument = new TypedDocumentString(`
    mutation SetFriendSettings($input: FriendSettingsInput!) {
  setFriendSettings(input: $input) {
    friendsCanShare
    shareMaxUses
    memberMonthlyCapUsd
  }
}
    `) as unknown as TypedDocumentString<SetFriendSettingsMutation, SetFriendSettingsMutationVariables>;
export const SpendCapsDocument = new TypedDocumentString(`
    query SpendCaps {
  spendCaps {
    monthlyCapUsd
    dailyCapUsd
    hourlyCapUsd
  }
}
    `) as unknown as TypedDocumentString<SpendCapsQuery, SpendCapsQueryVariables>;
export const FlightAwareSettingsDocument = new TypedDocumentString(`
    query FlightAwareSettings {
  flightAwareSettings {
    keySet
    keyHint
    keySource
    environmentKeySet
  }
  serverInfo {
    flightData {
      madeUp
    }
  }
}
    `) as unknown as TypedDocumentString<FlightAwareSettingsQuery, FlightAwareSettingsQueryVariables>;
export const SetFlightAwareKeyDocument = new TypedDocumentString(`
    mutation SetFlightAwareKey($key: String) {
  setFlightAwareKey(key: $key) {
    keyHint
  }
}
    `) as unknown as TypedDocumentString<SetFlightAwareKeyMutation, SetFlightAwareKeyMutationVariables>;
export const SetSpendCapsDocument = new TypedDocumentString(`
    mutation SetSpendCaps($monthlyCapUsd: Float, $dailyCapUsd: Float, $hourlyCapUsd: Float) {
  setSpendCaps(
    monthlyCapUsd: $monthlyCapUsd
    dailyCapUsd: $dailyCapUsd
    hourlyCapUsd: $hourlyCapUsd
  ) {
    monthlyCapUsd
  }
}
    `) as unknown as TypedDocumentString<SetSpendCapsMutation, SetSpendCapsMutationVariables>;
export const TestFlightAwareKeyDocument = new TypedDocumentString(`
    mutation TestFlightAwareKey($key: String) {
  testFlightAwareKey(key: $key) {
    outcome
    message
    monthCostUsd
  }
}
    `) as unknown as TypedDocumentString<TestFlightAwareKeyMutation, TestFlightAwareKeyMutationVariables>;
export const ServerDetailsDocument = new TypedDocumentString(`
    query ServerDetails {
  serverInfo {
    build
    runningAs
    database
    openAccess
    platform
    release
    uptime {
      percent
      recordingSince
    }
    updates {
      status
      latest {
        version
        url
      }
      releasesBehind
      problem
    }
  }
}
    `) as unknown as TypedDocumentString<ServerDetailsQuery, ServerDetailsQueryVariables>;
export const PushSettingsDocument = new TypedDocumentString(`
    query PushSettings {
  pushSettings {
    mode
    topic
    relayUrl
    ours
    relay {
      reachable
      servesTopic
      topics
      version
      error
    }
    notifiableDevices
  }
}
    `) as unknown as TypedDocumentString<PushSettingsQuery, PushSettingsQueryVariables>;
export const SendTestNotificationsDocument = new TypedDocumentString(`
    mutation SendTestNotifications {
  sendTestNotifications {
    deviceId
    name
    sent
    reason
  }
}
    `) as unknown as TypedDocumentString<SendTestNotificationsMutation, SendTestNotificationsMutationVariables>;
export const SetupStatusDocument = new TypedDocumentString(`
    query SetupStatus {
  serverInfo {
    previewOnly
  }
  setupStatus {
    phonesPaired
    liveFlights
  }
}
    `) as unknown as TypedDocumentString<SetupStatusQuery, SetupStatusQueryVariables>;
export const SetupKeyDocument = new TypedDocumentString(`
    query SetupKey {
  flightAwareSettings {
    keySet
  }
}
    `) as unknown as TypedDocumentString<SetupKeyQuery, SetupKeyQueryVariables>;
export const ServerDocument = new TypedDocumentString(`
    query Server {
  serverInfo {
    startedAt
    build
    openAccess
  }
}
    `) as unknown as TypedDocumentString<ServerQuery, ServerQueryVariables>;
export const UsageSummaryDocument = new TypedDocumentString(`
    query UsageSummary {
  usage {
    month
    spentUsd
    caps {
      monthlyCapUsd
    }
    exhausted
    flightData {
      id
      name
      madeUp
    }
  }
  serverInfo {
    realFlightData {
      name
    }
  }
}
    `) as unknown as TypedDocumentString<UsageSummaryQuery, UsageSummaryQueryVariables>;
export const TrackedFlightsDocument = new TypedDocumentString(`
    query TrackedFlights {
  myFlights {
    flights {
      id
      number
      airline {
        iata
        icao
      }
      phase
      nextPollAt
      progress
      origin {
        iata
        icao
      }
      destination {
        iata
        icao
      }
      departure {
        scheduledOut
        estimatedOut
        timeZone
      }
    }
  }
}
    `) as unknown as TypedDocumentString<TrackedFlightsQuery, TrackedFlightsQueryVariables>;
export const KeyCheckDocument = new TypedDocumentString(`
    query KeyCheck {
  viewer {
    userId
  }
}
    `) as unknown as TypedDocumentString<KeyCheckQuery, KeyCheckQueryVariables>;
export const SpendDetailDocument = new TypedDocumentString(`
    query SpendDetail($timeZone: String!) {
  usage {
    month
    spentUsd
    caps {
      monthlyCapUsd
      dailyCapUsd
      hourlyCapUsd
    }
    calls
    exhausted
    projectedMonthUsd
    monthResetsAt
    hourSpentUsd
    hourFreesAt
    daySpentUsd
    dayFreesAt
    byDay(days: 31, timeZone: $timeZone) {
      date
      calls
      spentUsd
      purposes {
        purpose
        label
        spentUsd
      }
    }
    byPurpose {
      purpose
      label
      calls
      spentUsd
    }
    recentCalls {
      at
      endpoint
      purpose
      status
      costUsd
      flightId
      flightName
    }
    flightData {
      id
      name
      madeUp
    }
  }
  serverInfo {
    realFlightData {
      name
    }
  }
}
    `) as unknown as TypedDocumentString<SpendDetailQuery, SpendDetailQueryVariables>;
export const TelemetryDocument = new TypedDocumentString(`
    query Telemetry {
  telemetry {
    enabled
    traces
    logs
    metrics
  }
}
    `) as unknown as TypedDocumentString<TelemetryQuery, TelemetryQueryVariables>;
export const ViewerDocument = new TypedDocumentString(`
    query Viewer {
  viewer {
    userId
    name
    role
    canManageServer
  }
}
    `) as unknown as TypedDocumentString<ViewerQuery, ViewerQueryVariables>;