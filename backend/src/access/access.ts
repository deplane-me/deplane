import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import { ApiKeysService } from '../core/api-keys/index.js';
import type { DataSource } from '../data-source.js';
import type { Env } from '../env.js';
import { isProxied } from '../iroh/proxied.js';
import { Sandboxes } from '../preview/sandbox.js';
import { type Role, Users } from '../users/users.service.js';
import { AccessRefused } from './refused.js';

// Who may use the API (GraphQL, GET /api/events): a request with an API key
// that has the flights scope, as ever; and, with OPEN_ACCESS=on (off by
// default), a request with no key at all (frontend/DESIGN.md, "Signing in"):
// then anyone who can reach the server on the network can do anything the API
// offers. With it off the web UI signs in, trading a pairing code for a key
// of its own at POST /api/pair, and sends that key like any client. A request
// that sends a key is checked as before (a wrong one is still a 401), and one
// that came over Iroh (iroh/proxied.ts) always needs a key, since Iroh reaches
// past the LAN. On a Preview Server, X-Deplane-Device (preview/sandbox.ts)
// lets a request in with no key, into that device's sandbox, whatever
// OPEN_ACCESS says; never over Iroh. REST routes use it through guard.ts's
// @FlightsAccess(); GraphQL in its context (graphql/context.ts); both get it
// from access.module.ts.

/** The scope a key needs for the API (api-keys/api-key.ts lists it). */
const SCOPE = 'flights';

const NO_KEY = 'A valid API key is required (Authorization: Bearer <key>).';

/** Who's asking. */
export interface Caller {
  /** The key's id, or null for a request with no key (open access, or a sandbox). */
  apiKeyId: string | null;
  /**
   * On a Preview Server, the device whose sandbox the request is for
   * (X-Deplane-Device: preview/sandbox.ts), answered in `preview:<id>`;
   * null otherwise.
   */
  previewDevice: string | null;
  /**
   * The user asking (users/users.service.ts): the key's, or the owner for a
   * key with no user and for a request with no key (open access, a sandbox).
   */
  userId: string;
  /** owner or member: only the owner manages the server (users/member-guard.ts). */
  role: Role;
  /** Whether the user is a trial (trial/): a member held to a few fields and flights. */
  trial: boolean;
}

@Injectable()
export class Access {
  /** OPEN_ACCESS: whether a request with no key is let in. */
  readonly open: boolean;

  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly sandboxes: Sandboxes,
    private readonly users: Users,
    config: ConfigService<Env, true>,
  ) {
    this.open = config.get('OPEN_ACCESS', { infer: true }) === 'on';
  }

  /** PREVIEW_ONLY: a Preview Server, answering in preview data sources only (preview/preview.ts). */
  get previewOnly(): boolean {
    return this.sandboxes.enabled;
  }

  /**
   * The data source a request is answered in: a sandboxed caller's own,
   * whatever it asked (X-Flights-Mode isn't even read); else the one it asked
   * for, or the shared preview on a Preview Server.
   */
  dataSourceFor(caller: Caller, asked: () => DataSource): DataSource {
    return this.sandboxes.dataSourceFor(caller.previewDevice, asked);
  }

  /**
   * The request's caller, or AccessRefused; a FlightsError (BAD_INPUT,
   * RATE_LIMITED) for a sandbox header that isn't a device id or is over its
   * limits.
   */
  async check(req: Request): Promise<Caller> {
    const proxied = isProxied(req.socket.remoteAddress, req.socket.remotePort);
    // Over Iroh the header grants nothing: a key, as ever.
    const previewDevice = proxied ? null : this.sandboxes.deviceOf(req);
    if (previewDevice !== null) {
      // Its last use, for the idle sandboxes' cleanup (preview/seen.ts).
      await this.sandboxes.used(previewDevice);
    }
    const header = req.headers.authorization;
    if (header === undefined || header.trim() === '') {
      if (previewDevice !== null || (this.open && !proxied)) {
        const owner = await this.users.ownerOf();
        return { apiKeyId: null, previewDevice, userId: owner.id, role: 'owner', trial: false };
      }
      throw new AccessRefused('unauthenticated', NO_KEY);
    }
    const apiKeyId = await this.keyOf(header);
    const user = await this.users.ofKey(apiKeyId);
    if (user.disabledAt !== null) {
      // Removing a user revokes their keys too: this is only a race with that.
      throw new AccessRefused('unauthenticated', NO_KEY);
    }
    return { apiKeyId, previewDevice, userId: user.id, role: user.role, trial: user.trial };
  }

  /** The id of the key an Authorization header holds, if it has the scope; else AccessRefused. */
  private async keyOf(header: string): Promise<string> {
    const [scheme, key] = header.split(' ');
    const apiKey =
      scheme?.toLowerCase() === 'bearer' && key !== undefined && key !== ''
        ? await this.apiKeys.authenticate(key)
        : undefined;
    if (apiKey === undefined) {
      throw new AccessRefused('unauthenticated', NO_KEY);
    }
    if (!apiKey.scopes.includes(SCOPE)) {
      throw new AccessRefused('forbidden', `This API key lacks the scope ${SCOPE}.`);
    }
    return apiKey.id;
  }
}
