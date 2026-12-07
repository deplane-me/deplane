import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import { Clock } from '../clock.js';
import { PREVIEW, type DataSource } from '../data-source.js';
import type { Env } from '../env.js';
import { badInput, FlightsError } from '../errors.js';
import { SandboxLimits } from './limits.js';
import { dataSourceUnderPreview, isPreviewOnly } from './preview.js';
import { SandboxSeen } from './seen.js';

// A Preview Server's sandboxes (docs/api.md, "A Preview Server"): a request
// with `X-Deplane-Device: <the app's per-server device id>` is answered in a
// preview data source of its own, `preview:<id>`, with no API key, whatever
// X-Flights-Mode says; it can't reach live, the mock, the shared preview or
// another device's. Off a Preview Server the header is ignored, so the app
// can always send it. access/access.ts reads it (never over Iroh: there a key
// is needed, as ever), and the limits (limits.ts) hold such requests back.

/** The request header that picks a sandbox (lowercase, as Node keeps headers). */
export const DEVICE_HEADER = 'x-deplane-device';

/** The app's per-server device id (docs/api.md, "The app's device id"): 32 lowercase hex characters. */
const DEVICE_ID = /^[0-9a-f]{32}$/u;

/** A device's sandbox: its own preview data source. */
export const sandboxOf = (device: string): DataSource => `${PREVIEW}:${device}`;

/** The device id X-Deplane-Device names: undefined when absent, BAD_INPUT when it isn't one. */
export function deviceFrom(header: string | string[] | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  const value = Array.isArray(header) ? header.join(',') : header;
  if (!DEVICE_ID.test(value)) {
    throw badInput(
      `X-Deplane-Device is the app’s device id for this server (32 lowercase hex characters), not “${value.slice(0, 40)}”.`,
    );
  }
  return value;
}

/** The client's address: the trusted header's first, if one is configured and sent, else the connection's. */
export function clientIp(req: Request, header: string | undefined): string {
  const given = header === undefined ? undefined : req.headers[header];
  const first = (Array.isArray(given) ? given[0] : given)?.split(',')[0]?.trim();
  return first === undefined || first === '' ? (req.socket.remoteAddress ?? 'unknown') : first;
}

@Injectable()
export class Sandboxes {
  /** PREVIEW_ONLY: off it, the header means nothing. */
  readonly enabled: boolean;
  private readonly limits: SandboxLimits;
  private readonly ipHeader: string | undefined;

  constructor(
    config: ConfigService<Env, true>,
    private readonly seen: SandboxSeen,
  ) {
    this.enabled = isPreviewOnly(config);
    this.ipHeader = config.get('PREVIEW_CLIENT_IP_HEADER', { infer: true });
    // Real time, not the flights' clock: a minute here is a minute.
    this.limits = new SandboxLimits({
      perDevicePerMinute: config.get('PREVIEW_PER_DEVICE_PER_MINUTE', { infer: true }),
      perIpPerMinute: config.get('PREVIEW_PER_IP_PER_MINUTE', { infer: true }),
      newSandboxesPerIpPerDay: config.get('PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY', { infer: true }),
    });
  }

  /**
   * The device whose sandbox a request is for, counted against the limits;
   * null off a Preview Server or without the header. BAD_INPUT for a header
   * that isn't a device id, RATE_LIMITED past a limit.
   */
  deviceOf(req: Request): string | null {
    if (!this.enabled) {
      return null;
    }
    const device = deviceFrom(req.headers[DEVICE_HEADER]);
    if (device === undefined) {
      return null;
    }
    const refused = this.limits.admit(device, clientIp(req, this.ipHeader));
    if (refused !== undefined) {
      throw new FlightsError('RATE_LIMITED', refused);
    }
    return device;
  }

  /** Notes the device's sandbox used now (seen.ts), for the idle sandboxes' cleanup. */
  used(device: string): Promise<void> {
    return this.seen.note(sandboxOf(device));
  }

  /**
   * The data source a caller is answered in: a sandboxed caller's own,
   * whatever it asked (X-Flights-Mode isn't even read); else the one it asked
   * for, or the shared preview on a Preview Server (access/access.ts).
   */
  dataSourceFor(previewDevice: string | null, asked: () => DataSource): DataSource {
    if (previewDevice !== null) {
      return sandboxOf(previewDevice);
    }
    return dataSourceUnderPreview(this.enabled, asked());
  }
}

/** What Sandboxes needs, for a module that provides it (access/access.module.ts). */
export const SANDBOX_PROVIDERS = [Sandboxes, SandboxSeen, Clock];
