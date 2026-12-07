// Distances on the globe, near enough for flights.

export interface Point {
  latitude: number;
  longitude: number;
}

/** A place, if it has one: an airport reduced to its codes (retention/) has no coordinates. */
export function placeOf(
  row: { latitude: number | null; longitude: number | null } | null,
): Point | null {
  return row === null || row.latitude === null || row.longitude === null
    ? null
    : { latitude: row.latitude, longitude: row.longitude };
}

const RADIUS_MILES = 3958.8;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle statute miles between two points. */
export function milesBetween(a: Point, b: Point): number {
  const h =
    Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(radians(a.latitude)) *
      Math.cos(radians(b.latitude)) *
      Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return Math.round(2 * RADIUS_MILES * Math.asin(Math.sqrt(h)));
}
