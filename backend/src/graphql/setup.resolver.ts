import { ConfigService } from '@nestjs/config';
import { Query, Resolver } from '@nestjs/graphql';

import { LIVE } from '../data-source.js';
import type { Env } from '../env.js';
import { FlightStore } from '../flights/store.js';
import { PairedDevices } from '../pairing/devices.service.js';
import { isPhone } from '../pairing/phones.js';
import { isPreviewOnly } from '../preview/preview.js';
import { ServerSettings } from '../providers/settings/settings.service.js';
import { SetupStatus } from './models/server.js';

/**
 * setupStatus (added): what the web UI's setup panel and preview strip go by.
 * Counts only, in both modes, so a Preview Server answers it too. It changes
 * with the key (GET /api/events' `usage`), the phones (`phones`) and the live
 * flights (`flights`, in live's stream).
 */
@Resolver()
export class SetupResolver {
  private readonly previewOnly: boolean;

  constructor(
    config: ConfigService<Env, true>,
    private readonly settings: ServerSettings,
    private readonly devices: PairedDevices,
    private readonly store: FlightStore,
  ) {
    this.previewOnly = isPreviewOnly(config);
  }

  @Query(() => SetupStatus, {
    description:
      'Added: whether this is a Preview Server, a FlightAware key is set, how many phones are paired and how many real flights are saved.',
  })
  async setupStatus(): Promise<SetupStatus> {
    const [devices, live] = await Promise.all([
      this.devices.list(null),
      this.store.savedByAnyone(LIVE),
    ]);
    return {
      previewOnly: this.previewOnly,
      keySet: this.settings.aeroApiKey() !== undefined,
      phonesPaired: devices.filter((device) => isPhone(device)).length,
      liveFlights: live.length,
    };
  }
}
