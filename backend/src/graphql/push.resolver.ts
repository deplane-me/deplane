import { Args, Context, ID, Info, Mutation, Query, Resolver } from '@nestjs/graphql';
import { type GraphQLResolveInfo, responsePathAsArray } from 'graphql';

import { ActivitiesService } from '../push/activities.service.js';
import { ApnsService } from '../push/apns.service.js';
import { type DeviceRow, DevicesService } from '../push/devices.service.js';
import { topicOf } from '../push/input.js';
import { isOurRelay } from '../push/mode.js';
import { TestNotificationService } from '../push/test-notification.service.js';
import type { GraphqlContext } from './loaders.js';
import {
  ApnsEnvironment,
  Device,
  PushMode,
  PushRegistration,
  PushSettings,
  PushStatus,
  PushTokenFormat,
  RegisterDeviceInput,
  TestNotificationResult,
} from './models/push.js';

const MODES = { apns: PushMode.APNS, relay: PushMode.RELAY, off: PushMode.OFF } as const;
const TOKEN_FORMATS = {
  handle: PushTokenFormat.HANDLE,
  raw: PushTokenFormat.RAW,
  none: PushTokenFormat.NONE,
} as const;

const asDevice = (row: DeviceRow): Device => ({
  id: row.id,
  name: row.name,
  environment:
    row.environment === 'production' ? ApnsEnvironment.PRODUCTION : ApnsEnvironment.DEVELOPMENT,
  notifications: row.notifications,
  liveActivities: row.liveActivities,
  notify: row.notify,
  hasApnsToken: row.apnsToken !== null,
  hasStartToken: row.startToken !== null,
  updatedAt: row.updatedAt,
});

/**
 * Pushes (PUSH-CONTRACT.md): the app registers its device and reports its
 * Live Activities, in the request's data source. Behind the same API key as the
 * rest. A device is the key's that registered it: another key's writes are
 * FORBIDDEN, and its pushStatus shows no device (docs/api.md, "Devices and
 * their keys").
 */
@Resolver()
export class PushResolver {
  constructor(
    private readonly devices: DevicesService,
    private readonly activities: ActivitiesService,
    private readonly test: TestNotificationService,
    private readonly apns: ApnsService,
  ) {}

  @Query(() => PushStatus, {
    description: 'Whether the backend can push, and the device as registered in this data source.',
  })
  async pushStatus(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Context() context: GraphqlContext,
  ): Promise<PushStatus> {
    const row = await this.devices.device(context.dataSource, deviceId);
    // Another key's device isn't shown: it's as if it weren't registered.
    const shown = row !== null && (await this.devices.visibleTo(row, context.apiKeyId));
    return { configured: this.apns.configured, device: shown ? asDevice(row) : null };
  }

  @Query(() => PushSettings, {
    description:
      'Added: how this server sends pushes (its environment’s PUSH), and in RELAY mode whether the relay answers now.',
  })
  async pushSettings(): Promise<PushSettings> {
    const relayUrl = this.apns.relayUrl ?? null;
    return {
      mode: MODES[this.apns.mode],
      topic: this.apns.topic,
      topics: this.apns.topics,
      relayUrl,
      ours: relayUrl !== null && isOurRelay(relayUrl),
      relay: await this.apns.relayHealth(),
      notifiableDevices: (await this.devices.notifiable()).length,
    };
  }

  @Query(() => PushRegistration, {
    description:
      'Added: what the app registers here and how (docs/PUSH-CONTRACT.md): relay handles bound to this server, raw tokens, or none. Asks nothing of the relay.',
  })
  async pushRegistration(): Promise<PushRegistration> {
    const tokens = TOKEN_FORMATS[this.apns.tokenFormat];
    const handles = tokens === PushTokenFormat.HANDLE;
    return {
      tokens,
      topic: this.apns.topic,
      topics: this.apns.topics,
      relayUrl: handles ? (this.apns.handleUrl ?? null) : null,
      serverKey: handles ? await this.apns.serverKey() : null,
    };
  }

  @Mutation(() => Device, {
    description: 'Upserts by deviceId; moves the device to this request’s data source.',
  })
  async registerDevice(
    @Args('input') input: RegisterDeviceInput,
    @Context() context: GraphqlContext,
  ): Promise<Device> {
    const row = await this.devices.register(
      context.dataSource,
      {
        deviceId: input.deviceId,
        name: input.name ?? null,
        environment:
          input.environment === ApnsEnvironment.PRODUCTION ? 'production' : 'development',
        apnsToken: input.apnsToken ?? null,
        startToken: input.startToken ?? null,
        notifications: input.notifications,
        liveActivities: input.liveActivities,
        notify: input.notify ?? null,
        topic: topicOf(input.topic ?? null, this.apns.topics),
      },
      context.apiKeyId,
    );
    return asDevice(row);
  }

  @Mutation(() => Device, {
    nullable: true,
    description:
      'Added: whether this server sends the device anything, without sending its tokens again; in whatever data source it’s registered in. False cancels what’s waiting to go to it. Null if the device isn’t registered here.',
  })
  async setDeviceNotify(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Args('notify') notify: boolean,
    @Context() context: GraphqlContext,
  ): Promise<Device | null> {
    const row = await this.devices.setNotify(
      context.dataSource,
      deviceId,
      notify,
      context.apiKeyId,
    );
    return row === null ? null : asDevice(row);
  }

  @Mutation(() => Boolean, {
    description: 'True if the device was registered in this data source.',
  })
  removeDevice(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.devices.remove(context.dataSource, deviceId, context.apiKeyId);
  }

  @Mutation(() => Boolean, {
    description:
      'The app reports the update token of an activity it (or a push) started. False if the device or flight isn’t known in this data source.',
  })
  registerLiveActivity(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Args('flightId', { type: () => ID }) flightId: string,
    @Args('token') token: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.activities.register(
      context.dataSource,
      deviceId,
      flightId,
      token,
      context.apiKeyId,
    );
  }

  @Mutation(() => Boolean, {
    description:
      'The activity ended on the phone (swiped away or ended by the app). The backend doesn’t start another for that flight on that device.',
  })
  endLiveActivity(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Args('flightId', { type: () => ID }) flightId: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.activities.end(context.dataSource, deviceId, flightId, context.apiKeyId);
  }

  @Mutation(() => Boolean, {
    description:
      'Sends one alert to the device now. False with a reason in `errors` when APNs isn’t configured or the device has no token.',
  })
  async sendTestNotification(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Context() context: GraphqlContext,
    @Info() info: GraphQLResolveInfo,
  ): Promise<boolean> {
    const error = await this.test.send(context.dataSource, deviceId, context.apiKeyId);
    if (error === undefined) {
      return true;
    }
    // False, and the reason beside it (options.ts adds these to the answer).
    context.softErrors.push({
      message: error.message,
      path: responsePathAsArray(info.path),
      extensions: { code: error.code },
    });
    return false;
  }

  // The server's own settings at work, and the phones' names: a Preview
  // Server refuses it (preview/preview.ts), as pairedDevices.
  @Mutation(() => [TestNotificationResult], {
    description:
      'Added: sends the test alert (sendTestNotification’s) to every phone pushSettings.notifiableDevices counts, the way every push goes (PUSH), and says how each went. PROVIDER_UNAVAILABLE when pushes are off; an empty list when there are no phones.',
  })
  async sendTestNotifications(): Promise<TestNotificationResult[]> {
    const outcomes = await this.test.sendAll();
    return outcomes.map(({ device, sent, reason }) => ({
      deviceId: device.id,
      name: device.name,
      sent,
      reason,
    }));
  }
}
