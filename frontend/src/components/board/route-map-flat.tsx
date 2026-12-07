import { type Drawn, project } from '@/model/route-geo.ts';

const VIEW = { width: 800, height: 300, pad: 48 };

/** An SVG path through the points. */
const pathOf = (points: readonly [number, number][]) =>
  points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${String(x)} ${String(y)}`).join(' ');

/** An airport's code over its dot. */
function Code({ at, code }: { at: [number, number] | undefined; code: string }) {
  if (at === undefined) {
    return null;
  }
  return (
    <text x={at[0]} y={at[1] - 14} textAnchor="middle" className="fill-text font-mono text-code">
      {code}
    </text>
  );
}

/** The plane, with its halo. */
function Plane({ at }: { at: [number, number] | undefined }) {
  if (at === undefined) {
    return null;
  }
  return (
    <>
      <circle cx={at[0]} cy={at[1]} r="16" className="fill-sky" fillOpacity="0.18" />
      <circle cx={at[0]} cy={at[1]} r="7" className="fill-sky" />
    </>
  );
}

/**
 * RouteMap's flat drawing (under the map, and instead of it without WebGL):
 * the great circle on the board's ground with a grid, the part flown in sky,
 * the plane where it is. Equirectangular, framed on the route.
 */
export function RouteMapFlat({ line, flownTo, from, to, plane }: Drawn) {
  const ends = [from.at, to.at, ...(plane === null ? [] : [plane])];
  const points = project([...line, ...ends], line, VIEW);
  const route = points.slice(0, line.length);
  const [start, end, here] = points.slice(line.length);
  return (
    <svg
      viewBox={`0 0 ${String(VIEW.width)} ${String(VIEW.height)}`}
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
      aria-hidden="true"
    >
      <defs>
        <pattern id="route-map-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" className="stroke-line" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#route-map-grid)" />
      <path
        d={pathOf(route)}
        fill="none"
        className="stroke-dim"
        strokeWidth="2"
        strokeDasharray="3 7"
        strokeLinecap="round"
      />
      {flownTo > 0 ? (
        <path
          d={pathOf(route.slice(0, flownTo + 1))}
          fill="none"
          className="stroke-sky"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ) : null}
      {start ? <circle cx={start[0]} cy={start[1]} r="6" className="fill-text" /> : null}
      {end ? (
        <circle cx={end[0]} cy={end[1]} r="6" fill="none" className="stroke-text" strokeWidth="2" />
      ) : null}
      <Plane at={here} />
      <Code at={start} code={from.code} />
      <Code at={end} code={to.code} />
    </svg>
  );
}
