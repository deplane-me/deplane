import 'maplibre-gl/dist/maplibre-gl.css';
import {
  type ExpressionSpecification,
  type LayerSpecification,
  MapLibreMap,
  Marker,
  setWorkerUrl,
  type SourceSpecification,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import land110m from 'world-atlas/land-110m.json';

import { cn } from '@/lib/utils.ts';
import { boundsOf, type Drawn, type LngLat } from '@/model/route-geo.ts';

// MapLibre, for RouteMap (route-map.tsx), in a chunk of its own. No tiles and
// no glyphs: the style is the board's ground, the coastlines (Natural Earth's
// 1:110m land, public domain, bundled from world-atlas) and the route as
// GeoJSON, so the map fetches nothing from anywhere and works on a LAN with
// no internet. Its worker is served from this origin (the page's CSP allows
// no blob: workers).
setWorkerUrl(workerUrl);

type Topology = Parameters<typeof feature>[0];

// The bundled JSON is a TopoJSON topology with one `land` object.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const LAND = feature(land110m as unknown as Topology, 'land');

const PADDING = 48;

/** A token's colour as the page has it now (it follows the theme). */
const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();

const lineOf = (coordinates: LngLat[]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates },
});

function sourcesOf({ line, flownTo, from, to, plane }: Drawn): Record<string, SourceSpecification> {
  const points = [
    { at: from.at, kind: 'from' },
    { at: to.at, kind: 'to' },
    ...(plane === null ? [] : [{ at: plane, kind: 'plane' }]),
  ];
  return {
    land: { type: 'geojson', data: LAND },
    route: { type: 'geojson', data: lineOf(line) },
    flown: { type: 'geojson', data: lineOf(line.slice(0, flownTo + 1)) },
    points: {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: points.map(({ at, kind }) => ({
          type: 'Feature',
          properties: { kind },
          geometry: { type: 'Point', coordinates: at },
        })),
      },
    },
  };
}

function layersOf(flownTo: number): LayerSpecification[] {
  const [ground, sky, text] = [token('well'), token('sky'), token('text')];
  const kind: ExpressionSpecification = ['get', 'kind'];
  return [
    { id: 'ground', type: 'background', paint: { 'background-color': ground } },
    { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': token('raised') } },
    { id: 'coast', type: 'line', source: 'land', paint: { 'line-color': token('line') } },
    {
      id: 'route',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': token('dim'), 'line-width': 2, 'line-dasharray': [1, 3] },
    },
    {
      id: 'flown',
      type: 'line',
      source: 'flown',
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': sky, 'line-width': flownTo > 0 ? 3 : 0 },
    },
    {
      id: 'halo',
      type: 'circle',
      source: 'points',
      filter: ['==', kind, 'plane'],
      paint: { 'circle-radius': 16, 'circle-color': sky, 'circle-opacity': 0.18 },
    },
    {
      id: 'points',
      type: 'circle',
      source: 'points',
      paint: {
        'circle-radius': ['match', kind, 'plane', 7, 5],
        'circle-color': ['match', kind, 'plane', sky, 'to', ground, text],
        'circle-stroke-color': text,
        'circle-stroke-width': ['match', kind, 'to', 2, 0],
      },
    },
  ];
}

const styleOf = (drawn: Drawn): StyleSpecification => ({
  version: 8,
  sources: sourcesOf(drawn),
  layers: layersOf(drawn.flownTo),
});

/** An airport's code, as a DOM marker (no glyphs to draw text with). */
function codeMarker(code: string): HTMLElement {
  const element = document.createElement('span');
  element.textContent = code;
  element.className = 'font-mono text-code text-text [text-shadow:0_0_6px_var(--color-well)]';
  return element;
}

/** Draws the route into `element`, again in the theme's colours when it changes; the undo. */
function mount(element: HTMLElement, drawn: Drawn, onReady: () => void): () => void {
  const bounds = boundsOf(drawn.line);
  const map = new MapLibreMap({
    container: element,
    style: styleOf(drawn),
    bounds,
    fitBoundsOptions: { padding: PADDING },
    interactive: false,
    attributionControl: false,
  });
  for (const place of [drawn.from, drawn.to]) {
    new Marker({ element: codeMarker(place.code), offset: [0, -18] })
      .setLngLat(place.at)
      .addTo(map);
  }
  map.once('load', onReady);
  const theme = new MutationObserver(() => {
    map.setStyle(styleOf(drawn));
  });
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  const size = new ResizeObserver(() => {
    map.resize();
    map.fitBounds(bounds, { padding: PADDING, animate: false });
  });
  size.observe(element);
  return () => {
    theme.disconnect();
    size.disconnect();
    map.remove();
  };
}

/** MapLibre's map of a route, over RouteMap's flat drawing once it has drawn. */
export default function RouteMapGl(drawn: Drawn) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  // The route as text: a new route (or plane) draws a new map, the same one doesn't.
  const route = JSON.stringify(drawn);

  useEffect(() => {
    const element = container.current;
    if (element === null) {
      return () => {};
    }
    // What `route` was made from, just above.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return mount(element, JSON.parse(route) as Drawn, () => {
      setReady(true);
    });
  }, [route]);

  return (
    <div
      ref={container}
      aria-hidden="true"
      className={cn('absolute inset-0 transition-opacity', ready ? 'opacity-100' : 'opacity-0')}
    />
  );
}
