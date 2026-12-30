import { generateKeyPairSync } from 'node:crypto';

import { EnvSchema } from './env.js';
import { serve } from './pglite/served.js';

/** What EnvSchema says is wrong, as [variable, message]; undefined when nothing is. */
const issues = (env: Record<string, string>) =>
  EnvSchema.safeParse(env).error?.issues.map((issue) => [issue.path.join('.'), issue.message]);

describe('EnvSchema', () => {
  it('defaults everything a local run leaves unset', () => {
    expect(EnvSchema.parse({})).toEqual({
      NODE_ENV: 'development',
      PORT: 3375,
      IMAGE: 'unknown',
      NODE_NAME: 'unknown',
      OTEL_SERVICE_NAME: 'deplane',
      LOG_LEVEL: 'info',
      RATE_LIMIT_PER_MINUTE: 600,
      WEB_UI: 'on',
      OPEN_ACCESS: 'off',
      DATABASE: 'postgres',
      PGLITE_DIR: './data/pglite',
      FLIGHT_PROVIDER: 'auto',
      AEROAPI_BASE_URL: 'https://aeroapi.flightaware.com/aeroapi',
      AEROAPI_MONTHLY_CAP_USD: 5,
      AEROAPI_SEARCH_SHARE: 0.8,
      AEROAPI_HOURLY_CAP_USD: 0.5,
      AEROAPI_DAILY_CAP_USD: 2,
      AEROAPI_RESULT_SETS_PER_MINUTE: 10,
      FLIGHTAWARE_RETENTION_DAYS: 25,
      PREVIEW_ONLY: 'off',
      PREVIEW_PER_DEVICE_PER_MINUTE: 120,
      PREVIEW_PER_IP_PER_MINUTE: 300,
      PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY: 20,
      PREVIEW_SANDBOX_IDLE_DAYS: 7,
      TRIAL: 'off',
      TRIAL_OPEN: 'off',
      TRIAL_FLIGHTS: 2,
      TRIAL_SEARCH_CAP_USD: 0.15,
      TRIAL_NEW_PER_IP_PER_DAY: 5,
      TRIAL_NEW_PER_DAY: 100,
      POLLER: 'on',
      IROH: 'off',
      ROUTE_LABEL: 'Local network',
      PLATFORM: 'other',
      AIRPORT_LAYOUTS: 'on',
      OVERPASS_URL: 'https://overpass-api.de/api/interpreter',
      AIRPORT_LAYOUTS_PER_DAY: 50,
      POLL_EVERY_SECONDS: 5,
      APNS_TOPIC: 'me.deplane.app',
    });
  });

  it('keeps FlightAware’s raw data 25 days by default, and refuses more than the licenses’ 30', () => {
    expect(EnvSchema.parse({ FLIGHTAWARE_RETENTION_DAYS: '30' }).FLIGHTAWARE_RETENTION_DAYS).toBe(
      30,
    );
    expect(EnvSchema.parse({ FLIGHTAWARE_RETENTION_DAYS: '1' }).FLIGHTAWARE_RETENTION_DAYS).toBe(1);
    expect(issues({ FLIGHTAWARE_RETENTION_DAYS: '31' })).toEqual([
      [
        'FLIGHTAWARE_RETENTION_DAYS',
        'FLIGHTAWARE_RETENTION_DAYS can be at most 30: FlightAware’s licenses allow 30',
      ],
    ]);
    expect(issues({ FLIGHTAWARE_RETENTION_DAYS: '0' })?.map(([path]) => path)).toEqual([
      'FLIGHTAWARE_RETENTION_DAYS',
    ]);
    expect(issues({ FLIGHTAWARE_RETENTION_DAYS: '2.5' })?.map(([path]) => path)).toEqual([
      'FLIGHTAWARE_RETENTION_DAYS',
    ]);
  });

  it('reads PREVIEW_ONLY as on or off, from on/off, 1/0 or true/false in any case', () => {
    for (const given of ['on', 'ON', '1', 'true', 'True', ' on ']) {
      expect(EnvSchema.parse({ PREVIEW_ONLY: given }).PREVIEW_ONLY).toBe('on');
    }
    for (const given of ['off', 'Off', '0', 'false', 'FALSE']) {
      expect(EnvSchema.parse({ PREVIEW_ONLY: given }).PREVIEW_ONLY).toBe('off');
    }
    expect(issues({ PREVIEW_ONLY: 'yes' })).toEqual([
      ['PREVIEW_ONLY', 'PREVIEW_ONLY can be on or off (or 1/0, true/false)'],
    ]);
  });

  it('ignores FLIGHT_PROVIDER=aeroapi, even FlightAware’s host under tests, on a Preview Server', () => {
    expect(issues({ FLIGHT_PROVIDER: 'aeroapi' })?.map(([path]) => path)).toEqual([
      'FLIGHT_PROVIDER',
    ]);
    expect(issues({ FLIGHT_PROVIDER: 'aeroapi', PREVIEW_ONLY: '1' })).toBeUndefined();
  });

  it('starts on auto with no key, whatever the host: the key comes from Settings later', () => {
    expect(issues({})).toBeUndefined();
    expect(issues({ FLIGHT_PROVIDER: 'auto' })).toBeUndefined();
  });

  it('refuses a ROUTE_URLS that isn’t label=url pairs', () => {
    expect(issues({ ROUTE_URLS: 'Home=http://10.0.0.5:3000,Office=https://o.example' })).toBe(
      undefined,
    );
    expect(issues({ ROUTE_URLS: 'http://10.0.0.5:3000' })).toEqual([
      ['ROUTE_URLS', 'ROUTE_URLS: “http://10.0.0.5:3000” is not label=url'],
    ]);
    expect(issues({ PLATFORM: 'windows' })?.map(([path]) => path)).toEqual(['PLATFORM']);
  });

  it('refuses WEB_ROOT with WEB_UI=off, which serves no page', () => {
    expect(issues({ WEB_UI: 'off', WEB_ROOT: 'frontend/dist' })).toEqual([
      ['WEB_ROOT', 'WEB_ROOT must be unset with WEB_UI=off (no page is served)'],
    ]);
    expect(issues({ WEB_UI: 'off' })).toBeUndefined();
    expect(issues({ WEB_UI: 'maybe' })?.map(([path]) => path)).toEqual(['WEB_UI']);
  });

  it('starts AeroAPI with no AEROAPI_KEY: one saved in Settings does', () => {
    // A stub's URL: FlightAware's own is refused under tests (guard.spec.ts).
    const stub = { FLIGHT_PROVIDER: 'aeroapi', AEROAPI_BASE_URL: 'http://127.0.0.1:4010/aeroapi' };
    expect(EnvSchema.safeParse(stub).error).toBeUndefined();
    expect(EnvSchema.parse({ ...stub, AEROAPI_KEY: 'test-key' }).AEROAPI_KEY).toBe('test-key');
  });

  it('takes a Postgres URL, as the Deployment and compose.yaml give', () => {
    expect(EnvSchema.parse({ DATABASE_URL: 'postgresql://app:app@db:5432/app' }).DATABASE_URL).toBe(
      'postgresql://app:app@db:5432/app',
    );
  });

  it('runs on PGlite in a directory, with no DATABASE_URL', () => {
    expect(
      EnvSchema.parse({ DATABASE: 'pglite', PGLITE_DIR: '/data/pglite', PGLITE_BACKUP_DIR: '/b' }),
    ).toMatchObject({ DATABASE: 'pglite', PGLITE_DIR: '/data/pglite', PGLITE_BACKUP_DIR: '/b' });
    expect(issues({ DATABASE: 'sqlite' })?.map(([path]) => path)).toEqual(['DATABASE']);
    expect(issues({ DATABASE: 'pglite', PGLITE_DIR: '' })?.map(([path]) => path)).toEqual([
      'PGLITE_DIR',
    ]);
  });

  it('refuses a DATABASE_URL with PGlite, but for the one its own server set', () => {
    const url = 'postgres://postgres@127.0.0.1:41234/postgres';
    expect(issues({ DATABASE: 'pglite', DATABASE_URL: url })).toEqual([
      [
        'DATABASE_URL',
        'DATABASE_URL must be unset with DATABASE=pglite (the data is in PGLITE_DIR)',
      ],
    ]);
    serve(url, async () => {});
    try {
      expect(issues({ DATABASE: 'pglite', DATABASE_URL: url })).toBeUndefined();
      expect(issues({ DATABASE: 'pglite', DATABASE_URL: `${url}x` })?.[0]?.[0]).toBe(
        'DATABASE_URL',
      );
    } finally {
      serve(undefined, async () => {});
    }
    // With Postgres, a URL as ever, and none (what needs the database answers 503).
    expect(issues({ DATABASE: 'postgres', DATABASE_URL: url })).toBeUndefined();
    expect(issues({ DATABASE: 'postgres' })).toBeUndefined();
  });

  it('reads what the Deployment sets', () => {
    expect(
      EnvSchema.parse({ PORT: '8080', IMAGE: '42-abc1234', NODE_ENV: 'production' }),
    ).toMatchObject({
      PORT: 8080,
      IMAGE: '42-abc1234',
      NODE_ENV: 'production',
    });
  });

  it.each([
    [{ PORT: 'eighty' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ NODE_ENV: 'prod' }, 'NODE_ENV'],
    [{ IMAGE: '' }, 'IMAGE'],
    [{ LOG_LEVEL: 'verbose' }, 'LOG_LEVEL'],
    [{ DATABASE_URL: 'mysql://app@localhost/app' }, 'DATABASE_URL'],
    [{ FLIGHT_PROVIDER: 'cirium' }, 'FLIGHT_PROVIDER'],
    [{ AEROAPI_SEARCH_SHARE: '1.5' }, 'AEROAPI_SEARCH_SHARE'],
    [{ AEROAPI_MONTHLY_CAP_USD: '-1' }, 'AEROAPI_MONTHLY_CAP_USD'],
    [{ AEROAPI_HOURLY_CAP_USD: '-0.5' }, 'AEROAPI_HOURLY_CAP_USD'],
    [{ AEROAPI_DAILY_CAP_USD: 'two' }, 'AEROAPI_DAILY_CAP_USD'],
    [{ AEROAPI_ALLOW_LOCAL: 'yes' }, 'AEROAPI_ALLOW_LOCAL'],
  ])('rejects %j, naming %s', (env, name) => {
    expect(EnvSchema.safeParse(env).error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      name,
    ]);
  });

  describe('APNs', () => {
    // Made here, never stored.
    const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    const all = {
      APNS_KEY: key,
      APNS_KEY_ID: 'TESTKEY123',
      APNS_TEAM_ID: 'TESTTEAM12',
      APNS_HOST: 'http://127.0.0.1:4100',
    };
    it('takes all three settings, or none', () => {
      expect(EnvSchema.parse(all)).toMatchObject({ APNS_KEY_ID: 'TESTKEY123' });
      // A Secret's value with its newlines escaped reads the same.
      expect(issues({ ...all, APNS_KEY: key.replaceAll('\n', '\\n') })).toBeUndefined();
      expect(issues({ APNS_KEY: key, APNS_HOST: all.APNS_HOST })?.map(([path]) => path)).toEqual([
        'APNS_KEY_ID',
        'APNS_TEAM_ID',
      ]);
    });

    it('wants an EC private key, without quoting it', () => {
      const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
        .privateKey.export({ type: 'pkcs8', format: 'pem' })
        .toString();
      expect(issues({ ...all, APNS_KEY: rsa })).toEqual([
        ['APNS_KEY', 'APNS_KEY is not an EC (ES256) private key'],
      ]);
      expect(issues({ ...all, APNS_KEY: 'not-a-key' })).toEqual([
        ['APNS_KEY', 'APNS_KEY is not a private key in PEM (the .p8 file’s text)'],
      ]);
    });

    it('refuses Apple’s hosts under tests', () => {
      const { APNS_HOST: _, ...apple } = all;
      expect(issues(apple)?.map(([path]) => path)).toEqual(['APNS_HOST']);
      expect(issues({ ...all, APNS_HOST: 'https://api.push.apple.com' })?.map(([p]) => p)).toEqual([
        'APNS_HOST',
      ]);
    });

    it('takes PUSH=apns only with the key, and PUSH=relay with or without a relay', () => {
      expect(EnvSchema.parse({ ...all, PUSH: 'apns' })).toMatchObject({ PUSH: 'apns' });
      expect(issues({ PUSH: 'apns' })).toEqual([
        ['APNS_KEY', 'PUSH=apns needs APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID'],
      ]);
      // Two of the three: the missing one is named once.
      const { APNS_TEAM_ID: _, ...two } = all;
      expect(issues({ ...two, PUSH: 'apns' })?.map(([p]) => p)).toEqual(['APNS_TEAM_ID']);
      // Deplane's own relay, the default: refused when it would send, not at startup.
      expect(issues({ PUSH: 'relay' })).toBeUndefined();
      expect(issues({})).toBeUndefined();
      expect(
        EnvSchema.parse({ PUSH: 'relay', PUSH_RELAY_URL: 'http://127.0.0.1:8080' }),
      ).toMatchObject({ PUSH: 'relay', PUSH_RELAY_URL: 'http://127.0.0.1:8080' });
      expect(issues({ PUSH: 'off', ...all })).toBeUndefined();
      expect(issues({ PUSH: 'sometimes' })?.map(([p]) => p)).toEqual(['PUSH']);
    });

    it('refuses Deplane’s own relay under tests', () => {
      expect(issues({ PUSH: 'relay', PUSH_RELAY_URL: 'https://relay.deplane.me/' })).toEqual([
        [
          'PUSH_RELAY_URL',
          'Deplane’s own push relay is refused under tests and CI: point PUSH_RELAY_URL at a stub',
        ],
      ]);
    });
  });
});
