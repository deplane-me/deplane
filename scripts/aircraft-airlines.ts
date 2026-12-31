// The US airline a plane in the FAA's registry flies for (build-aircraft.ts).

/** The airlines whose planes are told apart, by how the registry writes them. */
const REGISTERED_AS: [string, string][] = [
  ['UNITED AIRLINES', 'UAL'],
  ['DELTA AIR LINES', 'DAL'],
  ['DELTA AIRLINES', 'DAL'],
  ['AMERICAN AIRLINES', 'AAL'],
  ['SOUTHWEST AIRLINES', 'SWA'],
  ['JETBLUE AIRWAYS', 'JBU'],
  ['JET BLUE AIRWAYS', 'JBU'],
  ['ALASKA AIRLINES', 'ASA'],
  ['HAWAIIAN AIRLINES', 'HAL'],
  ['FRONTIER AIRLINES', 'FFT'],
];

/**
 * Many planes are registered to a trustee or a lessor, not to the airline.
 * Then the airline is known by the letters it ends its tail numbers with.
 */
const TAIL_LETTERS: Record<string, string> = {
  UA: 'UAL',
  DL: 'DAL',
  DN: 'DAL',
  DU: 'DAL',
  DX: 'DAL',
  DZ: 'DAL',
  NW: 'DAL',
  AA: 'AAL',
  AN: 'AAL',
  MC: 'AAL',
  MD: 'AAL',
  NN: 'AAL',
  US: 'AAL',
  UW: 'AAL',
  XF: 'AAL',
  WN: 'SWA',
  JB: 'JBU',
  JT: 'JBU',
  AK: 'ASA',
  AS: 'ASA',
  HA: 'HAL',
  FR: 'FFT',
};
const HELD_FOR_OTHERS = /TRUST|BANK|LEAS|LESSOR/u;

/** The airline a plane flies for (ICAO), from who it's registered to; null when it can't be told. */
export function airlineOf(registrant: string, registration: string): string | null {
  const own = REGISTERED_AS.find(([name]) => registrant.startsWith(name));
  if (own !== undefined) {
    return own[1];
  }
  const letters = /[A-Z]*$/u.exec(registration.slice(1))?.[0] ?? '';
  return HELD_FOR_OTHERS.test(registrant) ? (TAIL_LETTERS[letters] ?? null) : null;
}
