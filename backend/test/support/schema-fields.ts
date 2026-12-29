import request from 'supertest';

import type { TestApp } from './app.js';

// Every root field of the schema as served (deprecated ones too: they still
// answer), each called once with the least
// it needs to run: its required arguments made up from their introspected
// types (a value a phone would send for the names it knows, else any value of
// the type), and `{ __typename }` for an object. For
// test/preview-leak.e2e-spec.ts, so a field added later is run too.

interface TypeRef {
  kind: string;
  name: string | null;
  ofType: TypeRef | null;
}

interface InputValue {
  name: string;
  defaultValue: string | null;
  type: TypeRef;
}

interface FullType {
  kind: string;
  name: string;
  fields: { name: string; args: InputValue[]; type: TypeRef }[] | null;
  inputFields: InputValue[] | null;
  enumValues: { name: string }[] | null;
}

interface Schema {
  queryType: { name: string };
  mutationType: { name: string } | null;
  types: FullType[];
}

const REF =
  'kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } }';
const INTROSPECTION = `{ schema: __schema { queryType { name } mutationType { name } types {
  kind name enumValues { name }
  fields(includeDeprecated: true) { name type { ${REF} } args { name defaultValue type { ${REF} } } }
  inputFields { name defaultValue type { ${REF} } }
} } }`;

/** A root field to run: `Type.field`, and the operation and variables that run it. */
export interface RootField {
  name: string;
  query: string;
  variables: Record<string, unknown>;
}

/** What a field answered: `data`, or its first error's code (`+previewOnly` when it says so). */
export type Outcome = string;

/** How a test sends a request: GraphQL's body, its headers. */
export type Send = (body: object) => request.Test;

/** The values a phone sends for the arguments it names, by name; others are any of their type. */
const KNOWN: Record<string, unknown> = {
  airline: 'UA',
  number: '60',
  origin: 'SFO',
  destination: 'LAX',
  id: 'UAL60-KSFO-2026-11-27',
  flightId: 'UAL60-KSFO-2026-11-27',
  flight: 'UA60',
  codes: ['SFO'],
  keyId: '00000000-0000-4000-8000-000000000000',
};

const SCALARS: Record<string, unknown> = {
  String: 'x',
  ID: 'x',
  Int: 1,
  Float: 1,
  Boolean: true,
  DateTime: '2026-11-27T20:00:00Z',
  LocalDate: '2026-11-27',
};

const named = (ref: TypeRef): TypeRef => (ref.ofType === null ? ref : named(ref.ofType));

const typeString = (ref: TypeRef): string => {
  if (ref.kind === 'NON_NULL') {
    return `${typeString(ref.ofType ?? ref)}!`;
  }
  return ref.kind === 'LIST' ? `[${typeString(ref.ofType ?? ref)}]` : (ref.name ?? '');
};

const required = (values: InputValue[] | null) =>
  (values ?? []).filter((value) => value.type.kind === 'NON_NULL' && value.defaultValue === null);

/** A value of a type: a list of one, an input with its required fields, an enum's first. */
function valueOf(
  ref: TypeRef,
  name: string,
  types: Map<string, FullType>,
  device: string,
): unknown {
  if (ref.kind === 'NON_NULL') {
    return valueOf(ref.ofType ?? ref, name, types, device);
  }
  if (ref.kind === 'LIST') {
    return [valueOf(ref.ofType ?? ref, name, types, device)];
  }
  const type = types.get(ref.name ?? '');
  if (type?.kind === 'ENUM') {
    return type.enumValues?.[0]?.name;
  }
  if (type?.kind === 'INPUT_OBJECT') {
    return Object.fromEntries(
      required(type.inputFields).map((field) => [
        field.name,
        valueOf(field.type, field.name, types, device),
      ]),
    );
  }
  return name === 'deviceId' ? device : (KNOWN[name] ?? SCALARS[ref.name ?? '']);
}

/** Every root field of the served schema, each ready to run as `device` would. */
export async function rootFields(send: Send, device: string): Promise<RootField[]> {
  const response = await send({ query: INTROSPECTION });
  // Introspection's answer, in the shape asked for.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { schema } = (response.body as { data: { schema: Schema } }).data;
  const types = new Map(schema.types.map((type) => [type.name, type]));
  const roots = [schema.queryType.name, schema.mutationType?.name ?? ''];
  return roots.flatMap((root) =>
    (types.get(root)?.fields ?? []).map((field) => {
      const args = required(field.args);
      const declared = args.map((arg) => `$${arg.name}: ${typeString(arg.type)}`).join(', ');
      const passed = args.map((arg) => `${arg.name}: $${arg.name}`).join(', ');
      const kind = types.get(named(field.type).name ?? '')?.kind ?? 'SCALAR';
      const selection = ['OBJECT', 'INTERFACE', 'UNION'].includes(kind) ? ' { __typename }' : '';
      const operation = root === schema.queryType.name ? 'query' : 'mutation';
      return {
        name: `${root}.${field.name}`,
        query: `${operation}${declared === '' ? '' : `(${declared})`} { ${field.name}${passed === '' ? '' : `(${passed})`}${selection} }`,
        variables: Object.fromEntries(
          args.map((arg) => [arg.name, valueOf(arg.type, arg.name, types, device)]),
        ),
      };
    }),
  );
}

/** Runs each field, one request each, in order: what each answered. */
export async function outcomes(send: Send, fields: RootField[]): Promise<Record<string, Outcome>> {
  const answered: Record<string, Outcome> = {};
  for (const field of fields) {
    const response = await send({ query: field.query, variables: field.variables });
    // The server's answer, as GraphQL shapes it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const body = response.body as {
      errors?: { extensions?: { code?: string; previewOnly?: boolean } }[];
    };
    const error = body.errors?.[0]?.extensions;
    answered[field.name] =
      error === undefined
        ? 'data'
        : `${error.code ?? '?'}${error.previewOnly === true ? '+previewOnly' : ''}`;
  }
  return answered;
}

/** The fields not refused as a Preview Server refuses, sorted. */
export const notRefused = (answered: Record<string, Outcome>): string[] =>
  Object.keys(answered)
    .filter((name) => answered[name] !== 'FORBIDDEN+previewOnly')
    .toSorted();

/** The outcomes of the fields not in `allowed`: each should be FORBIDDEN+previewOnly. */
export const outside = (answered: Record<string, Outcome>, allowed: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(answered).filter(([name]) => !allowed.has(name)));

/** A request to `t`'s /graphql with these headers. */
export const sender =
  (t: TestApp, headers: Record<string, string>): Send =>
  (body) =>
    request(t.app.getHttpServer()).post('/graphql').set(headers).send(body);
