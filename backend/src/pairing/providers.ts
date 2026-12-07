import { Clock } from '../clock.js';
import { PairingAddress } from './address.service.js';
import { PairingAudit } from './pairing-audit.service.js';
import { PairingService } from './pairing.service.js';
import { PairingStore } from './pairing.store.js';

/** What makes and redeems codes, in the app (pairing.module.ts) and in `cli pair` (cli.module.ts). */
export const PAIRING_PROVIDERS = [
  Clock,
  PairingStore,
  PairingAddress,
  PairingAudit,
  PairingService,
];
