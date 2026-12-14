import { namesOf } from './gates.js';
import type { Layout } from './layout.js';
import { shapeOf } from './matches.js';
import { matchTerminal, namesWithGates } from './terminals.js';
import { verdictOf } from './verdict.js';

// `cli layouts census`: what each stored layout looks like to the matchers,
// so a matcher change can be checked across every airport (census before,
// change, census after with --against). Plain functions over layouts
// (census.spec.ts); the JSON it writes is OpenStreetMap-derived, kept outside
// the repo.

/** What a flight's terminal might be, tried against each airport's names. */
const PROBES = [...'123456789'.split(''), ...'ABCDEF'.split(''), 'I', 'D', 'T1'] as const;

// Gate ref shapes the matcher has a rule for: 9…, A9…, A9…A, 9…A (and lists
// and ranges, by namesOf).
const KNOWN_SHAPE = /^(?:9+|A+9+A?|9+A)$/u;

export interface Census {
  icao: string;
  usable: boolean;
  why: string | null;
  gates: number;
  /** Gates in no terminal (nor near one). */
  outside: number;
  /** Refs that stand for a gate another ref names too (31A and 31A,B). */
  duplicates: number;
  terminalsWithGates: number;
  terminalsWithout: number;
  unnamed: number;
  servedKb: number;
  /** Each gate ref shape (shapeOf) and how many have it. */
  shapes: Record<string, number>;
  /** Shapes no matcher rule is for. */
  oddShapes: string[];
  /** The names of the terminals with gates. */
  names: string[];
  /** What each probe finds: the names it reaches (empty: none). */
  probes: Record<string, string[]>;
  /** Names with gates no probe (nor the name itself) reaches. */
  unreached: string[];
  /** Probes that reach several names at once. */
  several: string[];
}

const servedKb = (layout: Layout): number => {
  const { stands: _stands, ...served } = layout;
  return Math.round(Buffer.byteLength(JSON.stringify(served)) / 1024);
};

/** An airport's census from its stored layout. */
export function censusOf(icao: string, layout: Layout): Census {
  const verdict = verdictOf(layout);
  const withGates = namesWithGates(layout);
  const named = [...new Set(layout.terminals.flatMap((area) => area.name ?? []))];
  const names = named.filter((name) => withGates.has(name));
  const shapes: Record<string, number> = {};
  const seen = new Map<string, number>();
  for (const gate of layout.gates) {
    const shape = namesOf(gate.ref).length > 1 ? 'list/range' : shapeOf(gate.ref);
    shapes[shape] = (shapes[shape] ?? 0) + 1;
    for (const name of namesOf(gate.ref)) {
      seen.set(name, (seen.get(name) ?? 0) + 1);
    }
  }
  const probes = Object.fromEntries(
    PROBES.map((probe) => [probe, matchTerminal(names, probe, null)?.names ?? []]),
  );
  const reached = new Set([
    ...Object.values(probes).flat(),
    ...names.filter((name) => matchTerminal(names, name, null) !== null),
  ]);
  return {
    icao,
    usable: verdict.usable,
    why: verdict.why,
    gates: verdict.gates,
    outside: verdict.gates - verdict.placed,
    duplicates: [...seen.values()].filter((times) => times > 1).length,
    terminalsWithGates: names.length,
    terminalsWithout: named.length - names.length,
    unnamed: layout.terminals.filter((area) => area.name === null).length,
    servedKb: servedKb(layout),
    shapes,
    oddShapes: Object.keys(shapes).filter(
      (shape) => shape !== 'list/range' && !KNOWN_SHAPE.test(shape),
    ),
    names,
    probes,
    unreached: names.filter((name) => !reached.has(name)),
    several: PROBES.filter((probe) => (probes[probe] ?? []).length > 1),
  };
}

const percent = (part: number, whole: number): string =>
  whole === 0 ? '0%' : `${String(Math.round((part / whole) * 100))}%`;

/** One airport's census, for a person. */
export function censusReport(census: Census): string {
  const hits = Object.entries(census.probes)
    .filter(([, found]) => found.length > 0)
    .map(([probe, found]) => `${probe}→${found.join(' + ')}`);
  return [
    `${census.icao}: ${census.usable ? 'usable' : `not usable: ${census.why ?? ''}`}`,
    `  gates ${String(census.gates)}, outside a terminal ${String(census.outside)} (${percent(census.outside, census.gates)}), duplicate refs ${String(census.duplicates)}`,
    `  terminals with gates ${String(census.terminalsWithGates)}, without ${String(census.terminalsWithout)}, unnamed ${String(census.unnamed)}; served ${String(census.servedKb)} KB`,
    `  ref shapes: ${Object.entries(census.shapes)
      .toSorted(([, a], [, b]) => b - a)
      .map(([shape, n]) => `${shape} ×${String(n)}`)
      .join(', ')}`,
    ...(census.oddShapes.length === 0 ? [] : [`  ! no rule for: ${census.oddShapes.join(', ')}`]),
    `  names: ${census.names.join(' | ') || '(none)'}`,
    `  probes: ${hits.join('; ') || 'none match'}`,
    ...(census.unreached.length === 0
      ? []
      : [`  ! no probe reaches: ${census.unreached.join(' | ')}`]),
    ...(census.several.length === 0 ? [] : [`  ! reach several: ${census.several.join(', ')}`]),
  ].join('\n');
}

const COUNTS = [
  'gates',
  'outside',
  'duplicates',
  'terminalsWithGates',
  'terminalsWithout',
  'unnamed',
] as const;

/** What changed in an airport's census since a previous one: one line each; empty when nothing did. */
export function censusDiff(before: Census | undefined, after: Census | undefined): string[] {
  if (before === undefined || after === undefined) {
    return [before === undefined ? 'new airport' : 'gone'];
  }
  const lines: string[] = [];
  if (before.usable !== after.usable) {
    lines.push(
      `verdict: ${before.usable ? 'usable' : 'not usable'} → ${after.usable ? 'usable' : `not usable (${after.why ?? ''})`}`,
    );
  }
  for (const key of COUNTS) {
    if (before[key] !== after[key]) {
      lines.push(`${key}: ${String(before[key])} → ${String(after[key])}`);
    }
  }
  const added = Object.keys(after.shapes).filter((shape) => !(shape in before.shapes));
  const gone = Object.keys(before.shapes).filter((shape) => !(shape in after.shapes));
  if (added.length > 0) {
    lines.push(`new shapes: ${added.join(', ')}`);
  }
  if (gone.length > 0) {
    lines.push(`gone shapes: ${gone.join(', ')}`);
  }
  for (const probe of PROBES) {
    const was = (before.probes[probe] ?? []).join(' + ') || 'none';
    const now = (after.probes[probe] ?? []).join(' + ') || 'none';
    if (was !== now) {
      lines.push(`${probe}: ${was} → ${now}`);
    }
  }
  return lines;
}

/** `--against`: per airport, only what changed. */
export function againstReport(before: Census[], after: Census[]): string {
  const icaos = [...new Set([...before, ...after].map((census) => census.icao))].toSorted();
  const changed = icaos.flatMap((icao) => {
    const lines = censusDiff(
      before.find((census) => census.icao === icao),
      after.find((census) => census.icao === icao),
    );
    return lines.length === 0 ? [] : [`${icao}:`, ...lines.map((line) => `  ${line}`)];
  });
  return changed.length === 0 ? 'Nothing changed.' : changed.join('\n');
}
