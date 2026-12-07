import { NewSandboxes } from './new-sandboxes.js';
import { RateLimiter } from './rate-limit.js';

// A Preview Server's limits for sandboxed requests (sandbox.ts), which come
// with no key: per device and per client address a minute (rate-limit.ts),
// and how many new sandboxes one address may start a day
// (new-sandboxes.ts). In memory, per process: a Preview Server runs one
// replica, and a restart forgets them all, as the relay's do.

/** The limits' settings (env.ts: PREVIEW_PER_DEVICE_PER_MINUTE and the rest). */
export interface SandboxLimitSettings {
  perDevicePerMinute: number;
  perIpPerMinute: number;
  newSandboxesPerIpPerDay: number;
}

/** Why a sandboxed request was turned away (RATE_LIMITED), as the app shows it. */
export const LIMIT_MESSAGES = {
  device: 'Too many requests from this device. Try again in a minute.',
  ip: 'Too many requests from this network. Try again in a minute.',
  sandboxes:
    'Too many new devices have tried this Preview Server from this network today. Try again tomorrow.',
};

/** The three limits together: admit(device, ip) says which one refuses, if any. */
export class SandboxLimits {
  private readonly devices: RateLimiter;
  private readonly ips: RateLimiter;
  private readonly sandboxes: NewSandboxes;

  constructor(settings: SandboxLimitSettings, now: () => number = Date.now) {
    this.devices = new RateLimiter(settings.perDevicePerMinute, now);
    this.ips = new RateLimiter(settings.perIpPerMinute, now);
    this.sandboxes = new NewSandboxes(settings.newSandboxesPerIpPerDay, now);
  }

  /** Takes a request from `device` at `ip`: the refusal's message, or undefined to let it in. */
  admit(device: string, ip: string): string | undefined {
    if (!this.sandboxes.admits(device, ip)) {
      return LIMIT_MESSAGES.sandboxes;
    }
    if (!this.ips.take(ip)) {
      return LIMIT_MESSAGES.ip;
    }
    if (!this.devices.take(device)) {
      return LIMIT_MESSAGES.device;
    }
    this.sandboxes.note(device, ip);
    return undefined;
  }
}
