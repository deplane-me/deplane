import { generateKeyPairSync } from 'node:crypto';

import { configFrom, underTest } from './config.js';

// The relay's environment, as its process reads it at startup.

// Made here, never stored.
const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();
const handleKey = Buffer.alloc(32, 5);
const apns = {
  APNS_KEY: key,
  APNS_KEY_ID: 'TESTKEY123',
  APNS_TEAM_ID: 'TESTTEAM12',
  APNS_HOST: 'http://127.0.0.1:4100',
  RELAY_HANDLE_KEY: handleKey.toString('base64'),
};

describe('the relay’s environment', () => {
  it('needs the APNs key and a handle key, and defaults the rest: raw tokens off', () => {
    expect(configFrom(apns)).toEqual({
      apns: { key, keyId: 'TESTKEY123', teamId: 'TESTTEAM12', host: 'http://127.0.0.1:4100' },
      topics: ['me.deplane.app'],
      port: 8080,
      trustProxy: false,
      clientIpHeader: null,
      limits: { perIp: 120, perToken: 30, testPerToken: 3, perServer: 600, handlesPerToken: 20 },
      handleKeys: [handleKey],
      handleTtlDays: 60,
      allowRawTokens: false,
      version: 'dev',
    });
  });

  it('takes the handle key as base64 or hex, and the previous one after it', () => {
    const previous = Buffer.alloc(32, 6);
    expect(
      configFrom({
        ...apns,
        RELAY_HANDLE_KEY: handleKey.toString('hex'),
        RELAY_HANDLE_KEY_PREVIOUS: previous.toString('base64'),
      }).handleKeys,
    ).toEqual([handleKey, previous]);
    const { RELAY_HANDLE_KEY: _key, ...without } = apns;
    expect(() => configFrom(without)).toThrow('RELAY_HANDLE_KEY is required');
    expect(() => configFrom({ ...apns, RELAY_HANDLE_KEY: 'short' })).toThrow(
      'RELAY_HANDLE_KEY must be 32 bytes',
    );
    expect(() => configFrom({ ...apns, RELAY_HANDLE_KEY_PREVIOUS: 'c2hvcnQ=' })).toThrow(
      'RELAY_HANDLE_KEY_PREVIOUS must be 32 bytes',
    );
  });

  it('takes raw tokens only with ALLOW_RAW_TOKENS=on', () => {
    expect(configFrom({ ...apns, ALLOW_RAW_TOKENS: 'on' }).allowRawTokens).toBe(true);
    expect(configFrom({ ...apns, ALLOW_RAW_TOKENS: 'off' }).allowRawTokens).toBe(false);
    expect(() => configFrom({ ...apns, ALLOW_RAW_TOKENS: 'yes' })).toThrow(
      'ALLOW_RAW_TOKENS must be on or off',
    );
  });

  it('reads the client’s address from one header when told to, not with X-Forwarded-For too', () => {
    expect(configFrom({ ...apns, RELAY_CLIENT_IP_HEADER: 'CF-Connecting-IP' })).toMatchObject({
      trustProxy: false,
      clientIpHeader: 'cf-connecting-ip',
    });
    expect(() => configFrom({ ...apns, RELAY_CLIENT_IP_HEADER: 'cf connecting ip' })).toThrow(
      'RELAY_CLIENT_IP_HEADER must be a header name',
    );
    expect(() =>
      configFrom({ ...apns, RELAY_CLIENT_IP_HEADER: 'cf-connecting-ip', RELAY_TRUST_PROXY: 'on' }),
    ).toThrow('RELAY_CLIENT_IP_HEADER and RELAY_TRUST_PROXY=on can’t both be set');
  });

  it('reads what it’s given', () => {
    expect(
      configFrom({
        ...apns,
        APNS_KEY: key.replaceAll('\n', '\\n'),
        RELAY_TOPICS: 'com.example.one, com.example.two',
        PORT: '9000',
        RELAY_TRUST_PROXY: 'on',
        RELAY_PER_IP_PER_MINUTE: '600',
        RELAY_PER_TOKEN_PER_MINUTE: '60',
        RELAY_TEST_PER_TOKEN_PER_MINUTE: '1',
        RELAY_PER_SERVER_PER_MINUTE: '50',
        RELAY_HANDLES_PER_TOKEN_PER_MINUTE: '5',
        RELAY_HANDLE_TTL_DAYS: '30',
        IMAGE: '7-abc1234',
      }),
    ).toMatchObject({
      topics: ['com.example.one', 'com.example.two'],
      port: 9000,
      trustProxy: true,
      handleTtlDays: 30,
      limits: { perIp: 600, perToken: 60, testPerToken: 1, perServer: 50, handlesPerToken: 5 },
      version: '7-abc1234',
    });
  });

  it('names everything that’s wrong, without quoting the key', () => {
    expect(() => configFrom({})).toThrow(
      'APNS_KEY is required; APNS_KEY_ID is required; APNS_TEAM_ID is required',
    );
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect(() => configFrom({ ...apns, APNS_KEY: rsa })).toThrow(
      'APNS_KEY is not an EC (ES256) private key',
    );
    expect(() => configFrom({ ...apns, APNS_KEY: 'secret-text' })).toThrow(
      'APNS_KEY is not a private key in PEM',
    );
    expect(() => configFrom({ ...apns, APNS_KEY: 'secret-text' })).not.toThrow('secret-text');
    expect(() =>
      configFrom({
        ...apns,
        APNS_HOST: 'not a url',
        RELAY_TOPICS: 'flights',
        PORT: '70000',
        RELAY_TRUST_PROXY: 'yes',
        RELAY_PER_IP_PER_MINUTE: '0',
        RELAY_PER_TOKEN_PER_MINUTE: 'many',
      }),
    ).toThrow(
      'APNS_HOST must be a URL; RELAY_TOPICS must be a comma-separated list of bundle ids; PORT must be a port number; RELAY_TRUST_PROXY must be on or off; RELAY_PER_IP_PER_MINUTE must be a whole number above 0; RELAY_PER_TOKEN_PER_MINUTE must be a whole number above 0',
    );
    expect(() => configFrom({ ...apns, RELAY_TOPICS: ' , ' })).toThrow('RELAY_TOPICS');
  });

  it('refuses Apple’s hosts under tests and CI', () => {
    const { APNS_HOST: _, ...apple } = apns;
    expect(() => configFrom(apple)).toThrow('APNs is refused under tests and CI');
    expect(() => configFrom({ ...apns, APNS_HOST: 'https://api.push.apple.com' })).toThrow(
      'APNs is refused under tests and CI',
    );
    // Outside them, Apple's hosts are the default.
    expect(configFrom(apple, false).apns.host).toBeUndefined();
    expect(underTest()).toBe(true);
    expect(underTest({ CI: 'true' })).toBe(true);
    expect(underTest({ NODE_ENV: 'test' })).toBe(true);
    expect(underTest({ CI: 'false' })).toBe(false);
    expect(underTest({})).toBe(false);
  });
});
