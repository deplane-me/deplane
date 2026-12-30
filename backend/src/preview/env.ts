import { z } from 'zod';

import { type ProviderChoice, realProviderRefusal, underTest } from '../providers/aeroapi/guard.js';

// PREVIEW_ONLY (preview.ts), part of EnvSchema (src/env.ts), and the
// provider checks it changes.

/**
 * A switch that also takes 1/0 and true/false, any case, read as on/off: for
 * one a deployment is likely to set either way (PREVIEW_ONLY=1).
 */
export const switchOf = (name: string, fallback: 'on' | 'off') =>
  z
    .string()
    .default(fallback)
    .transform((value) => {
      const given = value.trim().toLowerCase();
      if (['on', '1', 'true'].includes(given)) {
        return 'on';
      }
      return ['off', '0', 'false'].includes(given) ? 'off' : value;
    })
    .pipe(z.enum(['on', 'off'], { error: `${name} can be on or off (or 1/0, true/false)` }));

/** A limit a minute or a day: a whole number over 0. */
export const limit = (fallback: number) => z.coerce.number().int().positive().default(fallback);

/** A request header's name, as Node has it: lower case. */
const headerName = () => z.string().trim().toLowerCase().min(1).optional();

export const PREVIEW_ENV = {
  PREVIEW_ONLY: switchOf('PREVIEW_ONLY', 'off').describe(
    'on for a Preview Server (1 and true work too, as do 0 and false for off): preview flights (made up) only, for anyone to try. FlightAware is never used (FLIGHT_PROVIDER and AEROAPI_KEY are ignored), every request is answered in Preview (a sandbox of its own for a request with X-Deplane-Device, which needs no key), and everything that manages the server (its settings, caps, keys, phones, usage, audit trail, the AeroAPI mock) is refused with FORBIDDEN',
  ),
  PREVIEW_PER_DEVICE_PER_MINUTE: limit(120).describe(
    'On a Preview Server: requests a minute one sandbox (X-Deplane-Device) may make; RATE_LIMITED past it',
  ),
  PREVIEW_PER_IP_PER_MINUTE: limit(300).describe(
    'On a Preview Server: sandboxed requests a minute from one client address, all its devices together; RATE_LIMITED past it',
  ),
  PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY: limit(20).describe(
    'On a Preview Server: new sandboxes (device ids not seen before) one client address may start in a day; RATE_LIMITED past it',
  ),
  PREVIEW_SANDBOX_IDLE_DAYS: limit(7).describe(
    'On a Preview Server: days a sandbox (X-Deplane-Device) may go unused before the hourly cleanup deletes it whole (its flights, phone, pushes and trail); the device starts afresh if it comes back',
  ),
  CLIENT_IP_HEADER: headerName().describe(
    "The request header that holds the client's address, set by a proxy you trust (cf-connecting-ip behind Cloudflare); its first address counts for a Preview Server's and a trial server's limits by address. Unset: the connection's own address, and no header is believed",
  ),
  PREVIEW_CLIENT_IP_HEADER: headerName().describe(
    "CLIENT_IP_HEADER's older name, which still works; CLIENT_IP_HEADER is used over it",
  ),
};

type Issue = [string, string];

/**
 * What's wrong with the provider settings, as [variable, message]: with
 * FLIGHT_PROVIDER=aeroapi, the real, billed one is never under tests or CI,
 * and outside production only when asked for (providers/aeroapi/guard.ts).
 * It needs no AEROAPI_KEY: a key saved in Settings does. With auto (the
 * default) the same rule is applied at each call (providers/live-provider.ts). A
 * Preview Server never makes AeroAPI's provider (providers/switched-off.ts):
 * what FLIGHT_PROVIDER and AEROAPI_KEY say is ignored there, not checked.
 */
export function providerIssues(
  env: ProviderChoice & { PREVIEW_ONLY: 'on' | 'off'; AEROAPI_KEY?: string | undefined },
): Issue[] {
  if (env.FLIGHT_PROVIDER !== 'aeroapi' || env.PREVIEW_ONLY === 'on') {
    return [];
  }
  // No AEROAPI_KEY is fine: the key can be saved in Settings once it's up.
  const issues: Issue[] = [];
  const refusal = realProviderRefusal(env, underTest());
  if (refusal !== undefined) {
    issues.push(['FLIGHT_PROVIDER', refusal]);
  }
  return issues;
}
