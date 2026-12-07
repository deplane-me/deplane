import { emptyTimes, type Times } from '../../src/providers/observation.js';
import type { PushView } from '../../src/push/view.js';

// A made-up flight as the pushes see it, for the push rules' unit tests: a
// regional from Washington to New York, its times all on Sat 28 Nov 2026.

export const at = (clock: string): Date => new Date(`2026-11-28T${clock}:00Z`);
/** The same, in whole seconds, as the pushes write times. */
export const s = (clock: string): number => at(clock).getTime() / 1000;

export const DCA = { icao: 'KDCA', iata: 'DCA', city: 'Washington', timeZone: 'America/New_York' };
const LGA = { icao: 'KLGA', iata: 'LGA', city: 'New York', timeZone: 'America/New_York' };
export const PHL = {
  icao: 'KPHL',
  iata: 'PHL',
  city: 'Philadelphia',
  timeZone: 'America/New_York',
};

export function view(times: Partial<Times> = {}, more: Partial<PushView> = {}): PushView {
  return {
    flightId: 'RPA5772-KDCA-2026-11-28',
    airlineIcao: 'RPA',
    airlineIata: 'YX',
    number: '5772',
    origin: DCA,
    destination: LGA,
    divertedTo: null,
    phase: 'scheduled',
    times: {
      ...emptyTimes(),
      scheduledOut: at('14:35'),
      scheduledOff: at('14:50'),
      scheduledOn: at('15:40'),
      scheduledIn: at('15:50'),
      ...times,
    },
    depGate: 'B15',
    depTerminal: '2',
    arrGate: '92',
    arrTerminal: 'C',
    baggage: null,
    observedAt: at('13:00'),
    nextPollAt: at('13:30'),
    onward: [],
    ...more,
  };
}
