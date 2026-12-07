import { lazy, Suspense, useState } from 'react';

import { cn } from '@/lib/utils.ts';
import { drawRoute, type LngLat, type MapPlace } from '@/model/route-geo.ts';

import { RouteMapFlat } from './route-map-flat.tsx';

// MapLibre (WebGL, a worker, ~1 MB) only when a map is on screen and the
// browser can draw one: its own chunk, loaded on first use.
const RouteMapGl = lazy(() => import('./route-map-gl.tsx'));

/** Whether this browser can draw WebGL (no: jsdom, a locked-down or very old browser). */
function canDrawGl(): boolean {
  if (!('WebGLRenderingContext' in globalThis)) {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) !== null;
  } catch {
    return false;
  }
}

/**
 * A flight's route on a map: the great circle between its airports, the part
 * flown in sky, the plane where it last was (or `share` of the way along).
 * MapLibre, loaded on first use, draws it over the world's coastlines (no
 * tiles: it fetches nothing from anywhere); without WebGL, and while it
 * loads, a flat drawing does. Heard as one picture, `label`. `gl={false}`
 * for the flat drawing only.
 */
export function RouteMap({
  from,
  to,
  plane = null,
  share = 0,
  label,
  gl = true,
  className,
}: {
  from: MapPlace;
  to: MapPlace;
  /** Where the plane is; 'along' puts it `share` of the way; null hides it. */
  plane?: LngLat | 'along' | null;
  share?: number;
  label: string;
  gl?: boolean;
  className?: string;
}) {
  const [drawsGl] = useState(canDrawGl);
  const drawn = drawRoute(from, to, plane, share);
  return (
    <div
      // One picture, heard as "Map: EWR to SFO, 64% flown".
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="img"
      aria-label={label}
      className={cn('relative h-[280px] overflow-hidden rounded-row bg-well', className)}
    >
      <RouteMapFlat {...drawn} />
      {gl && drawsGl ? (
        <Suspense fallback={null}>
          <RouteMapGl {...drawn} />
        </Suspense>
      ) : null}
    </div>
  );
}
