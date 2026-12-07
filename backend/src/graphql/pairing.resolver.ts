import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';

import { Invites } from '../invites/invites.service.js';
import { PairedDevices } from '../pairing/devices.service.js';
import { PairingService } from '../pairing/pairing.service.js';
import type { GraphqlContext } from './loaders.js';
import { PairedDevice, Pairing, PairingStatus } from './models/pairing.js';

/**
 * Pairing (PAIRING-CONTRACT.md): a code for another phone, whether it's
 * been used, and the keys that work, behind the same API key as the rest.
 * The redeem itself is REST, with no key (POST /api/pair). A member's code
 * is for another device of their own (invites/): its key is theirs.
 */
@Resolver()
export class PairingResolver {
  constructor(
    private readonly pairings: PairingService,
    private readonly devices: PairedDevices,
    private readonly invites: Invites,
  ) {}

  @Mutation(() => Pairing, {
    description:
      'A one-time pairing code for another phone, good for 10 minutes; a key may have 5 waiting (RATE_LIMITED past that). A member’s is for another device of their own: its key is theirs.',
  })
  createPairing(
    @Args('name', { type: () => String, nullable: true }) name: string | null | undefined,
    @Context() context: GraphqlContext,
  ): Promise<Pairing> {
    const trimmed = name?.trim().slice(0, 60) ?? '';
    if (context.role === 'member') {
      return this.invites.device(context.userId, trimmed === '' ? null : trimmed);
    }
    return this.pairings.create({
      kind: 'graphql',
      name: trimmed === '' ? null : trimmed,
      createdByKeyId: context.apiKeyId,
    });
  }

  @Query(() => PairingStatus, {
    nullable: true,
    description:
      'Whether a pairing code has been redeemed; null for no such code (for a member, no such code of theirs).',
  })
  pairing(
    @Args('id', { type: () => ID }) id: string,
    @Context() context: GraphqlContext,
  ): Promise<PairingStatus | null> {
    return context.role === 'member'
      ? this.invites.deviceStatus(id, context.userId)
      : this.pairings.status(id);
  }

  // A Preview Server keeps its phones' names to itself (preview/preview.ts): setupStatus counts them.
  @Query(() => [PairedDevice], {
    description: 'Every key that works for the API (scope flights, unrevoked), newest first.',
  })
  pairedDevices(@Context() context: GraphqlContext): Promise<PairedDevice[]> {
    return this.devices.list(context.apiKeyId);
  }

  @Mutation(() => Boolean, {
    description:
      'Revokes a paired device’s key; false for no such key. The key making the request can’t be revoked (BAD_INPUT).',
  })
  revokePairedDevice(
    @Args('keyId', { type: () => ID }) keyId: string,
    @Context() context: GraphqlContext,
  ): Promise<boolean> {
    return this.devices.revoke(keyId, context.apiKeyId);
  }
}
