import { clashingDays, dayOf, type ListedFlightLike, rowTime } from './flight-list.ts';

function flight(changes: Partial<ListedFlightLike> = {}): ListedFlightLike {
  return {
    id: 'UAL60-KSFO-2026-11-27',
    number: '60',
    localDepartureDate: '2026-11-27',
    airline: { iata: 'UA', icao: 'UAL' },
    phase: 'SCHEDULED',
    origin: { iata: 'SFO', icao: 'KSFO' },
    destination: { iata: 'EWR', icao: 'KEWR' },
    departure: {
      scheduledOut: '2026-11-27T22:05:00Z',
      estimatedOut: null,
      timeZone: 'America/Los_Angeles',
    },
    arrival: {
      scheduledIn: '2026-11-28T06:25:00Z',
      estimatedIn: '2026-11-28T06:40:00Z',
      timeZone: 'America/New_York',
    },
    ...changes,
  };
}

describe('the Flights page’s rows', () => {
  it('says when it leaves, in the air when it lands, and once down when it landed', () => {
    expect(rowTime(flight())).toBe('dep 2:05 PM');
    expect(
      rowTime(
        flight({ departure: { ...flight().departure, estimatedOut: '2026-11-27T22:35:00Z' } }),
      ),
    ).toBe('dep 2:35 PM');
    expect(rowTime(flight({ phase: 'EN_ROUTE' }))).toBe('lands 1:40 AM');
    expect(rowTime(flight({ phase: 'DIVERTED', arrival: { timeZone: 'America/New_York' } }))).toBe(
      'dep 2:05 PM',
    );
    expect(
      rowTime(
        flight({
          phase: 'ARRIVED',
          arrival: { ...flight().arrival, actualIn: '2026-11-28T06:31:00Z' },
        }),
      ),
    ).toBe('landed 1:31 AM');
    expect(rowTime(flight({ phase: 'LANDED', arrival: null }))).toBe('landed');
    expect(
      rowTime(
        flight({
          phase: 'DEPARTED',
          departure: { ...flight().departure, actualOut: '2026-11-27T22:10:00Z' },
        }),
      ),
    ).toBe('left 2:10 PM');
    expect(rowTime(flight({ phase: 'DEPARTED' }))).toBe('dep 2:05 PM');
    // QF 3's records had runway times only.
    expect(
      rowTime(
        flight({
          departure: { scheduledOff: '2026-11-27T16:40:00Z', timeZone: 'Pacific/Auckland' },
        }),
      ),
    ).toBe('dep 5:40 AM');
    expect(rowTime(flight({ departure: undefined }))).toBe('');
  });

  it('tells apart two days of one number on one route, and only those', () => {
    const qf3 = (date: string) =>
      flight({
        id: `QFA3-NZAA-${date}`,
        number: '3',
        localDepartureDate: date,
        airline: { iata: 'QF', icao: 'QFA' },
        origin: { iata: 'AKL', icao: 'NZAA' },
        destination: { iata: 'JFK', icao: 'KJFK' },
      });
    const days = clashingDays([qf3('2026-11-28'), qf3('2026-11-29'), flight()]);
    expect(days).toEqual(
      new Map([
        ['QFA3-NZAA-2026-11-28', 'Sat 28 Nov'],
        ['QFA3-NZAA-2026-11-29', 'Sun 29 Nov'],
      ]),
    );
    expect(clashingDays([flight()]).size).toBe(0);
    expect(dayOf('2026-12-01')).toBe('Tue 1 Dec');
  });
});
