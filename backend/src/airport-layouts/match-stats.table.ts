import { date, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';

/**
 * How flights' gates and terminals fare on their airports' layouts
 * (match-counter.service.ts): counts only, by airport, data source, UTC day,
 * field (gate, terminal, usual-terminal), the matcher's outcome and, for one
 * it couldn't place, the value's shape (9 a digit, A a letter: "A-99"),
 * never the value. So nothing of FlightAware's is here
 * (docs/flightaware-data.md); kept 180 days.
 */
export const layoutMatchStats = pgTable(
  'layout_match_stats',
  {
    dataSource: text().notNull(),
    airport: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    field: text().notNull(),
    outcome: text().notNull(),
    /** '' when it matched. */
    shape: text().notNull(),
    count: integer().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.dataSource,
        table.airport,
        table.day,
        table.field,
        table.outcome,
        table.shape,
      ],
    }),
  ],
);
