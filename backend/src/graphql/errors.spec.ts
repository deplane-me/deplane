import { GraphQLError } from 'graphql';

import { forbidden } from '../errors.js';
import { formatError } from './errors.js';

describe('formatError', () => {
  it('answers FORBIDDEN with its sentence, apart from UNAUTHENTICATED', () => {
    const error = forbidden();
    const formatted = formatError(
      new GraphQLError(error.message, { path: ['setSpendCaps'] }).toJSON(),
      error,
    );
    expect(formatted).toEqual({
      message: 'Only this server’s admin can do this.',
      locations: undefined,
      path: ['setSpendCaps'],
      extensions: { code: 'FORBIDDEN' },
    });
  });

  it('keeps a FORBIDDEN’s own sentence', () => {
    const error = forbidden('This device is registered by another key.');
    const formatted = formatError({ message: error.message }, error);
    expect(formatted.extensions).toEqual({ code: 'FORBIDDEN' });
    expect(formatted.message).toBe('This device is registered by another key.');
  });
});
