import { parseArgs } from 'node:util';

import { Clock } from '../clock.js';
import { badInput, notFound } from '../errors.js';
import { withApp } from './cli-app.js';
import { PairedDevices } from './devices.service.js';
import { CONSOLE, deviceJson, statusJson } from './output.js';
import { PairingService } from './pairing.service.js';
import { untilText } from './text.js';

/**
 * `cli pairing status <id> [--json]`: whether a code has been redeemed, and
 * by what device, as GraphQL's `pairing(id)` says; a program polls it to
 * show "Paired with …". NOT_FOUND for an id that isn't a code's.
 */
export async function runPairingStatus(args: string[], output = CONSOLE): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { json: { type: 'boolean', default: false } },
  });
  const [verb, id, ...extra] = positionals;
  if (verb !== 'status' || id === undefined || extra.length > 0) {
    throw badInput('Usage: cli pairing status <id> [--json]');
  }
  await withApp(values.json, async (app) => {
    const status = await app.get(PairingService).status(id);
    if (status === null) {
      throw notFound(`There's no pairing code with the id ${id}.`);
    }
    if (values.json) {
      output.out(JSON.stringify(statusJson(status)));
      return;
    }
    const now = app.get(Clock).now();
    output.out(
      status.redeemedAt === null
        ? status.expiresAt > now
          ? `Waiting: not used yet. It expires ${untilText(status.expiresAt, now)} (${status.expiresAt.toISOString()}).`
          : `Expired at ${status.expiresAt.toISOString()}, unused.`
        : `Paired with ${status.deviceName ?? 'a phone'} at ${status.redeemedAt.toISOString()}.`,
    );
  });
}

/**
 * `cli devices [--json]`: the paired devices, every working `flights` key,
 * newest first, as GraphQL's `pairedDevices` (without `current`: the CLI
 * uses no key). --json prints them as one JSON array.
 */
export async function runDevices(args: string[], output = CONSOLE): Promise<void> {
  const { values } = parseArgs({
    args,
    options: { json: { type: 'boolean', default: false } },
  });
  await withApp(values.json, async (app) => {
    const devices = await app.get(PairedDevices).list(null);
    if (values.json) {
      output.out(JSON.stringify(devices.map((device) => deviceJson(device))));
      return;
    }
    if (devices.length === 0) {
      output.out('No paired devices.');
    }
    devices.forEach((device) => {
      const used =
        device.lastUsedAt === null ? 'never used' : `last used ${device.lastUsedAt.toISOString()}`;
      output.out(
        `${device.keyId}  ${device.name}  (paired ${device.createdAt.toISOString()}, ${used})`,
      );
    });
  });
}
