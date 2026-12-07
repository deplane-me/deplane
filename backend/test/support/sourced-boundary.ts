import { readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import ts from 'typescript';

import { objectOf } from '../../src/sourced/chain.js';
import { isOwned, isSourced } from '../../src/sourced/scope.js';

// test/sourced-boundary.spec.ts's reading of backend/src: which tables are
// sourced (from the schema itself, so a new one is covered as soon as it's
// declared), and every place outside the gate (src/sourced/) that reaches one
// some other way than through it.

const SRC = resolve('src');
const GATE = join(SRC, 'sourced') + sep;

/** A table with a `data_source` column: its export name, the file declaring it, its SQL name. */
export interface SourcedTable {
  name: string;
  file: string;
  sqlName: string;
  /** Each user's own too (a `user_id` column): queried only through `owned`. */
  owned: boolean;
}

const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
    .map((file) => join(dir, file));

const isTest = (file: string) => file.endsWith('.spec.ts');
const isTableFile = (file: string) => file.endsWith('.table.ts');

/** Every exported table of every *.table.ts that has a `data_source` column. */
export async function sourcedTables(): Promise<SourcedTable[]> {
  const found: SourcedTable[] = [];
  for (const file of files(SRC).filter((each) => isTableFile(each))) {
    const module: unknown = await import(pathToFileURL(file).href);
    for (const name of Object.keys(objectOf(module))) {
      const value: unknown = Reflect.get(objectOf(module), name);
      if (is(value, PgTable) && isSourced(value)) {
        const { name: table, schema } = getTableConfig(value);
        found.push({
          name,
          file,
          sqlName: schema === undefined ? table : `${schema}.${table}`,
          owned: isOwned(value),
        });
      }
    }
  }
  return found;
}

/** A place outside the gate that reaches a sourced table: file:line, and what. */
export interface Breach {
  at: string;
  what: string;
}

/** The app's code outside the gate: not the gate, not the tables' declarations, not tests. */
export const outsideGate = (file: string): boolean =>
  !file.startsWith(GATE) && !isTableFile(file) && !isTest(file);

/** The program over src/ (and `extra` files), with backend/tsconfig.json's options, for its types. */
export function program(extra: readonly string[] = []): ts.Program {
  const config = ts.readConfigFile('tsconfig.json', (path) => ts.sys.readFile(path));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, resolve('.'));
  return ts.createProgram([...files(SRC).filter((file) => !isTest(file)), ...extra], {
    ...parsed.options,
    incremental: false,
    noEmit: true,
  });
}

export const where = (node: ts.Node): string => {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart());
  return `${relative('.', source.fileName)}:${String(line + 1)}`;
};
