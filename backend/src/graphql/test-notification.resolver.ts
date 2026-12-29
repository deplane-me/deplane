import { Args, Context, ID, Info, Mutation, Resolver } from '@nestjs/graphql';
import { type GraphQLResolveInfo, responsePathAsArray } from 'graphql';

import { FlightsError } from '../errors.js';
import { TestNotificationService } from '../push/test-notification.service.js';
import type { GraphqlContext } from './loaders.js';
import { TestNotificationResult } from './models/push.js';

/** Test alerts, to one phone or every one (PUSH-CONTRACT.md). */
@Resolver()
export class TestNotificationResolver {
  constructor(private readonly test: TestNotificationService) {}

  @Mutation(() => TestNotificationResult, {
    description:
      'Sends one alert to the device now, and says how it went: `sent`, or APNs’ (or the relay’s) `reason`. An error when it can’t be tried: PROVIDER_UNAVAILABLE when pushes are off, NOT_FOUND for a device not registered here, FORBIDDEN for another key’s, BAD_INPUT when it has no notification token yet.',
  })
  async testNotification(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Context() context: GraphqlContext,
  ): Promise<TestNotificationResult> {
    const { device, sent, reason } = await this.test.send(
      context.dataSource,
      deviceId,
      context.apiKeyId,
    );
    return { deviceId: device.id, name: device.name, sent, reason };
  }

  @Mutation(() => Boolean, {
    description:
      'testNotification, answered as iOS 1.0 reads it: true once APNs took it, else false, with an error beside it saying why.',
    deprecationReason: 'Use testNotification. Kept for iOS 1.0.',
  })
  async sendTestNotification(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Context() context: GraphqlContext,
    @Info() info: GraphQLResolveInfo,
  ): Promise<boolean> {
    const failed = (message: string, code: string) => {
      context.softErrors.push({
        message,
        path: responsePathAsArray(info.path),
        extensions: { code },
      });
      return false;
    };
    try {
      const { sent, reason } = await this.testNotification(deviceId, context);
      return sent || failed(reason ?? 'The push wasn’t sent.', 'PROVIDER_UNAVAILABLE');
    } catch (error) {
      if (error instanceof FlightsError) {
        return failed(error.message, error.code);
      }
      throw error;
    }
  }

  // The server's own settings at work, and the phones' names: a Preview
  // Server refuses it (preview/preview.ts), as pairedDevices.
  @Mutation(() => [TestNotificationResult], {
    description:
      'Added: sends the test alert (testNotification’s) to every phone pushSettings.notifiableDevices counts, the way every push goes (PUSH), and says how each went. PROVIDER_UNAVAILABLE when pushes are off; an empty list when there are no phones.',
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
