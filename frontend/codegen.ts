import { fileURLToPath } from 'node:url';

import { type CodegenConfig, generate } from '@graphql-codegen/cli';

// The GraphQL API's types for the page (GraphQL Code Generator's client
// preset): each `graphql(`…`)` in src/ becomes a TypedDocumentString whose
// result and variables are typed from the schema the backend serves
// (backend/schema.graphql, printed by its schema test). `npm run codegen`
// writes src/gql/; commit it. codegen.spec.ts fails when it's stale: a query
// changed, or the schema did.

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Where the types go. */
export const OUT = here('src/gql/');

export const config: CodegenConfig = {
  schema: here('../backend/schema.graphql'),
  documents: [here('src/**/*.{ts,tsx}'), `!${OUT}**`],
  silent: true,
  generates: {
    [OUT]: {
      preset: 'client',
      // Strings, not ASTs: the fetcher posts the text (src/api/graphql.ts),
      // and the bundle carries no graphql-js.
      config: {
        documentMode: 'string',
        enumsAsTypes: true,
        useTypeImports: true,
        // The API's scalars, as JSON carries them.
        scalars: { DateTime: 'string', LocalDate: 'string' },
        avoidOptionals: { field: true, inputValue: false, object: true },
      },
      presetConfig: { fragmentMasking: false },
    },
  },
};

/** What codegen would write, by path: what `npm run codegen` writes, and codegen.spec.ts compares. */
export async function generated(): Promise<Map<string, string>> {
  const files = (await generate(config, false)) ?? [];
  return new Map(files.map((file) => [file.filename, file.content]));
}

if (process.argv[1] === import.meta.filename) {
  await generate(config, true);
}
