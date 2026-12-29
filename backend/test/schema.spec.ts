import { readFileSync } from 'node:fs';

import { GraphQLSchemaHost } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import {
  buildSchema,
  type GraphQLField,
  type GraphQLSchema,
  isEnumType,
  isObjectType,
  parse,
  printSchema,
  validate,
} from 'graphql';

import { AppModule } from '../src/app.module.js';

// The GraphQL contract. schema.graphql is the schema the app serves, printed
// from the code (graphql/models.ts and the resolvers): after changing the
// API, `npx vitest run test/schema.spec.ts -u` here and commit it. And
// whatever it adds, it still has everything CONTRACT.md promised the app
// (test/fixtures/contract.graphql), type for type.
async function servedSchema(): Promise<GraphQLSchema> {
  const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleFixture.createNestApplication();
  await app.init();
  const { schema } = app.get(GraphQLSchemaHost);
  await app.close();
  return schema;
}

const signature = (field: GraphQLField<unknown, unknown>) =>
  `${field.name}(${field.args.map((arg) => `${arg.name}: ${String(arg.type)}`).join(', ')}): ${String(field.type)}`;

/** What the contract has that the served schema doesn't, as it does. */
function missing(contract: GraphQLSchema, served: GraphQLSchema): string[] {
  const problems: string[] = [];
  for (const type of Object.values(contract.getTypeMap())) {
    if (type.name.startsWith('__')) {
      continue;
    }
    const ours = served.getType(type.name);
    if (ours === undefined || ours === null) {
      problems.push(`type ${type.name} is missing`);
    } else if (isObjectType(type)) {
      if (!isObjectType(ours)) {
        problems.push(`${type.name} isn't an object type`);
        continue;
      }
      for (const field of Object.values(type.getFields())) {
        const our = ours.getFields()[field.name];
        if (our === undefined) {
          problems.push(`${type.name}.${field.name} is missing`);
        } else if (signature(our) !== signature(field)) {
          problems.push(`${type.name}.${signature(our)} should be ${signature(field)}`);
        }
      }
    } else if (isEnumType(type)) {
      const values = (isEnumType(ours) ? ours.getValues() : []).map((value) => value.name);
      if (
        type
          .getValues()
          .map((value) => value.name)
          .join() !== values.join()
      ) {
        problems.push(`enum ${type.name} is ${values.join(' ')}`);
      }
    }
  }
  return problems;
}

describe('the GraphQL schema', () => {
  let served: GraphQLSchema;

  beforeAll(async () => {
    served = await servedSchema();
  });

  it('is schema.graphql', async () => {
    await expect(`${printSchema(served)}\n`).toMatchFileSnapshot('../schema.graphql');
  });

  it('serves all of CONTRACT.md’s schema, unchanged', () => {
    const contract = buildSchema(readFileSync('test/fixtures/contract.graphql', 'utf8'));
    expect(missing(contract, served)).toEqual([]);
  });

  // The released apps' own documents: one that fails here is an app that breaks.
  it('answers everything iOS 1.0 asks', () => {
    const documents = readFileSync('test/fixtures/ios-1.0.graphql', 'utf8').split(/^#---$/mu);
    expect(documents).toHaveLength(34);
    const problems = documents.flatMap((document) =>
      validate(served, parse(document)).map((error) => error.message),
    );
    expect(problems).toEqual([]);
  });

  it('would notice a field taken away or changed', () => {
    const contract = buildSchema(
      'type Query { usage: Usage! flight(id: ID!): String } type Usage { month: String! gone: Int }',
    );
    expect(missing(contract, served)).toEqual([
      'Query.flight(id: ID!): Flight should be flight(id: ID!): String',
      'Usage.gone is missing',
    ]);
  });
});
