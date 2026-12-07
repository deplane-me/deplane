// The flight data provider as the server names it (GraphQL's
// FlightDataProvider: usage { flightData }, serverInfo { realFlightData }),
// so the web never writes a provider's name in where the role is generic.

/** A provider as the pages read it. */
export interface FlightDataLike {
  name: string;
  madeUp: boolean;
}

/** "a FlightAware key": the real provider a key turns on, as the server names it; "a key in Settings" when it hasn't said. */
export const keyName = (keyProvider: string | undefined): string =>
  keyProvider === undefined ? 'a key in Settings' : `a ${keyProvider} key`;
