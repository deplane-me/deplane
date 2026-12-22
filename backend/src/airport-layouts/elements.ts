import type { LonLat } from './layout.js';
import type { OverpassElement } from './overpass.js';

// Reading one of Overpass's elements: its id, tags and points, for
// normalize.ts and street.ts.

const round = (value: number): number => Math.round(value * 1e6) / 1e6;
const lonLat = (point: { lat: number; lon: number }): LonLat => [
  round(point.lon),
  round(point.lat),
];

export const idOf = (element: OverpassElement): string => `${element.type}/${String(element.id)}`;

export const tagOf = (element: OverpassElement, tag: string): string | undefined =>
  element.tags?.[tag];

export const pointsOf = (geometry: ({ lat: number; lon: number } | null)[] | undefined): LonLat[] =>
  (geometry ?? []).flatMap((point) => (point === null ? [] : [lonLat(point)]));

/** Where a gate or stand is: a node's point, or a way's first. */
export function pointOf(element: OverpassElement): LonLat | undefined {
  if (element.type === 'node') {
    return lonLat(element);
  }
  return element.type === 'way' ? pointsOf(element.geometry)[0] : undefined;
}

/** An element at one point: a node's, or the middle of the box round its outline. */
export interface Spot {
  id: string;
  element: OverpassElement;
  coordinates: LonLat;
}

const middle = (values: number[]): number => round((Math.min(...values) + Math.max(...values)) / 2);

/** The element at one point; none for one with no geometry. */
export function spotOf(element: OverpassElement): Spot[] {
  const points =
    element.type === 'node'
      ? [lonLat(element)]
      : element.type === 'way'
        ? pointsOf(element.geometry)
        : element.members.flatMap((member) => pointsOf(member.geometry));
  if (points.length === 0) {
    return [];
  }
  const coordinates: LonLat = [middle(points.map(([x]) => x)), middle(points.map(([, y]) => y))];
  return [{ id: idOf(element), element, coordinates }];
}
