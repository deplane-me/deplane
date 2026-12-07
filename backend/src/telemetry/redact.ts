import type { Attributes, AttributeValue } from '@opentelemetry/api';

// What never leaves for a telemetry backend: credentials and the things that
// work like them. The FlightAware key, API keys, pairing and invite codes,
// Iroh tickets, push tokens, Authorization and cookie headers, and a
// Preview Server's device ids. Applied to every span (its name, attributes,
// events and status) and every log record (its body and attributes, nested
// ones too) before they're exported (sdk.ts); stdout's log lines are pino's
// as they were (core/logging.ts redacts its own).
//
// Two rules: an attribute whose key names a secret is replaced whole, and in
// any string, a secret's shape is (a query parameter named like one, a URL's
// user and password, a bearer token, an API key, a push token, an Iroh
// ticket) and any value the environment holds as a secret.

export const REDACTED = '[REDACTED]';

/** An attribute (or a nested log field) whose key says it holds a secret. */
const SECRET_KEY =
  /authorization|cookie|api[-_.]?key|apikey|secret|password|passwd|token|ticket|pairing[-_.]?code|invite[-_.]?code|private[-_.]?key|x-deplane-device|signature/iu;

/** A query parameter (in a URL, a link or a logged path) that carries a secret. */
const SECRET_PARAM =
  /([?&](?:key|api_key|apikey|api-key|token|access_token|code|ticket|invite|secret|password|sig|signature)=)[^&#\s"'<>]*/giu;

const PATTERNS: readonly (readonly [RegExp, string])[] = [
  [SECRET_PARAM, `$1${REDACTED}`],
  // A URL's user and password: https://user:pass@host.
  [/(\b[a-z][\w+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/giu, `$1${REDACTED}@`],
  // An Authorization header's value, wherever it ends up.
  [/\b(Bearer|Basic)\s+[\w~+/.=-]+/gu, `$1 ${REDACTED}`],
  // This server's API keys (core/api-keys/api-key.ts): sk_ and 43 base64url characters.
  [/\bsk_[\w-]{20,}/gu, `sk_${REDACTED}`],
  // APNs device and Live Activity tokens (64 hex digits), and anything else that long in hex.
  [/\b[0-9a-f]{64,}\b/giu, REDACTED],
  // Iroh tickets: `endpoint…`/`node…` and a long run of base32.
  [/\b(?:endpoint|node)[a-z2-7]{50,}\b/gu, REDACTED],
];

/** Environment variables whose values are secrets, so a string holding one is redacted too. */
const SECRET_ENV = /KEY|SECRET|TOKEN|PASSWORD|HEADERS/u;

/** The values to look for: secrets from the environment, and any the app adds (`rememberSecret`). */
const known = new Set<string>();

/** Redacts `value` wherever it appears in what's exported from now on (a key saved in Settings). */
export function rememberSecret(value: string | null | undefined): void {
  const trimmed = value?.trim() ?? '';
  // Short values would redact ordinary words.
  if (trimmed.length >= 8) {
    known.add(trimmed);
  }
}

/** The environment's secrets (AEROAPI_KEY, APNS_KEY, DATABASE_URL's password …), remembered. */
export function rememberEnvironmentSecrets(
  env: Readonly<Record<string, string | undefined>>,
): void {
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) {
      continue;
    }
    if (SECRET_ENV.test(name) && !name.startsWith('OTEL_EXPORTER_OTLP_') && !name.endsWith('_ID')) {
      rememberSecret(value);
    }
    if (name === 'DATABASE_URL') {
      try {
        rememberSecret(decodeURIComponent(new URL(value).password));
      } catch {
        // Not a URL: nothing to take from it.
      }
    }
  }
  // OTLP headers (`api-key=…,authorization=…`): each value.
  for (const name of [
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
    'OTEL_EXPORTER_OTLP_LOGS_HEADERS',
    'OTEL_EXPORTER_OTLP_METRICS_HEADERS',
  ]) {
    for (const pair of (env[name] ?? '').split(',')) {
      rememberSecret(pair.slice(pair.indexOf('=') + 1));
    }
  }
}

/** Forgets what was remembered: for tests. */
export function forgetSecrets(): void {
  known.clear();
}

/** A string with every secret's shape, and every known secret, replaced. */
export function redactString(value: string): string {
  let out = value;
  for (const secret of known) {
    if (out.includes(secret)) {
      out = out.split(secret).join(REDACTED);
    }
  }
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** Whether an attribute's key says its value is a secret. */
export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key);
}

function redactAttributeValue(value: AttributeValue | undefined): AttributeValue | undefined {
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    const redacted: unknown = value.map((item: unknown) =>
      typeof item === 'string' ? redactString(item) : item,
    );
    // The same kind of array back: only its strings change.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return redacted as AttributeValue;
  }
  return value;
}

/** Span attributes, redacted: a copy. */
export function redactAttributes(attributes: Attributes): Attributes {
  const out: Attributes = {};
  for (const [key, value] of Object.entries(attributes)) {
    out[key] = isSecretKey(key) ? REDACTED : redactAttributeValue(value);
  }
  return out;
}

/**
 * A log record's body or attribute value (OpenTelemetry's AnyValue: nested
 * maps and arrays, as pino's fields are), redacted: a copy.
 */
export function redactAny(value: unknown): unknown {
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactAny(item));
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Uint8Array)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        isSecretKey(key) ? REDACTED : redactAny(inner),
      ]),
    );
  }
  return value;
}
