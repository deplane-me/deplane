import { isHandle } from '@deplane/apns';
import { Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import type { Phase } from '../flights/phase.js';
import { ApnsService } from './apns.service.js';
import { leaveStatus, ownDevice } from './leave-outbox.js';
import { type LeaveWindow, stillToLeave } from './leave.js';
import { type DeviceRow, SILENCED, type Tx } from './outbox.js';

/**
 * Which devices this server can send a leave alert to. The phone sets an
 * alert of its own unless `alertsDevice` says the server will, so the answer
 * and the job that sends (leave.service.ts) go by the same rule, `notFor`: a
 * device this can't send to is never told it will be.
 */
@Injectable()
export class LeaveReach {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly apns: ApnsService,
  ) {}

  /** Whether this server sends pushes at all. */
  get configured(): boolean {
    return this.apns.configured;
  }

  topicFor(device: DeviceRow): string {
    return this.apns.topicFor(device);
  }

  /** Why a device gets no leave alert, or undefined when it does. */
  notFor(device: DeviceRow): string | undefined {
    if (!device.notify) {
      return SILENCED;
    }
    if (!device.notifications) {
      return 'notifications are off on this device';
    }
    if (device.apnsToken === null) {
      return 'this device has no notification token';
    }
    if (!this.apns.topics.includes(this.apns.topicFor(device))) {
      return 'this server doesn’t push to the app it registered for';
    }
    // Only a relay opens a handle, and it takes nothing else; Apple takes only a raw token.
    return isHandle(device.apnsToken) === (this.apns.tokenFormat === 'handle')
      ? undefined
      : 'its notification token isn’t one this server can send to';
  }

  /** Whether the device's alert for the leg was ever written, whatever became of it. */
  async had(tx: Tx, dataSource: DataSource, deviceId: string, legId: string): Promise<boolean> {
    return (await leaveStatus(tx, dataSource, deviceId, legId)) !== undefined;
  }

  /**
   * Whether this server will send, or has sent, the flight's leave alert to
   * the user's device. False whenever it's in doubt (a device it doesn't
   * know, one that takes no alerts, an alert APNs refused, one it's now
   * too late for): the phone then alerts by itself.
   */
  async alertsDevice(
    flight: { dataSource: DataSource; legId: string; phase: Phase; window: LeaveWindow | null },
    userId: string,
    deviceId: string,
  ): Promise<boolean> {
    const { dataSource, legId, phase, window } = flight;
    const device = await ownDevice(this.database.db, dataSource, userId, deviceId);
    if (device === undefined) {
      return false;
    }
    const status = await leaveStatus(this.database.db, dataSource, device.id, legId);
    if (status !== undefined) {
      return status === 'sent' || status === 'pending';
    }
    return (
      this.configured &&
      this.notFor(device) === undefined &&
      stillToLeave(phase, window, this.clock.at(dataSource))
    );
  }
}
