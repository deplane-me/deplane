import {
  type ASTVisitor,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type OperationDefinitionNode,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';

// Limits on what one query may ask for: how deep it nests (a flight's
// inbound's inbound's …) and how many fields it selects in all, fragments
// counted where they're spread. Introspection's own fields (__schema, …) are
// not counted, so tools can still read the schema.

const MAX_DEPTH = 8;
const MAX_FIELDS = 500;

interface Measure {
  depth: number;
  fields: number;
}

function measure(
  selections: SelectionSetNode | undefined,
  fragments: (name: string) => FragmentDefinitionNode | undefined,
  seen: Set<string>,
): Measure {
  let depth = 0;
  let fields = 0;
  for (const selection of selections?.selections ?? []) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value.startsWith('__')) {
        continue;
      }
      const inner = measure(selection.selectionSet, fragments, seen);
      depth = Math.max(depth, selection.selectionSet === undefined ? 1 : 1 + inner.depth);
      fields += 1 + inner.fields;
    } else {
      const set =
        selection.kind === Kind.INLINE_FRAGMENT
          ? selection.selectionSet
          : seen.has(selection.name.value)
            ? undefined
            : fragments(selection.name.value)?.selectionSet;
      const name = selection.kind === Kind.FRAGMENT_SPREAD ? selection.name.value : undefined;
      const inner = measure(set, fragments, name === undefined ? seen : new Set([...seen, name]));
      depth = Math.max(depth, inner.depth);
      fields += inner.fields;
    }
  }
  return { depth, fields };
}

export function queryLimits(maxDepth = MAX_DEPTH, maxFields = MAX_FIELDS) {
  return (context: ValidationContext): ASTVisitor => ({
    OperationDefinition(node: OperationDefinitionNode) {
      const { depth, fields } = measure(
        node.selectionSet,
        (name) => context.getFragment(name) ?? undefined,
        new Set(),
      );
      if (depth > maxDepth) {
        context.reportError(
          new GraphQLError(`This query nests ${depth} deep; the most is ${maxDepth}.`, {
            nodes: [node],
            extensions: { code: 'BAD_INPUT' },
          }),
        );
      }
      if (fields > maxFields) {
        context.reportError(
          new GraphQLError(`This query asks for ${fields} fields; the most is ${maxFields}.`, {
            nodes: [node],
            extensions: { code: 'BAD_INPUT' },
          }),
        );
      }
    },
  });
}
