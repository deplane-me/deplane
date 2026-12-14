// `cli layouts matches`: the match counts (match-stats.table.ts) per
// airport, as rates by outcome for each field, and the shapes nothing
// matched. A plain function over the rows (matches-report.spec.ts).

export interface MatchRow {
  airport: string;
  field: string;
  outcome: string;
  shape: string;
  count: number;
}

const FIELDS = ['gate', 'terminal', 'usual-terminal'];
/** How many unmatched shapes to list for an airport. */
const TOP_SHAPES = 5;

const percent = (part: number, whole: number): string =>
  `${String(Math.round((part / whole) * 100))}%`;

/** One line for a field at an airport: its total and each outcome's share. */
function fieldLine(field: string, rows: MatchRow[]): string | null {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (total === 0) {
    return null;
  }
  const byOutcome = new Map<string, number>();
  for (const row of rows) {
    byOutcome.set(row.outcome, (byOutcome.get(row.outcome) ?? 0) + row.count);
  }
  const outcomes = [...byOutcome.entries()]
    .toSorted(([, a], [, b]) => b - a)
    .map(([outcome, n]) => `${outcome} ${String(n)} (${percent(n, total)})`);
  return `  ${field.padEnd(14)} ${String(total).padStart(5)}: ${outcomes.join(', ')}`;
}

/** Per airport, the outcomes of each field and the top shapes nothing matched. */
export function matchesReport(rows: MatchRow[]): string {
  const airports = [...new Set(rows.map((row) => row.airport))].toSorted();
  if (airports.length === 0) {
    return 'No matches counted yet.';
  }
  return airports
    .map((airport) => {
      const mine = rows.filter((row) => row.airport === airport);
      const lines = FIELDS.flatMap(
        (field) =>
          fieldLine(
            field,
            mine.filter((row) => row.field === field),
          ) ?? [],
      );
      const unmatched = new Map<string, number>();
      for (const row of mine.filter((each) => each.outcome === 'none')) {
        const key = `${row.field} "${row.shape}"`;
        unmatched.set(key, (unmatched.get(key) ?? 0) + row.count);
      }
      const top = [...unmatched.entries()]
        .toSorted(([, a], [, b]) => b - a)
        .slice(0, TOP_SHAPES)
        .map(([key, n]) => `${key} ×${String(n)}`);
      return [
        `${airport}:`,
        ...lines,
        ...(top.length === 0 ? [] : [`  unmatched shapes: ${top.join(', ')}`]),
      ].join('\n');
    })
    .join('\n');
}
