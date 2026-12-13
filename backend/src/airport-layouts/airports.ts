// The airports whose layouts the server fetches from OpenStreetMap: the FAA's
// large hubs and Auckland, each surveyed first (gates mapped with refs and inside or by
// a terminal; docs/airport-layouts.md, "Adding an airport"). Honolulu isn't
// one yet: its gates aren't inside or near its terminals' outlines. Adding an
// airport is adding its ICAO code here, after `cli layouts check <ICAO>`: its
// layout is fetched at the next start or the day's check.
export const LAYOUT_AIRPORTS: readonly string[] = [
  'KATL',
  'KDFW',
  'KDEN',
  'KORD',
  'KLAX',
  'KJFK',
  'KLAS',
  'KMCO',
  'KMIA',
  'KCLT',
  'KSEA',
  'KPHX',
  'KEWR',
  'KSFO',
  'KIAH',
  'KBOS',
  'KFLL',
  'KMSP',
  'KLGA',
  'KDTW',
  'KPHL',
  'KSLC',
  'KBWI',
  'KDCA',
  'KSAN',
  'KIAD',
  'KTPA',
  'KBNA',
  'KAUS',
  'KMDW',
  // Auckland: its International and Domestic terminals, gates mapped.
  'NZAA',
];

/** A layout this old is fetched again (the day's check, and at start). */
export const REFRESH_AFTER_DAYS = 30;
