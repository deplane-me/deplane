import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../env.js';
import { IrohIdentity } from '../iroh/identity.service.js';
import { endpointIdOf, ticketFor } from '../iroh/native.js';
import { nameOf } from '../server/routes.js';

/**
 * Where a paired phone reaches the backend: the Iroh ticket with IROH=on
 * (from the identity in the database, so `cli pair` gives the app's ticket
 * without binding an endpoint of its own), and PUBLIC_URL when it's set.
 */
@Injectable()
export class PairingAddress {
  private ticketOnce: Promise<string> | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly identity: IrohIdentity,
  ) {}

  /** The ticket; null with IROH=off. */
  ticket(): Promise<string | null> {
    if (this.config.get('IROH', { infer: true }) !== 'on') {
      return Promise.resolve(null);
    }
    this.ticketOnce ??= this.identity
      .secretKey()
      .then(endpointIdOf)
      .then(ticketFor)
      .catch((error: unknown) => {
        // Not kept: the next pairing tries again.
        this.ticketOnce = undefined;
        throw error;
      });
    return this.ticketOnce;
  }

  /** The server's name, as serverInfo says it: SERVER_NAME, else the platform's (an invite's link says it). */
  serverName(): string {
    return nameOf(this.config.get('SERVER_NAME'), this.config.get('PLATFORM'));
  }

  /** PUBLIC_URL, without a trailing slash; null when unset. */
  url(): string | null {
    const url = this.config.get('PUBLIC_URL', { infer: true });
    return url === undefined ? null : url.replace(/\/+$/u, '');
  }
}
