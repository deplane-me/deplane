// The errors the API answers with, as CONTRACT.md lists their codes. The
// message is a plain sentence the app shows as it is. Thrown anywhere; the
// GraphQL layer (graphql/errors.ts) turns them into `extensions.code`.
export type ErrorCode =
  | 'NOT_FOUND'
  | 'BAD_INPUT'
  | 'BUDGET_EXHAUSTED'
  | 'RATE_LIMITED'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNAUTHENTICATED'
  /**
   * The caller is known but may not do this (a 403, where UNAUTHENTICATED is
   * a 401): another key's device, or, on a server with several users, what
   * only its admin may do (viewer.canManageServer). Answered beside the
   * request's other fields, not as an HTTP status.
   */
  | 'FORBIDDEN'
  /** A trial's (src/trial/): every flight it may add is used; or the month has no budget for another. */
  | 'FLIGHT_LIMIT'
  | 'TRIAL_FULL'
  /**
   * A Preview Server's refusal before sandboxes: in the contract still, no
   * longer sent. A Preview Server now answers FORBIDDEN with
   * `extensions.previewOnly` (previewRefusal below).
   */
  | 'PREVIEW_ONLY';

export class FlightsError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    /**
     * When it's worth asking again, if known: the hourly and daily caps say
     * when they'll have room (the poller puts a flight off by it). Not sent
     * to the app.
     */
    readonly retryInMs?: number,
  ) {
    super(message);
    this.name = 'FlightsError';
  }
}

export const badInput = (message: string): FlightsError => new FlightsError('BAD_INPUT', message);
export const notFound = (message: string): FlightsError => new FlightsError('NOT_FOUND', message);
/** FORBIDDEN, by default for what only the server's admin may do (docs/api.md, "Who's asking"). */
export const forbidden = (message = 'Only this server’s admin can do this.'): FlightsError =>
  new FlightsError('FORBIDDEN', message);

/**
 * FORBIDDEN on a Preview Server (preview/preview.ts): what manages the
 * server, or another device's. GraphQL adds `extensions.previewOnly: true`
 * (graphql/errors.ts), so a client can tell it from an admin's refusal.
 */
export const previewRefusal = (message: string): FlightsError =>
  Object.assign(new FlightsError('FORBIDDEN', message), { previewOnly: true });

/** Whether an error is a Preview Server's refusal (previewRefusal). */
export const isPreviewRefusal = (error: unknown): boolean =>
  error instanceof FlightsError && 'previewOnly' in error && error.previewOnly === true;

/** Whether an error is the provider saying no for now: answered with stored data instead. */
export const isProviderRefusal = (error: unknown): boolean =>
  error instanceof FlightsError &&
  ['BUDGET_EXHAUSTED', 'RATE_LIMITED', 'PROVIDER_UNAVAILABLE'].includes(error.code);

/** A provider's HTTP failure (status null: no answer), for the ledger to record and turn into one of ours. */
export interface ProviderFailure extends Error {
  status: number | null;
}

export const providerFailure = (status: number | null, message: string): ProviderFailure =>
  Object.assign(new Error(message), { name: 'ProviderFailure', status });

export const isProviderFailure = (error: unknown): error is ProviderFailure =>
  error instanceof Error && error.name === 'ProviderFailure' && 'status' in error;
