import { Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import { ApiKeysService } from '../core/api-keys/index.js';
import { FlightsError } from '../errors.js';
import { PairingAddress } from './address.service.js';
import * as codes from './code.js';
import { FailureWindow } from './failures.js';
import { PairingAudit } from './pairing-audit.service.js';
import { type PairingStatus, PairingStore } from './pairing.store.js';

const MINUTE = 60_000;
/** How long a code lasts: 10 minutes (the first start's, an hour). */
const CODE_TTL_MS = 10 * MINUTE;
/** Unredeemed, unexpired codes a key may have at once. */
const OPEN_PER_KEY = 5;
/** Failed redeems a minute, across the backend, before every redeem is refused for a while. */
const FAILURES_PER_MINUTE = 10;

export type PairingKind = 'bootstrap' | 'cli' | 'graphql';

/** A code just made: the code itself, shown only now. */
export interface CreatedPairing {
  id: string;
  /** Grouped: K7QM-3XPD-9T4B. */
  code: string;
  link: string;
  ticket: string | null;
  url: string | null;
  expiresAt: Date;
}

export type RedeemResult =
  | { ok: true; apiKey: string; keyId: string; ticket: string | null; url: string | null }
  | { ok: false; error: 'INVALID_CODE' | 'RATE_LIMITED' };

/**
 * Pairing codes (PAIRING-CONTRACT.md): made for a phone, then traded once by
 * that phone, with no key, for an API key of its own (scope flights, named
 * after it). A code that's wrong, expired or used gets the same answer.
 */
@Injectable()
export class PairingService {
  private readonly failures = new FailureWindow(FAILURES_PER_MINUTE, MINUTE);

  constructor(
    private readonly store: PairingStore,
    private readonly clock: Clock,
    private readonly apiKeys: ApiKeysService,
    private readonly address: PairingAddress,
    private readonly audit: PairingAudit,
  ) {}

  /** A new code. A key with 5 waiting already is refused (RATE_LIMITED). */
  async create(input: {
    kind: PairingKind;
    name: string | null;
    createdByKeyId: string | null;
    ttlMs?: number;
  }): Promise<CreatedPairing> {
    const now = this.clock.now();
    const by = input.createdByKeyId;
    if (by !== null && (await this.store.open(by, now)) >= OPEN_PER_KEY) {
      throw new FlightsError(
        'RATE_LIMITED',
        `This key already has ${OPEN_PER_KEY} pairing codes waiting. Use one, or wait for them to expire.`,
      );
    }
    await this.store.prune(now);
    const code = codes.newCode();
    const row = await this.store.insert({
      codeHash: codes.hashCode(code),
      kind: input.kind,
      name: input.name,
      createdByKeyId: by,
      createdAt: now,
      expiresAt: new Date(now.getTime() + (input.ttlMs ?? CODE_TTL_MS)),
    });
    await this.audit.created(row);
    const ticket = await this.address.ticket();
    const url = this.address.url();
    const grouped = codes.groupCode(code);
    return {
      id: row.id,
      code: grouped,
      link: codes.pairingLink({ code: grouped, ticket, url }),
      ticket,
      url,
      expiresAt: row.expiresAt,
    };
  }

  /** Whether a code has been redeemed (the page and app poll it); null for no such code. */
  status(id: string): Promise<PairingStatus | null> {
    return this.store.status(id);
  }

  /**
   * Trades a code for a new key: the code claimed first (store.claim: of two
   * redeems exactly one wins), then the key made, through core/api-keys'
   * service. If making the key fails, the code is spent and the phone asks
   * for another.
   */
  async redeem(input: {
    code: unknown;
    deviceName?: unknown;
    /** A browser signing in to the web UI: its key is named `browser: …`, so it isn't counted as a phone (phones.ts). */
    client?: codes.PairClient;
  }): Promise<RedeemResult> {
    const now = this.clock.now();
    if (this.failures.limited(now.getTime())) {
      await this.audit.refused('rate_limited', now);
      return { ok: false, error: 'RATE_LIMITED' };
    }
    const code = codes.normaliseCode(input.code);
    const deviceName = codes.deviceNameOf(input.deviceName);
    const claimed = code === null ? undefined : await this.store.claim(code, now, deviceName);
    if (claimed === undefined) {
      this.failures.record(now.getTime());
      await this.audit.refused(await this.store.whyRefused(code, now), now);
      return { ok: false, error: 'INVALID_CODE' };
    }
    const { key, apiKey } = await this.apiKeys.create({
      name: codes.pairedKeyName(deviceName, input.client),
      scopes: ['flights'],
    });
    await this.store.setRedeemedKey(claimed, apiKey.id);
    await this.audit.redeemed(claimed, apiKey.id, deviceName);
    return {
      ok: true,
      apiKey: key,
      keyId: apiKey.id,
      ticket: await this.address.ticket(),
      url: this.address.url(),
    };
  }
}
