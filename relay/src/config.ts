import { isApple, parseKey } from '@deplane/apns';

// The relay's whole configuration, from its environment, checked once at
// startup: a bad or missing variable stops it with the variable's name
// (never the key's text). relay/README.md lists them.

interface Limits {
  /** POSTs a minute from one client address (/v1/push and /v1/test together). */
  perIp: number;
  /** /v1/push a minute to one device token. */
  perToken: number;
  /** /v1/test a minute to one device token. */
  testPerToken: number;
  /** /v1/push and /v1/test a minute from one server (by its key), whatever the address. */
  perServer: number;
  /** /v1/handles a minute for one device token. */
  handlesPerToken: number;
}

export interface RelayConfig {
  apns: { key: string; keyId: string; teamId: string; host: string | undefined };
  /** The bundle ids served: each, and each plus .push-type.liveactivity. */
  topics: string[];
  port: number;
  /** Read the client's address from X-Forwarded-For (behind a proxy that sets it). */
  trustProxy: boolean;
  /**
   * Read the client's address from this one header instead (lowercase), e.g.
   * cf-connecting-ip behind Cloudflare, which sets it itself. Null: not.
   */
  clientIpHeader: string | null;
  limits: Limits;
  /**
   * The keys handles are sealed with (RELAY_HANDLE_KEY, then
   * RELAY_HANDLE_KEY_PREVIOUS): new ones with the first, and a handle opens
   * with either, so the key can be changed without dropping every handle.
   */
  handleKeys: Buffer[];
  /** How long a new handle lasts, in days (RELAY_HANDLE_TTL_DAYS). */
  handleTtlDays: number;
  /**
   * ALLOW_RAW_TOKENS: take raw device tokens (/v1/push, /v1/test with
   * `token`) as well as handles. Off by default; on only for apps from
   * before handles, and to go (relay/README.md).
   */
  allowRawTokens: boolean;
  /** This build, for /health (IMAGE). */
  version: string;
}

type Vars = Record<string, string | undefined>;

const DEFAULT_TOPICS = ['me.deplane.app'];

/** Whether this process is under the test runner or in CI: Apple is refused there. */
export const underTest = (vars: Vars = process.env): boolean =>
  vars.VITEST !== undefined ||
  vars.NODE_ENV === 'test' ||
  (vars.CI !== undefined && vars.CI !== '' && vars.CI !== 'false');

const BUNDLE_ID = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/u;
const HEADER_NAME = /^[a-z0-9-]+$/u;

/** The variables, read one at a time, keeping what's wrong with each. */
class Reader {
  readonly problems: string[] = [];

  constructor(private readonly vars: Vars) {}

  given(name: string): string | undefined {
    const value = this.vars[name];
    return value === undefined || value === '' ? undefined : value;
  }

  required(name: string): string {
    const value = this.given(name);
    if (value === undefined) {
      this.problems.push(`${name} is required`);
    }
    return value ?? '';
  }

  count(name: string, fallback: number): number {
    const text = this.given(name);
    if (text === undefined) {
      return fallback;
    }
    const value = Number(text);
    if (!Number.isInteger(value) || value < 1) {
      this.problems.push(`${name} must be a whole number above 0`);
    }
    return value;
  }
}

/** The key, its id and team, and where APNs is: never Apple under tests. */
function apnsOf(read: Reader, testing: boolean): RelayConfig['apns'] {
  const key = read.required('APNS_KEY');
  const keyId = read.required('APNS_KEY_ID');
  const teamId = read.required('APNS_TEAM_ID');
  if (key !== '') {
    try {
      if (parseKey(key).asymmetricKeyType !== 'ec') {
        read.problems.push('APNS_KEY is not an EC (ES256) private key');
      }
    } catch {
      read.problems.push('APNS_KEY is not a private key in PEM (the .p8 file’s text)');
    }
  }
  const host = read.given('APNS_HOST');
  if (host !== undefined && !URL.canParse(host)) {
    read.problems.push('APNS_HOST must be a URL');
  }
  if (testing && (host === undefined || isApple(host))) {
    read.problems.push('APNs is refused under tests and CI: point APNS_HOST at a stub');
  }
  return { key, keyId, teamId, host };
}

function topicsOf(read: Reader): string[] {
  const topics =
    read
      .given('RELAY_TOPICS')
      ?.split(',')
      .map((topic) => topic.trim())
      .filter((topic) => topic !== '') ?? DEFAULT_TOPICS;
  if (topics.length === 0 || !topics.every((topic) => BUNDLE_ID.test(topic))) {
    read.problems.push('RELAY_TOPICS must be a comma-separated list of bundle ids');
  }
  return topics;
}

/** The relay's settings, or a throw naming every variable that's wrong. `testing`: this process is under tests or CI. */
export function configFrom(vars: Vars = process.env, testing = underTest()): RelayConfig {
  const read = new Reader(vars);
  const apns = apnsOf(read, testing);
  const topics = topicsOf(read);
  const port = read.count('PORT', 8080);
  if (port > 65_535) {
    read.problems.push('PORT must be a port number');
  }
  const proxy = read.given('RELAY_TRUST_PROXY') ?? 'off';
  if (proxy !== 'on' && proxy !== 'off') {
    read.problems.push('RELAY_TRUST_PROXY must be on or off');
  }
  const header = read.given('RELAY_CLIENT_IP_HEADER')?.trim().toLowerCase();
  if (header !== undefined && !HEADER_NAME.test(header)) {
    read.problems.push('RELAY_CLIENT_IP_HEADER must be a header name, like cf-connecting-ip');
  }
  if (header !== undefined && proxy === 'on') {
    read.problems.push('RELAY_CLIENT_IP_HEADER and RELAY_TRUST_PROXY=on can’t both be set');
  }
  const limits = {
    perIp: read.count('RELAY_PER_IP_PER_MINUTE', 120),
    perToken: read.count('RELAY_PER_TOKEN_PER_MINUTE', 30),
    testPerToken: read.count('RELAY_TEST_PER_TOKEN_PER_MINUTE', 3),
    perServer: read.count('RELAY_PER_SERVER_PER_MINUTE', 600),
    handlesPerToken: read.count('RELAY_HANDLES_PER_TOKEN_PER_MINUTE', 20),
  };
  const handleKeys = handleKeysOf(read);
  const handleTtlDays = read.count('RELAY_HANDLE_TTL_DAYS', 60);
  const raw = read.given('ALLOW_RAW_TOKENS') ?? 'off';
  if (raw !== 'on' && raw !== 'off') {
    read.problems.push('ALLOW_RAW_TOKENS must be on or off');
  }
  if (read.problems.length > 0) {
    throw new Error(`The relay's environment is wrong: ${read.problems.join('; ')}.`);
  }
  const version = read.given('IMAGE') ?? 'dev';
  return {
    apns,
    topics,
    port,
    trustProxy: proxy === 'on',
    clientIpHeader: header ?? null,
    limits,
    handleKeys,
    handleTtlDays,
    allowRawTokens: raw === 'on',
    version,
  };
}

/** A 32-byte key, given as 64 hex characters or as base64 (`openssl rand -base64 32`). */
function keyOf(text: string): Buffer | undefined {
  const trimmed = text.trim();
  const key = /^[0-9A-Fa-f]{64}$/u.test(trimmed)
    ? Buffer.from(trimmed, 'hex')
    : Buffer.from(trimmed, 'base64');
  return key.length === 32 ? key : undefined;
}

/** RELAY_HANDLE_KEY (required), then RELAY_HANDLE_KEY_PREVIOUS if given. */
function handleKeysOf(read: Reader): Buffer[] {
  const keys: Buffer[] = [];
  for (const name of ['RELAY_HANDLE_KEY', 'RELAY_HANDLE_KEY_PREVIOUS'] as const) {
    const text = name === 'RELAY_HANDLE_KEY' ? read.required(name) : read.given(name);
    if (text === undefined || text === '') {
      continue;
    }
    const key = keyOf(text);
    if (key === undefined) {
      read.problems.push(`${name} must be 32 bytes, as base64 (openssl rand -base64 32) or hex`);
    } else {
      keys.push(key);
    }
  }
  return keys;
}
