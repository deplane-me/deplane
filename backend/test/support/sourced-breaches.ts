import { dirname, join } from 'node:path';

import ts from 'typescript';

import { type Breach, outsideGate, type SourcedTable, where } from './sourced-boundary.js';

// The three ways code outside the gate (src/sourced/) could reach a sourced
// table, as test/sourced-boundary.spec.ts checks them.

/** The methods that put a table in a query: a select's from and joins, an insert, update or delete. */
const QUERY_METHODS = new Set([
  'from',
  'innerJoin',
  'leftJoin',
  'rightJoin',
  'fullJoin',
  'insert',
  'update',
  'delete',
]);

const each = (node: ts.Node, visit: (node: ts.Node) => void): void => {
  visit(node);
  ts.forEachChild(node, (child) => {
    each(child, visit);
  });
};

/** The program's files a check reads: those outside the gate (and, for its own test, `extra`). */
function checked(program: ts.Program, extra: readonly string[]): ts.SourceFile[] {
  // The checker binds the files: their nodes' parents, which `where` reads.
  program.getTypeChecker();
  return program
    .getSourceFiles()
    .filter(
      (file) =>
        extra.includes(file.fileName) ||
        (!file.isDeclarationFile && file.fileName.includes('/src/') && outsideGate(file.fileName)),
    );
}

/** A sourced table imported from its *.table.ts (or a whole table file, `* as`): only the gate does that. */
export function importBreaches(
  program: ts.Program,
  tables: readonly SourcedTable[],
  extra: readonly string[] = [],
): Breach[] {
  const breaches: Breach[] = [];
  for (const file of checked(program, extra)) {
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
        continue;
      }
      const target = join(dirname(file.fileName), statement.moduleSpecifier.text).replace(
        /\.js$/u,
        '.ts',
      );
      const names = new Set(
        tables.filter((table) => table.file === target).map((table) => table.name),
      );
      const bindings = statement.importClause?.namedBindings;
      if (names.size === 0 || bindings === undefined) {
        continue;
      }
      if (ts.isNamespaceImport(bindings)) {
        breaches.push({
          at: where(statement),
          what: `imports all of ${statement.moduleSpecifier.text}`,
        });
        continue;
      }
      for (const element of bindings.elements) {
        const name = (element.propertyName ?? element.name).text;
        if (names.has(name)) {
          breaches.push({ at: where(element), what: `imports ${name} from its table file` });
        }
      }
    }
  }
  return breaches;
}

/** The gate's builders: `sourced`'s and `owned`'s (sourced.ts); only `owned`'s may query an owned table. */
const ANY_BUILDER: ReadonlySet<string> = new Set(['Scoped', 'Owned']);
const OWNED_BUILDER: ReadonlySet<string> = new Set(['Owned']);

/** Whether `type` is one of the gate's builders named (sourced.ts's Scoped, Owned). */
const isBuilder = (type: ts.Type, names: ReadonlySet<string>): boolean =>
  names.has(type.getSymbol()?.getName() ?? '') &&
  (type.getSymbol()?.getDeclarations() ?? []).some((declaration) =>
    declaration.getSourceFile().fileName.endsWith('/src/sourced/sourced.ts'),
  );

/** Whether a query chain (`x.select().from`'s `x.select()`) starts from the gate's builder (`owned`'s, for an owned table). */
function fromGate(
  start: ts.Expression,
  checker: ts.TypeChecker,
  names: ReadonlySet<string> = ANY_BUILDER,
): boolean {
  let node: ts.Expression = start;
  for (;;) {
    if (isBuilder(checker.getTypeAtLocation(node), names)) {
      return true;
    }
    if (
      ts.isCallExpression(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isParenthesizedExpression(node)
    ) {
      node = node.expression;
    } else {
      return false;
    }
  }
}

/** The methods whose fields may name a whole table (its columns): a select's, a returning's. */
const SELECTING = new Set(['select', 'selectDistinct', 'selectDistinctOn', 'returning']);

/** Whether the table is a field of a select through the gate: `.select({ leg: flightLegs })`. */
function selectedThroughGate(
  node: ts.Identifier,
  checker: ts.TypeChecker,
  names: ReadonlySet<string>,
): boolean {
  const field = node.parent;
  const fields = field.parent;
  const call = fields.parent;
  return (
    (ts.isPropertyAssignment(field) || ts.isShorthandPropertyAssignment(field)) &&
    ts.isObjectLiteralExpression(fields) &&
    ts.isCallExpression(call) &&
    call.arguments.includes(fields) &&
    ts.isPropertyAccessExpression(call.expression) &&
    SELECTING.has(call.expression.name.text) &&
    fromGate(call.expression.expression, checker, names)
  );
}

/** Whether a use of a table is fine: a column of it, its type, an import, or a query through the gate. */
function allowed(
  node: ts.Identifier,
  checker: ts.TypeChecker,
  names: ReadonlySet<string>,
): boolean {
  if (selectedThroughGate(node, checker, names)) {
    return true;
  }
  const { parent } = node;
  if (
    (ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
    (ts.isQualifiedName(parent) && parent.left === node)
  ) {
    return true;
  }
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isTypeQueryNode(parent)) {
    return true;
  }
  return (
    ts.isCallExpression(parent) &&
    parent.arguments[0] === node &&
    ts.isPropertyAccessExpression(parent.expression) &&
    QUERY_METHODS.has(parent.expression.name.text) &&
    fromGate(parent.expression.expression, checker, names)
  );
}

/** The sourced tables' symbols, as the checker knows them. */
function tableSymbols(
  program: ts.Program,
  tables: readonly SourcedTable[],
): Map<ts.Symbol, SourcedTable> {
  const checker = program.getTypeChecker();
  const symbols = new Map<ts.Symbol, SourcedTable>();
  for (const table of tables) {
    const file = program.getSourceFile(table.file);
    const module = file === undefined ? undefined : checker.getSymbolAtLocation(file);
    const symbol =
      module === undefined ? undefined : checker.tryGetMemberInModuleExports(table.name, module);
    if (symbol !== undefined) {
      symbols.set(symbol, table);
    }
  }
  return symbols;
}

/** Every use of a sourced table outside the gate that isn't a column, a type, or a query through it. */
export function useBreaches(
  program: ts.Program,
  tables: readonly SourcedTable[],
  extra: readonly string[] = [],
): Breach[] {
  const checker = program.getTypeChecker();
  const symbols = tableSymbols(program, tables);
  const breaches: Breach[] = [];
  for (const file of checked(program, extra)) {
    each(file, (node) => {
      if (!ts.isIdentifier(node)) {
        return;
      }
      // `{ table }`: the variable it's short for.
      const local = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const symbol =
        local !== undefined && (local.flags & ts.SymbolFlags.Alias) !== 0
          ? checker.getAliasedSymbol(local)
          : local;
      const table = symbol === undefined ? undefined : symbols.get(symbol);
      if (table === undefined) {
        return;
      }
      if (!allowed(node, checker, ANY_BUILDER)) {
        breaches.push({ at: where(node), what: `uses ${table.name} outside the gate` });
      } else if (table.owned && !allowed(node, checker, OWNED_BUILDER)) {
        breaches.push({ at: where(node), what: `uses ${table.name} without a user (owned)` });
      }
    });
  }
  return breaches;
}

/** The literal text of a `sql` template or a sql.raw/sql.identifier call; undefined for anything else. */
function sqlText(node: ts.Node): string | undefined {
  if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'sql') {
    const { template } = node;
    return ts.isNoSubstitutionTemplateLiteral(template)
      ? template.text
      : [template.head.text, ...template.templateSpans.map((span) => span.literal.text)].join(' ');
  }
  if (
    ts.isCallExpression(node) &&
    ['sql.raw', 'sql.identifier'].includes(node.expression.getText())
  ) {
    // A name the check can't read could be any table's.
    return node.arguments
      .map((arg) => (ts.isStringLiteralLike(arg) ? arg.text : '<computed>'))
      .join(' ');
  }
  return undefined;
}

/** Raw SQL outside the gate that names a sourced table, or builds a name the check can't read. */
export function sqlBreaches(
  program: ts.Program,
  tables: readonly SourcedTable[],
  extra: readonly string[] = [],
): Breach[] {
  const names = tables.map((table) => table.sqlName.replaceAll('.', String.raw`\.`));
  const named = new RegExp(String.raw`\b(${names.join('|')})\b|<computed>`, 'u');
  const breaches: Breach[] = [];
  for (const file of checked(program, extra)) {
    each(file, (node) => {
      const text = sqlText(node);
      const match = text === undefined ? null : named.exec(text);
      if (match !== null) {
        breaches.push({ at: where(node), what: `raw SQL names ${match[0]}` });
      }
    });
  }
  return breaches;
}
