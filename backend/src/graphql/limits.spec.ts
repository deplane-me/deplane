import { buildSchema, parse, validate } from 'graphql';

import { queryLimits } from './limits.js';

const schema = buildSchema(`
  type Flight { id: ID! inbound: Flight name: String }
  type Query { flight: Flight }
`);

const check = (query: string, depth = 3, fields = 10) =>
  validate(schema, parse(query), [queryLimits(depth, fields)]).map((error) => error.message);

describe('query limits', () => {
  it('lets a query within them through', () => {
    expect(check('{ flight { inbound { id } } }')).toEqual([]);
  });

  it('turns away one nested too deep, fragments included', () => {
    expect(check('{ flight { inbound { inbound { id } } } }')).toEqual([
      'This query nests 4 deep; the most is 3.',
    ]);
    expect(
      check('{ flight { ...f } } fragment f on Flight { inbound { inbound { id } } }'),
    ).toEqual(['This query nests 4 deep; the most is 3.']);
    expect(check('{ flight { ... on Flight { inbound { inbound { id } } } } }')).toHaveLength(1);
  });

  it('turns away one asking for too many fields', () => {
    expect(
      check(
        '{ a: flight { id } b: flight { id } c: flight { id } d: flight { id } e: flight { id } f: flight { id } }',
      ),
    ).toEqual(['This query asks for 12 fields; the most is 10.']);
  });

  it('doesn’t count introspection, or loop on a fragment that spreads itself', () => {
    expect(
      check('{ __schema { types { fields { type { ofType { ofType { name } } } } } } }'),
    ).toEqual([]);
    // (graphql-js's own NoFragmentCycles rule turns that one away.)
    expect(check('{ flight { ...f } } fragment f on Flight { id ...f }')).toEqual([]);
  });
});
