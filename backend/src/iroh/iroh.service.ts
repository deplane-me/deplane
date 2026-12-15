import type { Server } from 'node:http';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AbstractHttpAdapter, HttpAdapterHost } from '@nestjs/core';
import type {
  BiStream,
  Connection,
  Endpoint,
  EndpointAddr,
  Incoming,
  PathSnapshot,
} from '@number0/iroh';

import { count, observeIroh } from '../audit/telemetry.js';
import type { Env } from '../env.js';
import { IrohIdentity } from './identity.service.js';
import { ALPN, IrohBinder, ticketFor } from './native.js';
import { proxyStream } from './proxy.js';

/** Iroh's state: GraphQL's `iroh`, and the ticket pairing links carry. */
export interface IrohInfo {
  enabled: boolean;
  endpointId: string | null;
  ticket: string | null;
  /** The connections open now, by the path each is on (none with IROH=off). */
  connections: { direct: number; relay: number };
}

/** The kind of path a connection is on: the selected one's. */
export type PathKind = 'direct' | 'relay' | 'none';

export function pathKind(paths: PathSnapshot[]): PathKind {
  const selected = paths.find((path) => path.isSelected);
  if (selected === undefined) {
    return 'none';
  }
  return selected.isRelay ? 'relay' : 'direct';
}

/**
 * The app over Iroh (IROH-CONTRACT.md), with IROH=on: binds an endpoint with
 * the backend's identity (identity.service.ts) and ALPN `flights/http/1`,
 * accepts the phone's connections, and serves each bidirectional stream as
 * one HTTP request to this process's own HTTP server (proxy.ts). With
 * IROH=off nothing binds and Iroh's native module is never loaded.
 *
 * Starting fails if the endpoint can't bind, so a broken image fails its
 * rollout. Reaching n0's relay is waited for in the background: the app
 * serves HTTP whether or not the relay answers.
 *
 * Every pod with IROH=on binds the same identity. The Deployment runs one
 * replica; during a rollout's surge the old and new pods briefly share the
 * endpoint id, and the phone's next connection lands on whichever discovery
 * and the relay give it (it reconnects on a failed stream).
 */
@Injectable()
export class IrohService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Iroh');
  private endpoint: Endpoint | undefined;
  private endpointId: string | null = null;
  private ticket: string | null = null;
  private readonly open = new Set<Connection>();

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly identity: IrohIdentity,
    private readonly binder: IrohBinder,
    private readonly adapterHost: HttpAdapterHost<AbstractHttpAdapter<Server>>,
  ) {}

  private readonly listeners = new Set<() => void>();

  /** Told when a connection opens, closes or changes path: `iroh { connections }` changed. */
  onConnectionsChanged(listener: () => void): void {
    this.listeners.add(listener);
  }

  private connectionsChanged(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('IROH', { infer: true }) !== 'on') {
      return;
    }
    const endpoint = await this.binder.bind(await this.identity.secretKey(), [ALPN]);
    this.endpoint = endpoint;
    this.endpointId = endpoint.id().toString();
    this.ticket = await ticketFor(this.endpointId);
    this.logger.log(`Iroh endpoint ${endpoint.id().fmtShort()} bound; ticket ${this.ticket}`);
    observeIroh(() => this.openByPath());
    void this.binder.online(endpoint).then(
      () => {
        this.logger.log(`Iroh endpoint online: ${endpoint.addr().toString()}`);
      },
      (error: unknown) => {
        this.logger.warn(`Iroh endpoint not online: ${String(error)}`);
      },
    );
    void this.acceptAll(endpoint);
  }

  async beforeApplicationShutdown(): Promise<void> {
    const endpoint = this.endpoint;
    this.endpoint = undefined;
    await endpoint?.close();
  }

  /** Whether it's on, its id and ticket, and its connections (GraphQL's `iroh` answers all but the ticket). */
  info(): IrohInfo {
    const { direct, relay } = this.openByPath();
    return {
      enabled: this.endpoint !== undefined,
      endpointId: this.endpointId,
      ticket: this.ticket,
      connections: { direct, relay },
    };
  }

  /** The endpoint's full address (id, relay, direct addresses), for the tests. */
  address(): EndpointAddr | undefined {
    return this.endpoint?.addr();
  }

  private openByPath(): Record<PathKind, number> {
    const counts: Record<PathKind, number> = { direct: 0, relay: 0, none: 0 };
    for (const connection of this.open) {
      counts[pathKind(connection.paths())] += 1;
    }
    return counts;
  }

  private async acceptAll(endpoint: Endpoint): Promise<void> {
    for (;;) {
      let incoming: Incoming | null;
      try {
        incoming = await endpoint.acceptNext();
      } catch (error) {
        if (this.endpoint === endpoint) {
          this.logger.error(`Iroh stopped accepting: ${String(error)}`);
        }
        return;
      }
      if (incoming === null) {
        return;
      }
      void this.serveConnection(incoming);
    }
  }

  private async serveConnection(incoming: Incoming): Promise<void> {
    let connection: Connection;
    try {
      connection = await (await incoming.accept()).connect();
    } catch (error) {
      this.logger.warn(`Iroh connection failed to open: ${String(error)}`);
      return;
    }
    const who = connection.remoteId().fmtShort();
    let path = pathKind(connection.paths());
    count('flights.iroh.connections', { path });
    this.logger.log(`Iroh connection from ${who} over ${path}`);
    this.open.add(connection);
    this.connectionsChanged();
    // Iroh starts on the relay and moves to a direct path once hole
    // punching works (or back): each move logged. The callback's argument
    // isn't used: at run time napi calls it error first, (null, paths),
    // whatever index.d.ts says, so the paths are read again here.
    const watch = connection.watchPaths(() => {
      const now = pathKind(connection.paths());
      if (now !== path) {
        this.logger.log(`Iroh connection from ${who} moved from ${path} to ${now}`);
        path = now;
        this.connectionsChanged();
      }
    });
    let streams = 0;
    try {
      for (;;) {
        const bi = await connection.acceptBi();
        streams += 1;
        void this.serveStream(bi);
      }
    } catch {
      // The phone closed the connection, or it timed out.
    } finally {
      this.open.delete(connection);
      this.connectionsChanged();
      await watch.stop().catch(() => {});
      this.logger.log(
        `Iroh connection from ${who} closed after ${streams} streams: ${connection.closeReason() ?? 'gone'}`,
      );
    }
  }

  private async serveStream(bi: BiStream): Promise<void> {
    const outcome = await proxyStream(bi, this.httpPort());
    count('flights.iroh.streams', { outcome });
    if (outcome === 'failed') {
      this.logger.warn('An Iroh stream failed: reset');
    }
  }

  /** The port this process's HTTP server listens on: PORT, or what it got (the tests listen on 0). */
  private httpPort(): number {
    const server: Server | undefined = this.adapterHost.httpAdapter.getHttpServer();
    const address = server?.address();
    return typeof address === 'object' && address !== null
      ? address.port
      : this.config.get('PORT', { infer: true });
  }
}
