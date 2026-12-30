import { InvitesModule } from '../invites/invites.module.js';
import { PairingModule } from '../pairing/pairing.module.js';
import { TrialModule } from '../trial/trial.module.js';

/** The ways a phone gets its key: the owner's pairing code, an invite, and starting a trial (GET and POST /api/trial). */
export const JOINING = [PairingModule, InvitesModule, TrialModule];
