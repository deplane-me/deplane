import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import type { NextFunction, Request, Response } from 'express';
import type { GraphQLResolveInfo } from 'graphql';

import { PREVIEW, isPreview, type DataSource } from '../data-source.js';
import type { Env } from '../env.js';
import { previewRefusal } from '../errors.js';

// A Preview Server (PREVIEW_ONLY=on, env.ts): a deployment locked to made-up
// flights, for anyone to try. FlightAware is never constructed
// (providers/factories.ts), every request is answered in a preview data
// source (dataSourceUnderPreview; a sandbox of its own with X-Deplane-Device,
// sandbox.ts), and nothing that manages the server or lists what's on it is
// answered: only PREVIEW_SERVER_FIELDS, what a phone uses, are. Everything
// else, and every field added later until it's listed, is FORBIDDEN with
// `extensions.previewOnly` (PreviewServerGuard), and its REST admin routes a
// 403 (previewRoutes). test/preview-leak.e2e-spec.ts runs the whole schema.

/** What a refusal says, as the web UI and the app show it. */
export const PREVIEW_MESSAGE =
  'This is a Preview Server: real flights and settings are switched off.';

/** What a sandbox asking about another device is told. */
const OTHER_DEVICE = 'On a Preview Server a device can only use its own id (X-Deplane-Device).';

/** Whether this server is a Preview Server (PREVIEW_ONLY=on). */
export const isPreviewOnly = (config: ConfigService<Env, true>): boolean =>
  config.get('PREVIEW_ONLY', { infer: true }) === 'on';

/**
 * The data source a request is answered in: on a Preview Server, a preview data source
 * whatever X-Flights-Mode asked for (live and mock are the preview there, so an
 * app that doesn't know about Preview Servers still works); else the one asked.
 */
export const dataSourceUnderPreview = (previewOnly: boolean, asked: DataSource): DataSource =>
  previewOnly && !isPreview(asked) ? PREVIEW : asked;

/**
 * The root fields a Preview Server answers, as `Type.field`: a phone's
 * flights, searches, its own device, push registration and Live Activities,
 * and what the server is. Nothing that lists other people's devices, keys,
 * usage or the audit trail, nor changes the server. The mock's controls are
 * SANDBOX_FIELDS, below.
 */
const PREVIEW_SERVER_FIELDS: ReadonlySet<string> = new Set([
  'Query.myFlights',
  'Query.flight',
  'Query.flightsByNumber',
  'Query.flightsByRoute',
  'Query.airportConditions',
  'Query.pushStatus',
  'Query.pushRegistration',
  'Query.viewer',
  'Query.serverInfo',
  'Query.setupStatus',
  'Mutation.addFlight',
  'Mutation.removeFlight',
  'Mutation.setFlightForFriend',
  'Mutation.setLeaveBy',
  'Mutation.registerDevice',
  'Mutation.setDeviceNotify',
  'Mutation.removeDevice',
  'Mutation.registerLiveActivity',
  'Mutation.endLiveActivity',
  'Mutation.testNotification',
  'Mutation.sendTestNotification',
  'Mutation.reportClientEvents',
]);

/**
 * The root fields a Preview Server answers only in a sandbox
 * (X-Deplane-Device): the mock's controls, which there act on the caller's
 * own sandbox (controls.service.ts), its clock, a journey in it, its reset.
 * With no sandbox (the shared preview) they'd have nothing of the caller's to
 * act on: FORBIDDEN.
 */
const SANDBOX_FIELDS: ReadonlySet<string> = new Set([
  'Query.mockClock',
  'Query.mockScenarios',
  'Mutation.setMockClock',
  'Mutation.startMockJourney',
  'Mutation.resetMockWorld',
]);

/** Whether a Preview Server answers a root field, for a caller with a sandbox or none. */
export const answersOnPreview = (field: string, sandboxed: boolean): boolean =>
  PREVIEW_SERVER_FIELDS.has(field) || (sandboxed && SANDBOX_FIELDS.has(field));

/** The device id a field's arguments name: `deviceId`, or `input.deviceId`. */
function deviceArg(args: Record<string, unknown>): unknown {
  const input: unknown = args['input'];
  const nested =
    typeof input === 'object' && input !== null && 'deviceId' in input ? input.deviceId : undefined;
  return args['deviceId'] ?? nested;
}

/**
 * Global (graphql.module.ts), on every root field: off a Preview Server it
 * lets everything through. On one, a field not in PREVIEW_SERVER_FIELDS (nor,
 * from a sandbox, SANDBOX_FIELDS) is FORBIDDEN; and a sandboxed request (previewDevice) may name no device but
 * its own.
 */
@Injectable()
export class PreviewServerGuard implements CanActivate {
  private readonly previewOnly: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.previewOnly = isPreviewOnly(config);
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.previewOnly || context.getType<GqlContextType>() !== 'graphql') {
      return true;
    }
    const gql = GqlExecutionContext.create(context);
    const info = gql.getInfo<GraphQLResolveInfo>();
    const { previewDevice } = gql.getContext<{ previewDevice: string | null }>();
    if (!answersOnPreview(`${info.parentType.name}.${info.fieldName}`, previewDevice !== null)) {
      throw previewRefusal(PREVIEW_MESSAGE);
    }
    const named = deviceArg(gql.getArgs<Record<string, unknown>>());
    if (previewDevice !== null && named !== undefined && named !== previewDevice) {
      throw previewRefusal(OTHER_DEVICE);
    }
    return true;
  }
}

/**
 * The REST routes a Preview Server refuses, under /api: the template's key
 * routes (creating, listing, revoking API keys) and the AeroAPI mock's admin.
 * A 403 problem, `code` FORBIDDEN, `previewOnly` true.
 */
export const PREVIEW_REFUSED_ROUTES = ['/api/api-keys', '/api/aeroapi-mock'];

/** Express middleware for PREVIEW_REFUSED_ROUTES (app.setup.ts): a 403 on a Preview Server, else on. */
export const previewRoutes =
  (previewOnly: boolean) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    if (!previewOnly) {
      next();
      return;
    }
    res.status(403).type('application/problem+json').json({
      type: 'about:blank',
      title: 'Forbidden',
      status: 403,
      code: 'FORBIDDEN',
      previewOnly: true,
      detail: PREVIEW_MESSAGE,
    });
  };
