import { Clock } from '../clock.js';
import { PairingAddress } from '../pairing/address.service.js';
import { FriendFlights } from './friend-flights.js';
import { FriendSettingsService } from './friend-settings.js';
import { Friends } from './friends.service.js';
import { Invites } from './invites.service.js';
import { People } from './people.service.js';
import { RedeemLimit } from './redeem-limit.js';
import { InviteRedeemer } from './redeem.service.js';
import { Sharing } from './sharing.service.js';

/** What InvitesModule exports: the API's people and friends fields', and POST /api/pair's. */
export const INVITES_EXPORTS = [
  Invites,
  FriendSettingsService,
  Friends,
  People,
  Sharing,
  InviteRedeemer,
  RedeemLimit,
];

/** InvitesModule's providers (invites.module.ts). */
export const INVITES_PROVIDERS = [Clock, PairingAddress, FriendFlights, ...INVITES_EXPORTS];
