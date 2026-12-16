import { Injectable } from '@nestjs/common';

import { DeliveryAudit } from '../audit/delivery-audit.service.js';
import type { DataSource } from '../data-source.js';
import { badInput, FlightsError, notFound } from '../errors.js';
import { testAlert } from './alerts.js';
import { ApnsService } from './apns.service.js';
import { type DeviceRow, DevicesService } from './devices.service.js';
import { othersDevice } from './input.js';

/** One phone's test: sent, or APNs' (or the relay's) reason. */
export interface TestOutcome {
  device: DeviceRow;
  sent: boolean;
  /** BadDeviceToken, Unregistered, …: null when it was sent. */
  reason: string | null;
}

const notConfigured = (): FlightsError =>
  new FlightsError(
    'PROVIDER_UNAVAILABLE',
    'Push notifications aren’t set up on the server (it has no APNs key or push relay).',
  );

/**
 * sendTestNotification: one alert to a device now, past the outbox, or why
 * not; sendTestNotifications: the same alert to every phone this server
 * notifies, each with how it went. Both go the way every push does (PUSH:
 * straight to Apple, or through the relay).
 */
@Injectable()
export class TestNotificationService {
  constructor(
    private readonly apns: ApnsService,
    private readonly devices: DevicesService,
    private readonly audit: DeliveryAudit,
  ) {}

  /**
   * The test alert to one device, and how it went: sent, or APNs' (or the
   * relay's) reason. Throws when it can't be tried: pushes off
   * (PROVIDER_UNAVAILABLE), no such device (NOT_FOUND), another key's
   * (FORBIDDEN), or no notification token yet (BAD_INPUT).
   */
  async send(
    dataSource: DataSource,
    deviceId: string,
    caller: string | null,
  ): Promise<TestOutcome> {
    if (!this.apns.configured) {
      throw notConfigured();
    }
    const device = await this.devices.device(dataSource, deviceId);
    if (device === null) {
      throw notFound('This device isn’t registered here: register it first.');
    }
    if (!(await this.devices.visibleTo(device, caller))) {
      throw othersDevice();
    }
    const token = device.apnsToken;
    if (token === null) {
      throw badInput('This device has no notification token yet: allow notifications first.');
    }
    const reason = await this.deliver(device, token);
    return { device, sent: reason === null, reason };
  }

  /**
   * The test alert to every phone this server would notify now
   * (DevicesService.notifiable), one after another; an empty list when there
   * are none. Throws PROVIDER_UNAVAILABLE when pushes are off.
   */
  async sendAll(): Promise<TestOutcome[]> {
    if (!this.apns.configured) {
      throw notConfigured();
    }
    const outcomes: TestOutcome[] = [];
    for (const device of await this.devices.notifiable()) {
      if (device.apnsToken === null) {
        continue;
      }
      const reason = await this.deliver(device, device.apnsToken);
      outcomes.push({ device, sent: reason === null, reason });
    }
    return outcomes;
  }

  /** Sends the test alert, audits it and drops a token Apple says is gone: null when sent, else why not. */
  private async deliver(device: DeviceRow, token: string): Promise<string | null> {
    const outcome = await this.apns.send({
      token,
      environment: device.environment === 'production' ? 'production' : 'development',
      pushType: 'alert',
      topic: this.apns.topicFor(device),
      priority: 10,
      payload: testAlert(),
    });
    await this.audit.test(device.dataSource, device.id, token, outcome, outcome.apnsId);
    if (outcome.ok) {
      return null;
    }
    if (outcome.gone) {
      await this.devices.dropAlertToken(device, token);
    }
    return outcome.reason;
  }
}
