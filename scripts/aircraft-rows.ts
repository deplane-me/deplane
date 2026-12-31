// The files of the FAA's aircraft registry (scripts/build-aircraft.ts), row by row.

/** A file's rows by column name, trimmed. The FAA's files quote nothing. */
export function* rowsOf(text: string): Generator<(column: string) => string> {
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u);
  const columns = new Map((lines[0] ?? '').split(',').map((name, index) => [name.trim(), index]));
  for (const line of lines.slice(1)) {
    if (line !== '') {
      const values = line.split(',');
      yield (column) => {
        const index = columns.get(column);
        if (index === undefined) {
          throw new Error(`The FAA's file has no column ${column}: has its layout changed?`);
        }
        return (values[index] ?? '').trim();
      };
    }
  }
}

/** 2016-02-20 for "20160220"; null when there is none. */
export const isoDate = (faa: string): string | null =>
  /^\d{8}$/u.test(faa) ? `${faa.slice(0, 4)}-${faa.slice(4, 6)}-${faa.slice(6)}` : null;
