import { Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import { type ApiKey, ApiKeysService } from '../core/api-keys/index.js';
import { badInput } from '../errors.js';
import { PairingAudit } from './pairing-audit.service.js';
import { PairingStore } from './pairing.store.js';

export interface PairedDevice {
  keyId: string;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  current: boolean;
  /** Made by redeeming a pairing code: a phone's. */
  paired: boolean;
}

/** A key that works for the GraphQL API now: scope flights, unrevoked, unexpired. */
const isLiveFlightsKey = (key: ApiKey, now: Date): boolean =>
  key.scopes.includes('flights') &&
  key.revokedAt === null &&
  (key.expiresAt === null || new Date(key.expiresAt) > now);

/**
 * Paired devices: every key that works for the API, the phones' (named
 * `phone: …`) and any made by hand, newest first. A key can't revoke itself
 * here, so nobody locks themselves out from the phone they're holding.
 */
@Injectable()
export class PairedDevices {
  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly clock: Clock,
    private readonly audit: PairingAudit,
    private readonly store: PairingStore,
  ) {}

  /** `currentKeyId`: the key asking (null from the CLI, which uses none). */
  async list(currentKeyId: string | null): Promise<PairedDevice[]> {
    const paired = await this.store.redeemedKeyIds();
    return (await this.live()).map((key) => ({
      keyId: key.id,
      name: key.name,
      createdAt: new Date(key.createdAt),
      // ApiKeysService keeps it, to the minute: every request with the key moves it.
      lastUsedAt: key.lastUsedAt === null ? null : new Date(key.lastUsedAt),
      current: key.id === currentKeyId,
      paired: paired.has(key.id),
    }));
  }

  /** True if it was a working key, now revoked; false if there's no such key. `currentKeyId` null: an open request's (no key). */
  async revoke(keyId: string, currentKeyId: string | null): Promise<boolean> {
    if (keyId === currentKeyId) {
      throw badInput(
        'That’s the key this device is using: revoke it from another device, or sign in with another key first.',
      );
    }
    const key = (await this.live()).find((each) => each.id === keyId);
    if (key === undefined) {
      return false;
    }
    await this.apiKeys.revoke(key.id);
    await this.audit.revoked(key.id, key.name, currentKeyId);
    return true;
  }

  /** Whether any key works for the API (the first start's question). */
  async any(): Promise<boolean> {
    return (await this.live()).length > 0;
  }

  private async live(): Promise<ApiKey[]> {
    const now = this.clock.now();
    return (await this.apiKeys.list()).filter((key) => isLiveFlightsKey(key, now));
  }
}
