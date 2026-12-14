import type { Layout, LonLat } from './layout.js';
import { namesWithGates } from './terminals.js';

// `cli layouts sheet out.html`: one self-contained HTML page with a small
// SVG of each usable stored airport, to see many at a glance: terminals with
// gates lit and named, the others dim, gates as dots, those outside every
// terminal in red. No browser or library on the server: a string. A plain
// function (sheet.spec.ts).

const SIZE = 240;
const PAD = 8;

const escaped = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** A projection of the layout's terminals and gates onto the square. */
function projection(layout: Layout): (point: LonLat) => [number, number] {
  const points = [
    ...layout.terminals.flatMap((area) => area.rings[0] ?? []),
    ...layout.gates.map((gate) => gate.coordinates),
  ];
  const lons = points.map(([lon]) => lon);
  const lats = points.map(([, lat]) => lat);
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const span = Math.max((east - west) * squeeze, north - south) || 1;
  const scale = (SIZE - 2 * PAD) / span;
  return ([lon, lat]) => [PAD + (lon - west) * squeeze * scale, PAD + (north - lat) * scale];
}

const pathOf = (ring: LonLat[], to: (point: LonLat) => [number, number]): string =>
  `M${ring
    .map((point) =>
      to(point)
        .map((value) => value.toFixed(1))
        .join(','),
    )
    .join(' L')} Z`;

/** One airport's thumbnail. */
function thumbnail(icao: string, layout: Layout): string {
  const to = projection(layout);
  const withGates = namesWithGates(layout);
  const areas = layout.terminals.map((area) => {
    const lit = area.name !== null && withGates.has(area.name);
    const d = area.rings.map((ring) => pathOf(ring, to)).join(' ');
    return `<path d="${d}" fill="${lit ? '#2c313a' : '#16191e'}" stroke="${lit ? '#9aa2ae' : '#262b33'}" stroke-width="0.8" fill-rule="evenodd"/>`;
  });
  const labels = [...withGates].flatMap((name) => {
    const ring = layout.terminals.find((area) => area.name === name)?.rings[0];
    if (ring === undefined || ring.length === 0) {
      return [];
    }
    const [x, y] = to([
      ring.reduce((sum, [lon]) => sum + lon, 0) / ring.length,
      ring.reduce((sum, [, lat]) => sum + lat, 0) / ring.length,
    ]);
    return [
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="8" fill="#f2f4f7" text-anchor="middle">${escaped(name)}</text>`,
    ];
  });
  const gates = layout.gates.map((gate) => {
    const [x, y] = to(gate.coordinates);
    return gate.terminal === null
      ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2" fill="#e5484d"/>`
      : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.2" fill="#8b93a0"/>`;
  });
  return [
    `<figure><svg width="${String(SIZE)}" height="${String(SIZE)}" viewBox="0 0 ${String(SIZE)} ${String(SIZE)}" xmlns="http://www.w3.org/2000/svg">`,
    `<rect width="100%" height="100%" fill="#0a0c0f"/>`,
    ...areas,
    ...gates,
    ...labels,
    `</svg><figcaption>${escaped(icao)}: ${String(layout.gates.length)} gates</figcaption></figure>`,
  ].join('');
}

/** The page: every airport's thumbnail, with OpenStreetMap's credit. */
export function sheetHtml(airports: { icao: string; layout: Layout }[]): string {
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Airport layouts</title>',
    '<style>body{background:#0a0c0f;color:#f2f4f7;font:13px system-ui;margin:16px}main{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0}figcaption{margin-top:4px}</style>',
    '</head><body><main>',
    ...airports.map(({ icao, layout }) => thumbnail(icao, layout)),
    '</main><p>© OpenStreetMap contributors (https://www.openstreetmap.org/copyright)</p></body></html>',
  ].join('\n');
}
