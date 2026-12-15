import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';
import type { TestFlightAwareKeyMutation } from '@/gql/graphql.ts';
import { uptimeText } from '@/model/uptime.ts';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';

// Settings: the spend caps and the FlightAware key (never whole), which the
// server keeps over its environment's (backend/src/providers/settings/), and
// what the server runs as. The same in every data source, so these always ask live.
// The caps are usage's topic: a change (here or anywhere) reads them again.

const CAPS = graphql(`
  query SpendCaps {
    spendCaps {
      monthlyCapUsd
      dailyCapUsd
      hourlyCapUsd
    }
  }
`);

/** The caps every provider call is held to. */
export const spendCaps = () =>
  queryOptions({
    queryKey: queryKey('usage', 'live', 'caps'),
    queryFn: async ({ signal }) => (await request(CAPS, { signal })).spendCaps,
  });

const FLIGHTAWARE = graphql(`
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
`);

/** FlightAware's key as Settings shows it, and whether this server's live flights are made up. */
export const flightAwareSettings = () =>
  queryOptions({
    queryKey: queryKey('usage', 'live', 'settings'),
    queryFn: async ({ signal }) => {
      const { flightAwareSettings: key, serverInfo } = await request(FLIGHTAWARE, { signal });
      return { ...key, madeUp: serverInfo.flightData.madeUp };
    },
  });

const SET_KEY = graphql(`
  mutation SetFlightAwareKey($key: String) {
    setFlightAwareKey(key: $key) {
      keyHint
    }
  }
`);

/**
 * Saves the key every call uses from now on; null removes the saved one
 * (back to the server's AEROAPI_KEY if it has one, else no key: preview flights).
 */
export const setFlightAwareKey = async (key: string | null): Promise<void> => {
  await request(SET_KEY, { variables: { key } });
};

const SET_CAPS = graphql(`
  mutation SetSpendCaps($monthlyCapUsd: Float, $dailyCapUsd: Float, $hourlyCapUsd: Float) {
    setSpendCaps(
      monthlyCapUsd: $monthlyCapUsd
      dailyCapUsd: $dailyCapUsd
      hourlyCapUsd: $hourlyCapUsd
    ) {
      monthlyCapUsd
    }
  }
`);

/** Changes the caps given; the rest stay. */
export const setSpendCaps = async (change: {
  monthlyCapUsd?: number;
  dailyCapUsd?: number;
  hourlyCapUsd?: number;
}): Promise<void> => {
  await request(SET_CAPS, { variables: change });
};

export type KeyTest = TestFlightAwareKeyMutation['testFlightAwareKey'];

const TEST_KEY = graphql(`
  mutation TestFlightAwareKey($key: String) {
    testFlightAwareKey(key: $key) {
      ok
      outcome
      message
      monthCostUsd
    }
  }
`);

/** Tries a key on FlightAware's free call: the one typed, or the one in use (null). */
export const testFlightAwareKey = async (key: string | null): Promise<KeyTest> =>
  (await request(TEST_KEY, { variables: { key } })).testFlightAwareKey;

const DETAILS = graphql(`
  query ServerDetails {
    server {
      image
      runningAs
      database
      openAccess
    }
    serverInfo {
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
`);

const PUSH = graphql(`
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
`);

const SEND_TESTS = graphql(`
  mutation SendTestNotifications {
    sendTestNotifications {
      deviceId
      name
      sent
      reason
    }
  }
`);

/** The test alert to every phone the server notifies, the way its pushes go; how each went. */
export const sendTestNotifications = async () => (await request(SEND_TESTS)).sendTestNotifications;

/** How the server sends pushes, set by its environment; in RELAY mode, whether the relay answers. */
export const pushSettings = () =>
  queryOptions({
    queryKey: queryKey('server', 'live', 'push'),
    queryFn: async ({ signal }) => (await request(PUSH, { signal })).pushSettings,
  });

/**
 * What the server runs as and on, its release, and whether a newer one is
 * out (the server asks GitHub: serverInfo.updates). No topic: read again
 * when the connection comes back.
 */
export const serverDetails = () =>
  queryOptions({
    queryKey: queryKey('server', 'live', 'details'),
    queryFn: async ({ signal }) => {
      const { server, serverInfo } = await request(DETAILS, { signal });
      // "99.97% · 30 days" (model/uptime.ts), worked out as it's read.
      return { ...server, ...serverInfo, uptimeLine: uptimeText(serverInfo.uptime, new Date()) };
    },
  });
