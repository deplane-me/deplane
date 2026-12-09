import {
  ApnsClient,
  type ApnsOutcome,
  type ApnsRequest,
  isHandle,
  withServer,
} from '@deplane/apns';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Env } from '../env.js';
import { underTest } from '../providers/aeroapi/guard.js';
import { ServerId } from '../server/server-id.service.js';
import { PushIdentity } from './identity.service.js';
import {
  activityTopicOf,
  appOf,
  isOurRelay,
  type PushMode,
  pushModeOf,
  pushRelayUrlOf,
  relayBase,
  topicsOf,
} from './mode.js';
import { type RelayHealth, RelayClient } from './relay-client.js';

/** A handle given to a server that now sends with its own key: gone, so it's dropped until the app registers again. */
const HANDLE_WITHOUT_RELAY: ApnsOutcome = {
  ok: false,
  status: null,
  reason: 'A relay handle, but pushes go straight to APNs (PUSH=apns)',
  gone: true,
  retry: false,
};

/** A push for an app this server doesn't push to (APNS_TOPIC, APNS_TOPICS): failed, its token kept. */
const notOurTopic = (app: string): ApnsOutcome => ({
  ok: false,
  status: null,
  reason: `${app} isn't one of this server's apps (APNS_TOPIC, APNS_TOPICS)`,
  gone: false,
  retry: false,
});

/**
 * Where every push goes, by PUSH (push/mode.ts): `apns`, straight to Apple
 * with APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID (env.ts checks they come
 * together); `relay`, through the push relay at PUSH_RELAY_URL (Deplane's
 * own when it's unset), which holds the key; `off`, nowhere: nothing is written to the outbox, the mutations
 * still work, and startup says so in one line. The rest of push/ sees only
 * `send` and its ApnsOutcome, whichever it is.
 */
@Injectable()
export class ApnsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Pushes');
  private readonly client: ApnsClient | undefined;
  private readonly relay: RelayClient | undefined;
  /** APNS_TOPIC: the app a device that registered no topic is for. */
  readonly topic: string;
  /** Every app this server pushes to: APNS_TOPIC, then APNS_TOPICS (mode.ts, topicsOf). */
  readonly topics: string[];
  readonly mode: PushMode;
  /** With PUSH=relay: PUSH_RELAY_URL, else Deplane's own relay; else undefined. */
  readonly relayUrl: string | undefined;
  /** Where the app asks for handles, with PUSH=relay: PUSH_RELAY_PUBLIC_URL, else PUSH_RELAY_URL; no trailing slash. */
  readonly handleUrl: string | undefined;

  constructor(
    config: ConfigService<Env, true>,
    clock: Clock,
    private readonly server: ServerId,
    private readonly identity: PushIdentity,
  ) {
    this.topic = config.get('APNS_TOPIC', { infer: true });
    this.topics = topicsOf(this.topic, config.get('APNS_TOPICS', { infer: true }));
    const key = config.get('APNS_KEY', { infer: true });
    const keyId = config.get('APNS_KEY_ID', { infer: true });
    const teamId = config.get('APNS_TEAM_ID', { infer: true });
    const vars = {
      PUSH: config.get('PUSH', { infer: true }),
      APNS_KEY: key,
      PUSH_RELAY_URL: config.get('PUSH_RELAY_URL', { infer: true }),
      PREVIEW_ONLY: config.get('PREVIEW_ONLY', { infer: true }),
    };
    this.mode = pushModeOf(vars);
    const relayUrl = pushRelayUrlOf(vars);
    // env.ts refuses PUSH=apns without the three.
    if (this.mode === 'apns' && key !== undefined && keyId !== undefined && teamId !== undefined) {
      this.client = new ApnsClient(
        {
          key,
          keyId,
          teamId,
          topic: this.topic,
          host: config.get('APNS_HOST', { infer: true }),
          refuseApple: underTest(),
        },
        () => clock.now(),
      );
    }
    if (this.mode === 'relay' && relayUrl !== undefined) {
      this.relayUrl = relayUrl;
      this.handleUrl = relayBase(config.get('PUSH_RELAY_PUBLIC_URL', { infer: true }) ?? relayUrl);
      // env.ts refuses a PUSH_RELAY_URL of Deplane's own under tests; the
      // default is refused here, so a test server with nothing set still
      // starts, and says where its pushes would go.
      const refused =
        underTest() && isOurRelay(relayUrl)
          ? 'Deplane’s own push relay is never reached under tests and CI'
          : undefined;
      this.relay = new RelayClient(
        relayUrl,
        (request) => this.identity.sign(request, clock.now()),
        refused,
      );
    }
  }

  /**
   * What the app should register here (docs/PUSH-CONTRACT.md): handles
   * from the relay, bound to this server's key, in RELAY mode; raw tokens in
   * APNS mode (this server holds the app's own key, so a token is no use to
   * it that it couldn't already push to); none when pushes are off.
   */
  get tokenFormat(): 'handle' | 'raw' | 'none' {
    if (this.relay !== undefined) {
      return 'handle';
    }
    return this.client === undefined ? 'none' : 'raw';
  }

  /** This server's key at the relay, base64url (identity.service.ts). */
  serverKey(): Promise<string> {
    return this.identity.publicKey();
  }

  /** Whether pushes go anywhere: without, nothing is written to the outbox or sent. */
  get configured(): boolean {
    return this.client !== undefined || this.relay !== undefined;
  }

  /** The app a device's pushes go to: the one it registered, else APNS_TOPIC. */
  topicFor(device: { topic: string | null }): string {
    return device.topic ?? this.topic;
  }

  /** The topic a device's Live Activity pushes go to. */
  activityTopicFor(device: { topic: string | null }): string {
    return activityTopicOf(this.topicFor(device));
  }

  /**
   * Sends one push; how it went, and the apns-id it went with (the audit
   * trail keeps it). Every payload goes with this server's id as `server`,
   * beside `aps` (withServer), whatever wrote it: the outbox's rows and the
   * test alert alike.
   */
  async send(push: ApnsRequest): Promise<ApnsOutcome & { apnsId: string }> {
    const apnsId = push.apnsId ?? globalThis.crypto.randomUUID();
    if (!this.topics.includes(appOf(push.topic))) {
      // A device registered for an app APNS_TOPICS no longer lists: kept,
      // but sent nothing until it's listed again or the app registers anew.
      return { ...notOurTopic(appOf(push.topic)), apnsId };
    }
    // The relay never adds to or changes a payload, so `server` is added
    // here in both modes.
    if (this.client !== undefined && isHandle(push.token)) {
      // A handle only a relay can open: PUSH was relay when the app registered it.
      return { ...HANDLE_WITHOUT_RELAY, apnsId };
    }
    if (this.client !== undefined) {
      const payload = withServer(push.payload, await this.server.id());
      return { ...(await this.client.send({ ...push, payload, apnsId })), apnsId };
    }
    if (this.relay !== undefined) {
      const payload = withServer(push.payload, await this.server.id());
      return { ...(await this.relay.send({ ...push, payload, apnsId })), apnsId };
    }
    return {
      ok: false,
      status: null,
      reason: 'Pushes are off (PUSH)',
      gone: false,
      retry: false,
      apnsId,
    };
  }

  /** With PUSH=relay, the relay's /health now; else null. */
  relayHealth(): Promise<RelayHealth | null> {
    return this.relay === undefined ? Promise.resolve(null) : this.relay.health(this.topic);
  }

  onApplicationBootstrap(): void {
    if (this.client !== undefined) {
      this.logger.log(
        `Pushes go to APNs with this server's key (PUSH=apns), to ${this.topics.join(', ')}.`,
      );
    } else if (this.relayUrl === undefined) {
      this.logger.log(
        'Pushes are off (PUSH=off, or a Preview Server with no PUSH): no pushes will be sent.',
      );
    } else {
      const whose = isOurRelay(this.relayUrl) ? "Deplane's own" : 'your own';
      this.logger.log(
        `Pushes go through ${whose} push relay at ${this.relayUrl} (PUSH=relay), to ${this.topics.join(', ')}.`,
      );
    }
  }

  onApplicationShutdown(): void {
    this.client?.close();
  }
}
