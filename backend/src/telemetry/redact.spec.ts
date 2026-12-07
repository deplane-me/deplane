import {
  forgetSecrets,
  REDACTED,
  redactAny,
  redactAttributes,
  redactString,
  rememberEnvironmentSecrets,
  rememberSecret,
} from './redact.js';

afterEach(() => {
  forgetSecrets();
});

const API_KEY = `sk_${'A1b2C3d4E5'.repeat(4)}xyz`;
const PUSH_TOKEN = 'a3'.repeat(32);
const TICKET = `endpoint${'abcdefgh234567'.repeat(5)}`;
// A connection string's scheme, apart, so the secret scanner doesn't take these made-up ones for real.
const PG = ['postgres', '//'].join(':');

describe('redactString', () => {
  it('redacts the secrets in a link or a logged URL', () => {
    expect(
      redactString(`deplane://pair?code=ABCD-EFGH&ticket=${TICKET}&url=https://x.example`),
    ).toBe(`deplane://pair?code=${REDACTED}&ticket=${REDACTED}&url=https://x.example`);
    expect(redactString('/api/events?token=abc123&topics=flights')).toBe(
      `/api/events?token=${REDACTED}&topics=flights`,
    );
    expect(redactString('https://aeroapi.example/flights/UAL1?key=k&max_pages=1')).toBe(
      `https://aeroapi.example/flights/UAL1?key=${REDACTED}&max_pages=1`,
    );
  });

  it('redacts a URL’s user and password', () => {
    expect(redactString(`${PG}app:hunter22@db:5432/app`)).toBe(`${PG}${REDACTED}@db:5432/app`);
  });

  it('redacts bearer tokens, API keys, push tokens and Iroh tickets wherever they are', () => {
    expect(redactString(`Authorization: Bearer ${API_KEY}`)).toBe(
      `Authorization: Bearer ${REDACTED}`,
    );
    expect(redactString(`key ${API_KEY} refused`)).toBe(`key sk_${REDACTED} refused`);
    expect(redactString(`https://api.push.apple.com/3/device/${PUSH_TOKEN}`)).toBe(
      `https://api.push.apple.com/3/device/${REDACTED}`,
    );
    expect(redactString(`dial ${TICKET} now`)).toBe(`dial ${REDACTED} now`);
  });

  it('leaves ordinary text alone: flights, routes, trace ids', () => {
    const text = 'GET /graphql 200 UAL60 KSFO→KEWR trace 4bf92f3577b34da6a3ce929d0e0e4736';
    expect(redactString(text)).toBe(text);
  });

  it('redacts a value it was told is secret, such as a FlightAware key saved in Settings', () => {
    rememberSecret('FAkey1234567890abcdef');
    expect(redactString('calling with FAkey1234567890abcdef in a message')).toBe(
      `calling with ${REDACTED} in a message`,
    );
  });

  it('ignores short values, which would redact ordinary words', () => {
    rememberSecret('on');
    expect(redactString('on time')).toBe('on time');
  });
});

describe('rememberEnvironmentSecrets', () => {
  it('remembers the environment’s keys, passwords and OTLP header values, not its ids or settings', () => {
    rememberEnvironmentSecrets({
      AEROAPI_KEY: 'flightaware-key-123',
      APNS_KEY_ID: 'ABCDEFGHIJ',
      PUSH_RELAY_URL: 'https://relay.example.com',
      DATABASE_URL: `${PG}app:db-password-1@db:5432/app`,
      OTEL_EXPORTER_OTLP_HEADERS: 'authorization=Basic%20abc,x-scope-orgid=tenant-one-1',
    });
    expect(
      redactString(
        'flightaware-key-123 db-password-1 tenant-one-1 ABCDEFGHIJ https://relay.example.com',
      ),
    ).toBe(`${REDACTED} ${REDACTED} ${REDACTED} ABCDEFGHIJ https://relay.example.com`);
  });
});

describe('redactAttributes', () => {
  it('replaces whole an attribute whose key names a secret, and redacts the rest’s strings', () => {
    expect(
      redactAttributes({
        'http.request.header.authorization': ['Bearer x'],
        'http.request.header.x-apikey': 'fa-key',
        'http.request.header.x-deplane-device': 'device-1',
        'http.response.status_code': 200,
        'url.full': 'https://relay.example/v1/push?token=abc',
        'push.tokens': ['a', 'b'],
        'db.query.text': 'select * from flights where id = $1',
        'flights.leg': 'UAL60',
      }),
    ).toEqual({
      'http.request.header.authorization': REDACTED,
      'http.request.header.x-apikey': REDACTED,
      'http.request.header.x-deplane-device': REDACTED,
      'http.response.status_code': 200,
      'url.full': `https://relay.example/v1/push?token=${REDACTED}`,
      'push.tokens': REDACTED,
      'db.query.text': 'select * from flights where id = $1',
      'flights.leg': 'UAL60',
    });
  });

  it('redacts the strings in an array', () => {
    expect(redactAttributes({ links: [`?code=1234`, 'plain'] })).toEqual({
      links: [`?code=${REDACTED}`, 'plain'],
    });
  });
});

describe('redactAny', () => {
  it('redacts a pino record’s nested fields, as the log export sends them', () => {
    expect(
      redactAny({
        req: {
          method: 'POST',
          url: '/api/pair?code=ABCD',
          headers: { authorization: 'Bearer sk_x', cookie: 'a=b', host: 'deplane.local' },
        },
        pairingCode: 'ABCD-EFGH',
        res: { statusCode: 200 },
        bytes: new Uint8Array([1, 2]),
        list: [{ token: 't' }, 'Bearer abc'],
      }),
    ).toEqual({
      req: {
        method: 'POST',
        url: `/api/pair?code=${REDACTED}`,
        headers: { authorization: REDACTED, cookie: REDACTED, host: 'deplane.local' },
      },
      pairingCode: REDACTED,
      res: { statusCode: 200 },
      bytes: new Uint8Array([1, 2]),
      list: [{ token: REDACTED }, `Bearer ${REDACTED}`],
    });
  });
});
