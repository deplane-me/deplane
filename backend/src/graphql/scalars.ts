import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';

import { isLocalDate, isoSeconds } from '../time.js';

const invalid = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_INPUT' } });

export const DateTimeScalar = new GraphQLScalarType<Date, string>({
  name: 'DateTime',
  description: 'An instant, ISO 8601 in UTC: 2026-11-28T03:10:00Z',
  serialize(value) {
    if (!(value instanceof Date)) {
      throw new TypeError('DateTime serializes Dates only');
    }
    return isoSeconds(value);
  },
  parseValue(value) {
    // iOS 1.0 sends reportClientEvents' observedAt as whole seconds since 1970.
    if (typeof value === 'number' && !Number.isNaN(new Date(value * 1000).getTime())) {
      return new Date(value * 1000);
    }
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
      throw invalid('A DateTime is an ISO 8601 instant: 2026-11-28T03:10:00Z');
    }
    return new Date(value);
  },
  parseLiteral(ast) {
    if (ast.kind !== Kind.STRING || Number.isNaN(Date.parse(ast.value))) {
      throw invalid('A DateTime is an ISO 8601 instant: 2026-11-28T03:10:00Z');
    }
    return new Date(ast.value);
  },
});

const localDate = (value: unknown): string => {
  if (typeof value !== 'string' || !isLocalDate(value)) {
    throw invalid('A LocalDate is a calendar date: 2026-11-27');
  }
  return value;
};

/**
 * What a field or argument names to be a LocalDate (`() => LocalDate`); the
 * module maps it, and Date, to these scalars (scalarsMap).
 */
export class LocalDate {}

export const LocalDateScalar = new GraphQLScalarType<string, string>({
  name: 'LocalDate',
  description: 'A calendar date where the flight leaves: 2026-11-27',
  serialize: localDate,
  parseValue: localDate,
  parseLiteral(ast) {
    return localDate(ast.kind === Kind.STRING ? ast.value : undefined);
  },
});
