import { emptyTimes, type Times } from '../../src/providers/observation.js';
import type { PushView } from '../../src/push/view.js';

// A made-up flight as the pushes see it, for the push rules' unit tests: a
// regional from Washington to New York, its times all on Sat 28 Nov 2026.

export const at = (clock: string): Date => new Date(`2026-11-28T${clock}:00Z`);
/** The same, in whole seconds, as the pushes write times. */
export const s = (clock: string): number => at(clock).getTime() / 1000;

const inUs = (iata: string, city: string, timeZone = 'America/New_York') => ({
  icao: `K${iata}`,
  iata,
  city,
  countryCode: 'US',
  timeZone,
});
export const DCA = inUs('DCA', 'Washington');
export const LGA = inUs('LGA', 'New York');
export const PHL = inUs('PHL', 'Philadelphia');
export const ORD = inUs('ORD', 'Chicago', 'America/Chicago');

export function view(times: Partial<Times> = {}, more: Partial<PushView> = {}): PushView {
  return {
    flightId: 'RPA5772-KDCA-2026-11-28',
    airlineIcao: 'RPA',
    airlineIata: 'YX',
    airlineName: 'Republic Airways',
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
    gateMoved: null,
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
