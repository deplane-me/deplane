import { Query, Resolver } from '@nestjs/graphql';

import { LIVE } from '../data-source.js';
import { FlightStore } from '../flights/store.js';
import { PairedDevices } from '../pairing/devices.service.js';
import { isPhone } from '../pairing/phones.js';
import { SetupStatus } from './models/server.js';

/**
 * setupStatus (added): the counts the web UI's setup panel goes by, beside
 * serverInfo.previewOnly and flightAwareSettings.keySet. Counts only, in both
 * modes, so a Preview Server answers it too. It changes with the phones
 * (GET /api/events' `phones`) and the live flights (`flights`, in live's
 * stream).
 */
@Resolver()
export class SetupResolver {
  constructor(
    private readonly devices: PairedDevices,
    private readonly store: FlightStore,
  ) {}

  @Query(() => SetupStatus, {
    description:
      'Added: how many phones are paired and how many real flights are saved. Whether it’s a Preview Server is serverInfo.previewOnly; whether a FlightAware key is set, flightAwareSettings.keySet.',
  })
  async setupStatus(): Promise<SetupStatus> {
    const [devices, live] = await Promise.all([
      this.devices.list(null),
      this.store.savedByAnyone(LIVE),
    ]);
    return {
      phonesPaired: devices.filter((device) => isPhone(device)).length,
      liveFlights: live.length,
    };
  }
}
