// The airports whose layouts the server fetches from OpenStreetMap. Adding
// one is adding its ICAO code here (docs/airport-layouts.md, "Adding an
// airport"): its layout is fetched at the next start or the day's check.
export const LAYOUT_AIRPORTS: readonly string[] = ['KJFK'];

/** A layout this old is fetched again (the day's check, and at start). */
export const REFRESH_AFTER_DAYS = 30;
