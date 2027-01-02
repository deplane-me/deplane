import { jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { sameSourceLeg } from './flights.table.js';

/** A position as it's stored: its instant as ISO text. */
export interface StoredPosition {
  at: string;
  latitude: number;
  longitude: number;
  altitudeFeet: number | null;
  groundSpeedMph: number | null;
  heading: number | null;
}

/**
 * Where a saved leg was seen on its latest taxi, as its last poll found it
 * (flights/ground-track.service.ts): one row a leg, the taxi in replacing the
 * taxi out. FlightAware's data in the live data source: the retention job
 * deletes a row 25 days after `received_at` (docs/flightaware-data.md).
 */
export const groundTracks = pgTable(
  'ground_tracks',
  {
    legId: uuid().notNull(),
    /** Which data source the row is in (src/data-source.ts). No default. */
    dataSource: text().notNull(),
    /** Oldest first. */
    positions: jsonb().$type<StoredPosition[]>().notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.legId, table.dataSource] }), sameSourceLeg(table)],
);
