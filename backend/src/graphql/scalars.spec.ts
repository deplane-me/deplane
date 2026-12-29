import { HttpException, Logger } from '@nestjs/common';
import { GraphQLError, Kind } from 'graphql';

import { FlightsError } from '../errors.js';
import { formatError } from './errors.js';
import { DateTimeScalar, LocalDateScalar } from './scalars.js';

describe('the DateTime scalar', () => {
  it('writes an instant to the second, in UTC', () => {
    expect(DateTimeScalar.serialize(new Date('2026-11-28T03:10:00.250Z'))).toBe(
      '2026-11-28T03:10:00Z',
    );
    expect(() => DateTimeScalar.serialize('2026-11-28')).toThrow(TypeError);
  });

  it('reads an ISO instant, and turns away anything else', () => {
    expect(DateTimeScalar.parseValue('2026-11-28T03:10:00Z')).toEqual(
      new Date('2026-11-28T03:10:00Z'),
    );
    expect(() => DateTimeScalar.parseValue('soon')).toThrow('ISO 8601');
    expect(
      DateTimeScalar.parseLiteral({ kind: Kind.STRING, value: '2026-11-28T03:10:00Z' }),
    ).toEqual(new Date('2026-11-28T03:10:00Z'));
    expect(() => DateTimeScalar.parseLiteral({ kind: Kind.INT, value: '3' })).toThrow('ISO 8601');
  });

  it('reads a variable in seconds since 1970, as iOS 1.0 sends observedAt', () => {
    expect(DateTimeScalar.parseValue(1_795_835_400)).toEqual(new Date(1_795_835_400_000));
    expect(() => DateTimeScalar.parseValue(Number.NaN)).toThrow('ISO 8601');
    expect(() => DateTimeScalar.parseValue(1e300)).toThrow('ISO 8601');
  });
});

describe('the LocalDate scalar', () => {
  it('takes a real calendar date only', () => {
    expect(LocalDateScalar.parseValue('2026-11-27')).toBe('2026-11-27');
    expect(LocalDateScalar.serialize('2026-11-27')).toBe('2026-11-27');
    expect(() => LocalDateScalar.parseValue('2026-02-30')).toThrow('calendar date');
    expect(() => LocalDateScalar.parseLiteral({ kind: Kind.INT, value: '20261127' })).toThrow(
      'calendar date',
    );
  });
});

/** What Apollo hands formatError: the error as it would send it. */
const formatted = (message: string, code?: string) => ({
  message,
  extensions: code === undefined ? {} : { code },
  path: ['flight'],
});

describe('formatError', () => {
  it('gives our errors their code and sentence', () => {
    const error = new GraphQLError('x', {
      path: ['flight'],
      originalError: new FlightsError('NOT_FOUND', 'There’s no flight X.'),
    });
    expect(formatError(formatted('There’s no flight X.'), error)).toEqual({
      message: 'There’s no flight X.',
      locations: undefined,
      path: ['flight'],
      extensions: { code: 'NOT_FOUND' },
    });
  });

  it('calls a request rate limit RATE_LIMITED', () => {
    const error = new GraphQLError('x', {
      path: ['flight'],
      originalError: new HttpException('Too Many', 429),
    });
    expect(formatError(formatted('ThrottlerException'), error)).toMatchObject({
      message: 'Too many requests. Try again in a minute.',
      extensions: { code: 'RATE_LIMITED' },
    });
  });

  it('calls the client’s GraphQL mistakes BAD_INPUT', () => {
    expect(
      formatError(formatted('Cannot query field', 'GRAPHQL_VALIDATION_FAILED'), new Error('x'))
        .extensions,
    ).toEqual({ code: 'BAD_INPUT' });
  });

  it('answers anything unexpected without its details', () => {
    const error = new GraphQLError('x', {
      path: ['flight'],
      originalError: new Error('password is hunter2'),
    });
    // (It's logged, with its stack, for whoever reads the logs.)
    vi.spyOn(Logger.prototype, 'error').mockImplementation(vi.fn<() => void>());
    expect(formatError(formatted('password is hunter2'), error)).toEqual({
      message: 'Something went wrong on the server.',
      locations: undefined,
      path: ['flight'],
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
  });
});
