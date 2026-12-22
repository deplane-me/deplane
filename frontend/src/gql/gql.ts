/* eslint-disable */
import * as types from './graphql';



/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  query AuditFeed($limit: Int!, $kinds: [String!]!) {\n    latestAuditEvents(limit: $limit, kinds: $kinds) {\n      id\n      at\n      kind\n      flightId\n      deviceId\n      summary\n      detail\n    }\n  }\n": typeof types.AuditFeedDocument,
    "\n  query FlightList {\n    myFlights {\n      flights {\n        ...ListedFlight\n      }\n      past {\n        ...ListedFlight\n      }\n    }\n  }\n\n  fragment ListedFlight on Flight {\n    id\n    number\n    localDepartureDate\n    airline {\n      iata\n      icao\n    }\n    phase\n    nextPollAt\n    progress\n    origin {\n      iata\n      icao\n    }\n    destination {\n      iata\n      icao\n    }\n    departure {\n      scheduledOut\n      estimatedOut\n      actualOut\n      scheduledOff\n      timeZone\n    }\n    arrival {\n      scheduledIn\n      estimatedIn\n      actualIn\n      scheduledOn\n      estimatedOn\n      actualOn\n      timeZone\n    }\n  }\n": typeof types.FlightListDocument,
    "\n  query FlightDetail($id: ID!) {\n    flight(id: $id) {\n      id\n      number\n      localDepartureDate\n      saved\n      airline {\n        iata\n        icao\n        name\n      }\n      phase\n      progress\n      nextPollAt\n      observedAt\n      distanceMiles\n      codeshares\n      aircraft {\n        type\n        typeCode\n        registration\n      }\n      origin {\n        ...MapAirport\n      }\n      destination {\n        ...MapAirport\n      }\n      divertedTo {\n        ...MapAirport\n      }\n      departure {\n        terminal\n        gate\n        gateWas\n        scheduledOut\n        estimatedOut\n        actualOut\n        scheduledOff\n        estimatedOff\n        actualOff\n        timeZone\n      }\n      arrival {\n        terminal\n        gate\n        baggage\n        scheduledIn\n        estimatedIn\n        actualIn\n        scheduledOn\n        estimatedOn\n        actualOn\n        timeZone\n      }\n      position {\n        latitude\n        longitude\n        altitudeFeet\n        groundSpeedMph\n      }\n      changes {\n        at\n        field\n        text\n      }\n    }\n  }\n\n  fragment MapAirport on Airport {\n    icao\n    iata\n    name\n    city\n    coordinates {\n      latitude\n      longitude\n    }\n  }\n": typeof types.FlightDetailDocument,
    "\n  query FlightCalls($id: ID!) {\n    flight(id: $id) {\n      id\n      calls {\n        at\n        endpoint\n        purpose\n        status\n        costUsd\n      }\n      spend {\n        calls\n        spentUsd\n      }\n    }\n  }\n": typeof types.FlightCallsDocument,
    "\n  mutation AddFlight($id: ID!) {\n    addFlight(id: $id) {\n      id\n    }\n  }\n": typeof types.AddFlightDocument,
    "\n  mutation RemoveFlight($id: ID!) {\n    removeFlight(id: $id)\n  }\n": typeof types.RemoveFlightDocument,
    "\n  query OverviewFlights {\n    myFlights {\n      flights {\n        id\n        number\n        airline {\n          iata\n          icao\n        }\n        phase\n        nextPollAt\n        progress\n        origin {\n          iata\n          icao\n          coordinates {\n            latitude\n            longitude\n          }\n        }\n        destination {\n          iata\n          icao\n          coordinates {\n            latitude\n            longitude\n          }\n        }\n        departure {\n          scheduledOut\n          estimatedOut\n          timeZone\n        }\n        arrival {\n          scheduledIn\n          estimatedIn\n          actualIn\n          actualOn\n          timeZone\n        }\n        position {\n          latitude\n          longitude\n        }\n      }\n    }\n  }\n": typeof types.OverviewFlightsDocument,
    "\n  query OverviewActivity($timeZone: String!) {\n    dailyActivity(days: 7, timeZone: $timeZone) {\n      date\n      polls\n      pollsRefused\n      pollsFailed\n      pushesSent\n    }\n    latest: latestAuditEvents(limit: 40) {\n      id\n      at\n      kind\n      flightId\n      deviceId\n      summary\n      detail\n    }\n    lastCall: latestAuditEvents(limit: 1, kinds: [\"provider.call\"]) {\n      id\n      at\n      kind\n      summary\n      detail\n    }\n    lastPoll: latestAuditEvents(limit: 1, kinds: [\"poll.finished\"]) {\n      id\n      at\n      kind\n      summary\n      detail\n    }\n  }\n": typeof types.OverviewActivityDocument,
    "\n  mutation CreatePairing($name: String) {\n    createPairing(name: $name) {\n      id\n      code\n      link\n      expiresAt\n    }\n  }\n": typeof types.CreatePairingDocument,
    "\n  query PairingStatus($id: ID!) {\n    pairing(id: $id) {\n      id\n      expiresAt\n      redeemedAt\n      deviceName\n    }\n  }\n": typeof types.PairingStatusDocument,
    "\n  query PairedDevices {\n    pairedDevices {\n      keyId\n      name\n      createdAt\n      lastUsedAt\n      current\n      paired\n    }\n  }\n": typeof types.PairedDevicesDocument,
    "\n  mutation RevokePairedDevice($keyId: ID!) {\n    revokePairedDevice(keyId: $keyId)\n  }\n": typeof types.RevokePairedDeviceDocument,
    "\n  query People {\n    users {\n      id\n      name\n      role\n      createdAt\n      removedAt\n      deviceCount\n    }\n  }\n": typeof types.PeopleDocument,
    "\n  query Invites {\n    invites {\n      id\n      kind\n      name\n      flightId\n      createdBy {\n        name\n      }\n      createdAt\n      expiresAt\n      revokedAt\n      maxUses\n      uses\n      open\n      redemptions {\n        user {\n          name\n        }\n        redeemedAt\n        newUser\n      }\n    }\n  }\n": typeof types.InvitesDocument,
    "\n  query FriendSettings {\n    friendSettings {\n      friendsCanShare\n      shareMaxUses\n      memberMonthlyCapUsd\n    }\n  }\n": typeof types.FriendSettingsDocument,
    "\n  mutation CreateInvite($name: String) {\n    createInvite(name: $name) {\n      id\n      code\n      link\n      shareUrl\n      expiresAt\n    }\n  }\n": typeof types.CreateInviteDocument,
    "\n  mutation RevokeInvite($id: ID!) {\n    revokeInvite(id: $id)\n  }\n": typeof types.RevokeInviteDocument,
    "\n  mutation RemoveUser($id: ID!) {\n    removeUser(id: $id)\n  }\n": typeof types.RemoveUserDocument,
    "\n  mutation SetFriendSettings($input: FriendSettingsInput!) {\n    setFriendSettings(input: $input) {\n      friendsCanShare\n      shareMaxUses\n      memberMonthlyCapUsd\n    }\n  }\n": typeof types.SetFriendSettingsDocument,
    "\n  query SpendCaps {\n    spendCaps {\n      monthlyCapUsd\n      dailyCapUsd\n      hourlyCapUsd\n    }\n  }\n": typeof types.SpendCapsDocument,
    "\n  query FlightAwareSettings {\n    flightAwareSettings {\n      keySet\n      keyHint\n      keySource\n      environmentKeySet\n    }\n    serverInfo {\n      flightData {\n        madeUp\n      }\n    }\n  }\n": typeof types.FlightAwareSettingsDocument,
    "\n  mutation SetFlightAwareKey($key: String) {\n    setFlightAwareKey(key: $key) {\n      keyHint\n    }\n  }\n": typeof types.SetFlightAwareKeyDocument,
    "\n  mutation SetSpendCaps($monthlyCapUsd: Float, $dailyCapUsd: Float, $hourlyCapUsd: Float) {\n    setSpendCaps(\n      monthlyCapUsd: $monthlyCapUsd\n      dailyCapUsd: $dailyCapUsd\n      hourlyCapUsd: $hourlyCapUsd\n    ) {\n      monthlyCapUsd\n    }\n  }\n": typeof types.SetSpendCapsDocument,
    "\n  mutation TestFlightAwareKey($key: String) {\n    testFlightAwareKey(key: $key) {\n      outcome\n      message\n      monthCostUsd\n    }\n  }\n": typeof types.TestFlightAwareKeyDocument,
    "\n  query ServerDetails {\n    serverInfo {\n      build\n      runningAs\n      database\n      openAccess\n      platform\n      release\n      uptime {\n        percent\n        recordingSince\n      }\n      updates {\n        status\n        latest {\n          version\n          url\n        }\n        releasesBehind\n        problem\n      }\n    }\n  }\n": typeof types.ServerDetailsDocument,
    "\n  query PushSettings {\n    pushSettings {\n      mode\n      topic\n      relayUrl\n      ours\n      relay {\n        reachable\n        servesTopic\n        topics\n        version\n        error\n      }\n      notifiableDevices\n    }\n  }\n": typeof types.PushSettingsDocument,
    "\n  mutation SendTestNotifications {\n    sendTestNotifications {\n      deviceId\n      name\n      sent\n      reason\n    }\n  }\n": typeof types.SendTestNotificationsDocument,
    "\n  query SetupStatus {\n    serverInfo {\n      previewOnly\n    }\n    setupStatus {\n      phonesPaired\n      liveFlights\n    }\n  }\n": typeof types.SetupStatusDocument,
    "\n  query SetupKey {\n    flightAwareSettings {\n      keySet\n    }\n  }\n": typeof types.SetupKeyDocument,
    "\n  query Server {\n    serverInfo {\n      startedAt\n      build\n      openAccess\n    }\n  }\n": typeof types.ServerDocument,
    "\n  query UsageSummary {\n    usage {\n      month\n      spentUsd\n      caps {\n        monthlyCapUsd\n      }\n      exhausted\n      flightData {\n        id\n        name\n        madeUp\n      }\n    }\n    serverInfo {\n      realFlightData {\n        name\n      }\n    }\n  }\n": typeof types.UsageSummaryDocument,
    "\n  query TrackedFlights {\n    myFlights {\n      flights {\n        id\n        number\n        airline {\n          iata\n          icao\n        }\n        phase\n        nextPollAt\n        progress\n        origin {\n          iata\n          icao\n        }\n        destination {\n          iata\n          icao\n        }\n        departure {\n          scheduledOut\n          estimatedOut\n          timeZone\n        }\n      }\n    }\n  }\n": typeof types.TrackedFlightsDocument,
    "\n  query KeyCheck {\n    viewer {\n      userId\n    }\n  }\n": typeof types.KeyCheckDocument,
    "\n  query SpendDetail($timeZone: String!) {\n    usage {\n      month\n      spentUsd\n      caps {\n        monthlyCapUsd\n        dailyCapUsd\n        hourlyCapUsd\n      }\n      calls\n      exhausted\n      projectedMonthUsd\n      monthResetsAt\n      hourSpentUsd\n      hourFreesAt\n      daySpentUsd\n      dayFreesAt\n      byDay(days: 31, timeZone: $timeZone) {\n        date\n        calls\n        spentUsd\n        purposes {\n          purpose\n          label\n          spentUsd\n        }\n      }\n      byPurpose {\n        purpose\n        label\n        calls\n        spentUsd\n      }\n      recentCalls {\n        at\n        endpoint\n        purpose\n        status\n        costUsd\n        flightId\n        flightName\n      }\n      flightData {\n        id\n        name\n        madeUp\n      }\n    }\n    serverInfo {\n      realFlightData {\n        name\n      }\n    }\n  }\n": typeof types.SpendDetailDocument,
    "\n  query Telemetry {\n    telemetry {\n      enabled\n      traces\n      logs\n      metrics\n    }\n  }\n": typeof types.TelemetryDocument,
    "\n  query Viewer {\n    viewer {\n      userId\n      name\n      role\n      canManageServer\n    }\n  }\n": typeof types.ViewerDocument,
};
const documents: Documents = {
    "\n  query AuditFeed($limit: Int!, $kinds: [String!]!) {\n    latestAuditEvents(limit: $limit, kinds: $kinds) {\n      id\n      at\n      kind\n      flightId\n      deviceId\n      summary\n      detail\n    }\n  }\n": types.AuditFeedDocument,
    "\n  query FlightList {\n    myFlights {\n      flights {\n        ...ListedFlight\n      }\n      past {\n        ...ListedFlight\n      }\n    }\n  }\n\n  fragment ListedFlight on Flight {\n    id\n    number\n    localDepartureDate\n    airline {\n      iata\n      icao\n    }\n    phase\n    nextPollAt\n    progress\n    origin {\n      iata\n      icao\n    }\n    destination {\n      iata\n      icao\n    }\n    departure {\n      scheduledOut\n      estimatedOut\n      actualOut\n      scheduledOff\n      timeZone\n    }\n    arrival {\n      scheduledIn\n      estimatedIn\n      actualIn\n      scheduledOn\n      estimatedOn\n      actualOn\n      timeZone\n    }\n  }\n": types.FlightListDocument,
    "\n  query FlightDetail($id: ID!) {\n    flight(id: $id) {\n      id\n      number\n      localDepartureDate\n      saved\n      airline {\n        iata\n        icao\n        name\n      }\n      phase\n      progress\n      nextPollAt\n      observedAt\n      distanceMiles\n      codeshares\n      aircraft {\n        type\n        typeCode\n        registration\n      }\n      origin {\n        ...MapAirport\n      }\n      destination {\n        ...MapAirport\n      }\n      divertedTo {\n        ...MapAirport\n      }\n      departure {\n        terminal\n        gate\n        gateWas\n        scheduledOut\n        estimatedOut\n        actualOut\n        scheduledOff\n        estimatedOff\n        actualOff\n        timeZone\n      }\n      arrival {\n        terminal\n        gate\n        baggage\n        scheduledIn\n        estimatedIn\n        actualIn\n        scheduledOn\n        estimatedOn\n        actualOn\n        timeZone\n      }\n      position {\n        latitude\n        longitude\n        altitudeFeet\n        groundSpeedMph\n      }\n      changes {\n        at\n        field\n        text\n      }\n    }\n  }\n\n  fragment MapAirport on Airport {\n    icao\n    iata\n    name\n    city\n    coordinates {\n      latitude\n      longitude\n    }\n  }\n": types.FlightDetailDocument,
    "\n  query FlightCalls($id: ID!) {\n    flight(id: $id) {\n      id\n      calls {\n        at\n        endpoint\n        purpose\n        status\n        costUsd\n      }\n      spend {\n        calls\n        spentUsd\n      }\n    }\n  }\n": types.FlightCallsDocument,
    "\n  mutation AddFlight($id: ID!) {\n    addFlight(id: $id) {\n      id\n    }\n  }\n": types.AddFlightDocument,
    "\n  mutation RemoveFlight($id: ID!) {\n    removeFlight(id: $id)\n  }\n": types.RemoveFlightDocument,
    "\n  query OverviewFlights {\n    myFlights {\n      flights {\n        id\n        number\n        airline {\n          iata\n          icao\n        }\n        phase\n        nextPollAt\n        progress\n        origin {\n          iata\n          icao\n          coordinates {\n            latitude\n            longitude\n          }\n        }\n        destination {\n          iata\n          icao\n          coordinates {\n            latitude\n            longitude\n          }\n        }\n        departure {\n          scheduledOut\n          estimatedOut\n          timeZone\n        }\n        arrival {\n          scheduledIn\n          estimatedIn\n          actualIn\n          actualOn\n          timeZone\n        }\n        position {\n          latitude\n          longitude\n        }\n      }\n    }\n  }\n": types.OverviewFlightsDocument,
    "\n  query OverviewActivity($timeZone: String!) {\n    dailyActivity(days: 7, timeZone: $timeZone) {\n      date\n      polls\n      pollsRefused\n      pollsFailed\n      pushesSent\n    }\n    latest: latestAuditEvents(limit: 40) {\n      id\n      at\n      kind\n      flightId\n      deviceId\n      summary\n      detail\n    }\n    lastCall: latestAuditEvents(limit: 1, kinds: [\"provider.call\"]) {\n      id\n      at\n      kind\n      summary\n      detail\n    }\n    lastPoll: latestAuditEvents(limit: 1, kinds: [\"poll.finished\"]) {\n      id\n      at\n      kind\n      summary\n      detail\n    }\n  }\n": types.OverviewActivityDocument,
    "\n  mutation CreatePairing($name: String) {\n    createPairing(name: $name) {\n      id\n      code\n      link\n      expiresAt\n    }\n  }\n": types.CreatePairingDocument,
    "\n  query PairingStatus($id: ID!) {\n    pairing(id: $id) {\n      id\n      expiresAt\n      redeemedAt\n      deviceName\n    }\n  }\n": types.PairingStatusDocument,
    "\n  query PairedDevices {\n    pairedDevices {\n      keyId\n      name\n      createdAt\n      lastUsedAt\n      current\n      paired\n    }\n  }\n": types.PairedDevicesDocument,
    "\n  mutation RevokePairedDevice($keyId: ID!) {\n    revokePairedDevice(keyId: $keyId)\n  }\n": types.RevokePairedDeviceDocument,
    "\n  query People {\n    users {\n      id\n      name\n      role\n      createdAt\n      removedAt\n      deviceCount\n    }\n  }\n": types.PeopleDocument,
    "\n  query Invites {\n    invites {\n      id\n      kind\n      name\n      flightId\n      createdBy {\n        name\n      }\n      createdAt\n      expiresAt\n      revokedAt\n      maxUses\n      uses\n      open\n      redemptions {\n        user {\n          name\n        }\n        redeemedAt\n        newUser\n      }\n    }\n  }\n": types.InvitesDocument,
    "\n  query FriendSettings {\n    friendSettings {\n      friendsCanShare\n      shareMaxUses\n      memberMonthlyCapUsd\n    }\n  }\n": types.FriendSettingsDocument,
    "\n  mutation CreateInvite($name: String) {\n    createInvite(name: $name) {\n      id\n      code\n      link\n      shareUrl\n      expiresAt\n    }\n  }\n": types.CreateInviteDocument,
    "\n  mutation RevokeInvite($id: ID!) {\n    revokeInvite(id: $id)\n  }\n": types.RevokeInviteDocument,
    "\n  mutation RemoveUser($id: ID!) {\n    removeUser(id: $id)\n  }\n": types.RemoveUserDocument,
    "\n  mutation SetFriendSettings($input: FriendSettingsInput!) {\n    setFriendSettings(input: $input) {\n      friendsCanShare\n      shareMaxUses\n      memberMonthlyCapUsd\n    }\n  }\n": types.SetFriendSettingsDocument,
    "\n  query SpendCaps {\n    spendCaps {\n      monthlyCapUsd\n      dailyCapUsd\n      hourlyCapUsd\n    }\n  }\n": types.SpendCapsDocument,
    "\n  query FlightAwareSettings {\n    flightAwareSettings {\n      keySet\n      keyHint\n      keySource\n      environmentKeySet\n    }\n    serverInfo {\n      flightData {\n        madeUp\n      }\n    }\n  }\n": types.FlightAwareSettingsDocument,
    "\n  mutation SetFlightAwareKey($key: String) {\n    setFlightAwareKey(key: $key) {\n      keyHint\n    }\n  }\n": types.SetFlightAwareKeyDocument,
    "\n  mutation SetSpendCaps($monthlyCapUsd: Float, $dailyCapUsd: Float, $hourlyCapUsd: Float) {\n    setSpendCaps(\n      monthlyCapUsd: $monthlyCapUsd\n      dailyCapUsd: $dailyCapUsd\n      hourlyCapUsd: $hourlyCapUsd\n    ) {\n      monthlyCapUsd\n    }\n  }\n": types.SetSpendCapsDocument,
    "\n  mutation TestFlightAwareKey($key: String) {\n    testFlightAwareKey(key: $key) {\n      outcome\n      message\n      monthCostUsd\n    }\n  }\n": types.TestFlightAwareKeyDocument,
    "\n  query ServerDetails {\n    serverInfo {\n      build\n      runningAs\n      database\n      openAccess\n      platform\n      release\n      uptime {\n        percent\n        recordingSince\n      }\n      updates {\n        status\n        latest {\n          version\n          url\n        }\n        releasesBehind\n        problem\n      }\n    }\n  }\n": types.ServerDetailsDocument,
    "\n  query PushSettings {\n    pushSettings {\n      mode\n      topic\n      relayUrl\n      ours\n      relay {\n        reachable\n        servesTopic\n        topics\n        version\n        error\n      }\n      notifiableDevices\n    }\n  }\n": types.PushSettingsDocument,
    "\n  mutation SendTestNotifications {\n    sendTestNotifications {\n      deviceId\n      name\n      sent\n      reason\n    }\n  }\n": types.SendTestNotificationsDocument,
    "\n  query SetupStatus {\n    serverInfo {\n      previewOnly\n    }\n    setupStatus {\n      phonesPaired\n      liveFlights\n    }\n  }\n": types.SetupStatusDocument,
    "\n  query SetupKey {\n    flightAwareSettings {\n      keySet\n    }\n  }\n": types.SetupKeyDocument,
    "\n  query Server {\n    serverInfo {\n      startedAt\n      build\n      openAccess\n    }\n  }\n": types.ServerDocument,
    "\n  query UsageSummary {\n    usage {\n      month\n      spentUsd\n      caps {\n        monthlyCapUsd\n      }\n      exhausted\n      flightData {\n        id\n        name\n        madeUp\n      }\n    }\n    serverInfo {\n      realFlightData {\n        name\n      }\n    }\n  }\n": types.UsageSummaryDocument,
    "\n  query TrackedFlights {\n    myFlights {\n      flights {\n        id\n        number\n        airline {\n          iata\n          icao\n        }\n        phase\n        nextPollAt\n        progress\n        origin {\n          iata\n          icao\n        }\n        destination {\n          iata\n          icao\n        }\n        departure {\n          scheduledOut\n          estimatedOut\n          timeZone\n        }\n      }\n    }\n  }\n": types.TrackedFlightsDocument,
    "\n  query KeyCheck {\n    viewer {\n      userId\n    }\n  }\n": types.KeyCheckDocument,
    "\n  query SpendDetail($timeZone: String!) {\n    usage {\n      month\n      spentUsd\n      caps {\n        monthlyCapUsd\n        dailyCapUsd\n        hourlyCapUsd\n      }\n      calls\n      exhausted\n      projectedMonthUsd\n      monthResetsAt\n      hourSpentUsd\n      hourFreesAt\n      daySpentUsd\n      dayFreesAt\n      byDay(days: 31, timeZone: $timeZone) {\n        date\n        calls\n        spentUsd\n        purposes {\n          purpose\n          label\n          spentUsd\n        }\n      }\n      byPurpose {\n        purpose\n        label\n        calls\n        spentUsd\n      }\n      recentCalls {\n        at\n        endpoint\n        purpose\n        status\n        costUsd\n        flightId\n        flightName\n      }\n      flightData {\n        id\n        name\n        madeUp\n      }\n    }\n    serverInfo {\n      realFlightData {\n        name\n      }\n    }\n  }\n": types.SpendDetailDocument,
    "\n  query Telemetry {\n    telemetry {\n      enabled\n      traces\n      logs\n      metrics\n    }\n  }\n": types.TelemetryDocument,
    "\n  query Viewer {\n    viewer {\n      userId\n      name\n      role\n      canManageServer\n    }\n  }\n": types.ViewerDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query AuditFeed($limit: Int!, $kinds: [String!]!) {\n    latestAuditEvents(limit: $limit, kinds: $kinds) {\n      id\n      at\n      kind\n      flightId\n      deviceId\n      summary\n      detail\n    }\n  }\n"): typeof import('./graphql').AuditFeedDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query FlightList {\n    myFlights {\n      flights {\n        ...ListedFlight\n      }\n      past {\n        ...ListedFlight\n      }\n    }\n  }\n\n  fragment ListedFlight on Flight {\n    id\n    number\n    localDepartureDate\n    airline {\n      iata\n      icao\n    }\n    phase\n    nextPollAt\n    progress\n    origin {\n      iata\n      icao\n    }\n    destination {\n      iata\n      icao\n    }\n    departure {\n      scheduledOut\n      estimatedOut\n      actualOut\n      scheduledOff\n      timeZone\n    }\n    arrival {\n      scheduledIn\n      estimatedIn\n      actualIn\n      scheduledOn\n      estimatedOn\n      actualOn\n      timeZone\n    }\n  }\n"): typeof import('./graphql').FlightListDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query FlightDetail($id: ID!) {\n    flight(id: $id) {\n      id\n      number\n      localDepartureDate\n      saved\n      airline {\n        iata\n        icao\n        name\n      }\n      phase\n      progress\n      nextPollAt\n      observedAt\n      distanceMiles\n      codeshares\n      aircraft {\n        type\n        typeCode\n        registration\n      }\n      origin {\n        ...MapAirport\n      }\n      destination {\n        ...MapAirport\n      }\n      divertedTo {\n        ...MapAirport\n      }\n      departure {\n        terminal\n        gate\n        gateWas\n        scheduledOut\n        estimatedOut\n        actualOut\n        scheduledOff\n        estimatedOff\n        actualOff\n        timeZone\n      }\n      arrival {\n        terminal\n        gate\n        baggage\n        scheduledIn\n        estimatedIn\n        actualIn\n        scheduledOn\n        estimatedOn\n        actualOn\n        timeZone\n      }\n      position {\n        latitude\n        longitude\n        altitudeFeet\n        groundSpeedMph\n      }\n      changes {\n        at\n        field\n        text\n      }\n    }\n  }\n\n  fragment MapAirport on Airport {\n    icao\n    iata\n    name\n    city\n    coordinates {\n      latitude\n      longitude\n    }\n  }\n"): typeof import('./graphql').FlightDetailDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query FlightCalls($id: ID!) {\n    flight(id: $id) {\n      id\n      calls {\n        at\n        endpoint\n        purpose\n        status\n        costUsd\n      }\n      spend {\n        calls\n        spentUsd\n      }\n    }\n  }\n"): typeof import('./graphql').FlightCallsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation AddFlight($id: ID!) {\n    addFlight(id: $id) {\n      id\n    }\n  }\n"): typeof import('./graphql').AddFlightDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveFlight($id: ID!) {\n    removeFlight(id: $id)\n  }\n"): typeof import('./graphql').RemoveFlightDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query OverviewFlights {\n    myFlights {\n      flights {\n        id\n        number\n        airline {\n          iata\n          icao\n        }\n        phase\n        nextPollAt\n        progress\n        origin {\n          iata\n          icao\n          coordinates {\n            latitude\n            longitude\n          }\n        }\n        destination {\n          iata\n          icao\n          coordinates {\n            latitude\n            longitude\n          }\n        }\n        departure {\n          scheduledOut\n          estimatedOut\n          timeZone\n        }\n        arrival {\n          scheduledIn\n          estimatedIn\n          actualIn\n          actualOn\n          timeZone\n        }\n        position {\n          latitude\n          longitude\n        }\n      }\n    }\n  }\n"): typeof import('./graphql').OverviewFlightsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query OverviewActivity($timeZone: String!) {\n    dailyActivity(days: 7, timeZone: $timeZone) {\n      date\n      polls\n      pollsRefused\n      pollsFailed\n      pushesSent\n    }\n    latest: latestAuditEvents(limit: 40) {\n      id\n      at\n      kind\n      flightId\n      deviceId\n      summary\n      detail\n    }\n    lastCall: latestAuditEvents(limit: 1, kinds: [\"provider.call\"]) {\n      id\n      at\n      kind\n      summary\n      detail\n    }\n    lastPoll: latestAuditEvents(limit: 1, kinds: [\"poll.finished\"]) {\n      id\n      at\n      kind\n      summary\n      detail\n    }\n  }\n"): typeof import('./graphql').OverviewActivityDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreatePairing($name: String) {\n    createPairing(name: $name) {\n      id\n      code\n      link\n      expiresAt\n    }\n  }\n"): typeof import('./graphql').CreatePairingDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query PairingStatus($id: ID!) {\n    pairing(id: $id) {\n      id\n      expiresAt\n      redeemedAt\n      deviceName\n    }\n  }\n"): typeof import('./graphql').PairingStatusDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query PairedDevices {\n    pairedDevices {\n      keyId\n      name\n      createdAt\n      lastUsedAt\n      current\n      paired\n    }\n  }\n"): typeof import('./graphql').PairedDevicesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokePairedDevice($keyId: ID!) {\n    revokePairedDevice(keyId: $keyId)\n  }\n"): typeof import('./graphql').RevokePairedDeviceDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query People {\n    users {\n      id\n      name\n      role\n      createdAt\n      removedAt\n      deviceCount\n    }\n  }\n"): typeof import('./graphql').PeopleDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Invites {\n    invites {\n      id\n      kind\n      name\n      flightId\n      createdBy {\n        name\n      }\n      createdAt\n      expiresAt\n      revokedAt\n      maxUses\n      uses\n      open\n      redemptions {\n        user {\n          name\n        }\n        redeemedAt\n        newUser\n      }\n    }\n  }\n"): typeof import('./graphql').InvitesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query FriendSettings {\n    friendSettings {\n      friendsCanShare\n      shareMaxUses\n      memberMonthlyCapUsd\n    }\n  }\n"): typeof import('./graphql').FriendSettingsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateInvite($name: String) {\n    createInvite(name: $name) {\n      id\n      code\n      link\n      shareUrl\n      expiresAt\n    }\n  }\n"): typeof import('./graphql').CreateInviteDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokeInvite($id: ID!) {\n    revokeInvite(id: $id)\n  }\n"): typeof import('./graphql').RevokeInviteDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveUser($id: ID!) {\n    removeUser(id: $id)\n  }\n"): typeof import('./graphql').RemoveUserDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetFriendSettings($input: FriendSettingsInput!) {\n    setFriendSettings(input: $input) {\n      friendsCanShare\n      shareMaxUses\n      memberMonthlyCapUsd\n    }\n  }\n"): typeof import('./graphql').SetFriendSettingsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SpendCaps {\n    spendCaps {\n      monthlyCapUsd\n      dailyCapUsd\n      hourlyCapUsd\n    }\n  }\n"): typeof import('./graphql').SpendCapsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query FlightAwareSettings {\n    flightAwareSettings {\n      keySet\n      keyHint\n      keySource\n      environmentKeySet\n    }\n    serverInfo {\n      flightData {\n        madeUp\n      }\n    }\n  }\n"): typeof import('./graphql').FlightAwareSettingsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetFlightAwareKey($key: String) {\n    setFlightAwareKey(key: $key) {\n      keyHint\n    }\n  }\n"): typeof import('./graphql').SetFlightAwareKeyDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetSpendCaps($monthlyCapUsd: Float, $dailyCapUsd: Float, $hourlyCapUsd: Float) {\n    setSpendCaps(\n      monthlyCapUsd: $monthlyCapUsd\n      dailyCapUsd: $dailyCapUsd\n      hourlyCapUsd: $hourlyCapUsd\n    ) {\n      monthlyCapUsd\n    }\n  }\n"): typeof import('./graphql').SetSpendCapsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation TestFlightAwareKey($key: String) {\n    testFlightAwareKey(key: $key) {\n      outcome\n      message\n      monthCostUsd\n    }\n  }\n"): typeof import('./graphql').TestFlightAwareKeyDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ServerDetails {\n    serverInfo {\n      build\n      runningAs\n      database\n      openAccess\n      platform\n      release\n      uptime {\n        percent\n        recordingSince\n      }\n      updates {\n        status\n        latest {\n          version\n          url\n        }\n        releasesBehind\n        problem\n      }\n    }\n  }\n"): typeof import('./graphql').ServerDetailsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query PushSettings {\n    pushSettings {\n      mode\n      topic\n      relayUrl\n      ours\n      relay {\n        reachable\n        servesTopic\n        topics\n        version\n        error\n      }\n      notifiableDevices\n    }\n  }\n"): typeof import('./graphql').PushSettingsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SendTestNotifications {\n    sendTestNotifications {\n      deviceId\n      name\n      sent\n      reason\n    }\n  }\n"): typeof import('./graphql').SendTestNotificationsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SetupStatus {\n    serverInfo {\n      previewOnly\n    }\n    setupStatus {\n      phonesPaired\n      liveFlights\n    }\n  }\n"): typeof import('./graphql').SetupStatusDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SetupKey {\n    flightAwareSettings {\n      keySet\n    }\n  }\n"): typeof import('./graphql').SetupKeyDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Server {\n    serverInfo {\n      startedAt\n      build\n      openAccess\n    }\n  }\n"): typeof import('./graphql').ServerDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query UsageSummary {\n    usage {\n      month\n      spentUsd\n      caps {\n        monthlyCapUsd\n      }\n      exhausted\n      flightData {\n        id\n        name\n        madeUp\n      }\n    }\n    serverInfo {\n      realFlightData {\n        name\n      }\n    }\n  }\n"): typeof import('./graphql').UsageSummaryDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TrackedFlights {\n    myFlights {\n      flights {\n        id\n        number\n        airline {\n          iata\n          icao\n        }\n        phase\n        nextPollAt\n        progress\n        origin {\n          iata\n          icao\n        }\n        destination {\n          iata\n          icao\n        }\n        departure {\n          scheduledOut\n          estimatedOut\n          timeZone\n        }\n      }\n    }\n  }\n"): typeof import('./graphql').TrackedFlightsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query KeyCheck {\n    viewer {\n      userId\n    }\n  }\n"): typeof import('./graphql').KeyCheckDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SpendDetail($timeZone: String!) {\n    usage {\n      month\n      spentUsd\n      caps {\n        monthlyCapUsd\n        dailyCapUsd\n        hourlyCapUsd\n      }\n      calls\n      exhausted\n      projectedMonthUsd\n      monthResetsAt\n      hourSpentUsd\n      hourFreesAt\n      daySpentUsd\n      dayFreesAt\n      byDay(days: 31, timeZone: $timeZone) {\n        date\n        calls\n        spentUsd\n        purposes {\n          purpose\n          label\n          spentUsd\n        }\n      }\n      byPurpose {\n        purpose\n        label\n        calls\n        spentUsd\n      }\n      recentCalls {\n        at\n        endpoint\n        purpose\n        status\n        costUsd\n        flightId\n        flightName\n      }\n      flightData {\n        id\n        name\n        madeUp\n      }\n    }\n    serverInfo {\n      realFlightData {\n        name\n      }\n    }\n  }\n"): typeof import('./graphql').SpendDetailDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Telemetry {\n    telemetry {\n      enabled\n      traces\n      logs\n      metrics\n    }\n  }\n"): typeof import('./graphql').TelemetryDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Viewer {\n    viewer {\n      userId\n      name\n      role\n      canManageServer\n    }\n  }\n"): typeof import('./graphql').ViewerDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
