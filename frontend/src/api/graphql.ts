import type { TypedDocumentString } from '@/gql/graphql.ts';

import { authorization, refused, storedKey } from './auth.ts';
import type { Mode } from './mode.ts';

// The backend's GraphQL API (POST /graphql), as typed documents: each query
// is `graphql(`…`)` from '@/gql' (codegen.ts generates their types from
// backend/schema.graphql), so what it answers is typed by what it asks.
// Same origin: the backend serves this app, and Vite's dev server proxies
// /graphql to it. This browser's API key, when it has one (api/auth.ts), goes
// with every request; a 401 for it shows the Sign in page. fetch is looked up
// per request, so tests can stub it.

interface Answer<T> {
  data?: T | null;
  errors?: { message: string }[];
}

/** A request the backend refused or couldn't answer: its first error's sentence, or the HTTP status. */
class GraphQLRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GraphQLRequestError';
    this.status = status;
  }
}

/** Whether the server refused a request's key (or its lack of one): a 401. */
export const isUnauthorized = (error: unknown): boolean =>
  error instanceof GraphQLRequestError && error.status === 401;

/**
 * Runs a typed document in a data source (`X-Flights-Mode`; live sends none) and
 * answers its data, or throws a GraphQLRequestError. With this browser's key,
 * or `key` to try one (the Sign in page's pasted key: its 401 isn't this
 * browser's).
 */
export async function request<TResult, TVariables>(
  document: TypedDocumentString<TResult, TVariables>,
  {
    mode = 'live',
    variables,
    signal,
    key,
  }: { mode?: Mode; variables?: TVariables; signal?: AbortSignal; key?: string } = {},
): Promise<TResult> {
  const sent = key ?? storedKey();
  const response = await globalThis.fetch(`${globalThis.location.origin}/graphql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authorization(sent),
      ...(mode === 'live' ? {} : { 'X-Flights-Mode': mode }),
    },
    body: JSON.stringify({ query: document.toString(), variables }),
    signal,
  });
  if (response.status === 401 && key === undefined) {
    refused(sent);
  }
  // The document says what `data` holds: the schema is the contract.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const answer = (await response.json().catch(() => ({}))) as Answer<TResult>;
  const error = answer.errors?.[0]?.message;
  if (error !== undefined || answer.data === undefined || answer.data === null) {
    throw new GraphQLRequestError(
      error ?? `The server answered ${String(response.status)}`,
      response.status,
    );
  }
  return answer.data;
}
