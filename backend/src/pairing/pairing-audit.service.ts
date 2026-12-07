import { Injectable } from '@nestjs/common';

import { AuditTrail } from '../audit/trail.service.js';

/** Why a redeem was refused, kept in the trail; the phone hears only INVALID_CODE (or RATE_LIMITED). */
export type RefusalReason = 'malformed' | 'unknown' | 'expired' | 'used' | 'rate_limited';

/**
 * Pairing in the audit trail: codes made, redeemed and refused, and paired
 * phones' keys revoked. Never the code or a key: a code's row id, a key's id.
 */
@Injectable()
export class PairingAudit {
  constructor(private readonly trail: AuditTrail) {}

  async created(row: {
    id: string;
    kind: string;
    name: string | null;
    createdByKeyId: string | null;
    expiresAt: Date;
  }): Promise<void> {
    const forName = row.name === null ? '' : ` for “${row.name}”`;
    await this.trail.record({
      kind: 'pairing.created',
      summary: `Pairing code made (${row.kind})${forName}, expires ${row.expiresAt.toISOString()}`,
      detail: {
        pairingId: row.id,
        kind: row.kind,
        name: row.name,
        createdByKeyId: row.createdByKeyId,
        expiresAt: row.expiresAt,
      },
    });
  }

  async redeemed(pairingId: string, keyId: string, deviceName: string | null): Promise<void> {
    await this.trail.record({
      kind: 'pairing.redeemed',
      summary: `Pairing code redeemed by ${deviceName ?? 'a phone'}: key ${keyId}`,
      detail: { pairingId, keyId, deviceName },
    });
  }

  /** A refusal; past the rate limit, one event a minute, not one per request. */
  async refused(reason: RefusalReason, now: Date): Promise<void> {
    const minute = now.toISOString().slice(0, 16);
    await this.trail.record({
      kind: 'pairing.refused',
      summary: `Pairing refused: ${reason.replace('_', ' ')}`,
      detail: { reason },
      ...(reason === 'rate_limited' ? { onceKey: `pairing.refused:rate_limited:${minute}` } : {}),
    });
  }

  async revoked(keyId: string, name: string, byKeyId: string | null): Promise<void> {
    await this.trail.record({
      kind: 'pairing.revoked',
      summary: `Paired device “${name}” revoked: key ${keyId}`,
      detail: { keyId, name, byKeyId },
    });
  }
}
