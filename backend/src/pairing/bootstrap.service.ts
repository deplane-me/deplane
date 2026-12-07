import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Env } from '../env.js';
import { underTest } from '../providers/aeroapi/guard.js';
import { PairedDevices } from './devices.service.js';
import { type CreatedPairing, PairingService } from './pairing.service.js';
import { PairingStore } from './pairing.store.js';
import { pairingText } from './text.js';

const HOUR = 60 * 60_000;

/** PAIRING_BOOTSTRAP: on unless set off, or unset under tests and CI. */
export const bootstrapOn = (value: 'on' | 'off' | undefined, testing = underTest()): boolean =>
  value === undefined ? !testing : value === 'on';

/** Plain stdout, not a log line: so `docker logs` shows the QR code as a picture. */
const STDOUT = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

/**
 * The first phone's way in on a fresh install (PAIRING-CONTRACT.md, "First
 * start"): at startup, while no key works for the API and no code has ever
 * been redeemed, a pairing code good for an hour, printed on stdout (never
 * in a log line: the one log line says only that it was printed). Each
 * start first ends the last start's unredeemed code. Once a phone has
 * paired, nothing is printed again: `cli pair` makes codes after that.
 */
@Injectable()
export class PairingBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger('Pairing');

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
    private readonly store: PairingStore,
    private readonly pairing: PairingService,
    private readonly devices: PairedDevices,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!bootstrapOn(this.config.get('PAIRING_BOOTSTRAP', { infer: true }))) {
      return;
    }
    try {
      await this.run();
    } catch (error) {
      // The app serves without it: `cli pair` still works.
      this.logger.warn({ err: error, msg: 'No bootstrap pairing code: it could not be made' });
    }
  }

  /** Ends the last start's code, then prints a new one if nobody is in yet. The code, or null. */
  async run(print = STDOUT): Promise<CreatedPairing | null> {
    await this.store.cancelBootstrap(this.clock.now());
    if ((await this.devices.any()) || (await this.store.everRedeemed())) {
      return null;
    }
    const created = await this.pairing.create({
      kind: 'bootstrap',
      name: null,
      createdByKeyId: null,
      ttlMs: HOUR,
    });
    const { qr, lines } = pairingText(created, this.clock.now());
    print(['', qr, ...lines, ''].join('\n'));
    this.logger.log({
      event: 'pairing.bootstrap',
      pairingId: created.id,
      expiresAt: created.expiresAt.toISOString(),
      msg: 'No phone is paired yet: a pairing link and its QR code, good for an hour, were printed above (stdout)',
    });
    return created;
  }
}
