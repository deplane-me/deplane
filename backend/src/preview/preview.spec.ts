/* oxlint-disable typescript/no-unsafe-type-assertion -- stand-ins with only what the guard and middleware use */
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import type { Env } from '../env.js';
import {
  PREVIEW_MESSAGE,
  PreviewServerGuard,
  previewRoutes,
  dataSourceUnderPreview,
} from './preview.js';

const config = (env: Partial<Env>) => new ConfigService<Env, true>(env);
const DEVICE = '14379373bafb116ad14b757a3cd2bdc9';

/** A root field's call as Nest hands a guard one: `Type.field`, its arguments, the request's sandbox. */
function call(
  field: string,
  args: Record<string, unknown> = {},
  previewDevice: string | null = null,
  type = 'graphql',
): ExecutionContext {
  const [parent, fieldName] = field.split('.');
  const all = [undefined, args, { previewDevice }, { parentType: { name: parent }, fieldName }];
  return {
    getType: () => type,
    getArgs: () => all,
    getArgByIndex: (index: number) => all[index],
    getClass: () => Object,
    getHandler: () => call,
  } as unknown as ExecutionContext;
}

/** What `run` threw, as a client is told it: its code, previewOnly and message. */
function refusalOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    const { code, previewOnly, message } = error as {
      code: string;
      previewOnly?: boolean;
      message: string;
    };
    return { code, previewOnly, message };
  }
  return 'let through';
}

const refused = (message: string) => ({ code: 'FORBIDDEN', previewOnly: true, message });
const OTHER = 'On a Preview Server a device can only use its own id (X-Deplane-Device).';

describe('a Preview Server', () => {
  it('answers every data source as the preview, a per-device preview data source as itself', () => {
    expect(dataSourceUnderPreview(true, 'live')).toBe('preview');
    expect(dataSourceUnderPreview(true, 'mock')).toBe('preview');
    expect(dataSourceUnderPreview(true, 'preview')).toBe('preview');
    expect(dataSourceUnderPreview(true, 'preview:3f2a')).toBe('preview:3f2a');
    expect(dataSourceUnderPreview(false, 'live')).toBe('live');
    expect(dataSourceUnderPreview(false, 'mock')).toBe('mock');
  });

  it('answers only a phone’s fields, the rest FORBIDDEN; everything elsewhere', () => {
    const on = new PreviewServerGuard(config({ PREVIEW_ONLY: 'on' }));
    const off = new PreviewServerGuard(config({ PREVIEW_ONLY: 'off' }));
    expect(on.canActivate(call('Query.myFlights'))).toBe(true);
    expect(on.canActivate(call('Mutation.addFlight', { id: 'x' }))).toBe(true);
    expect(refusalOf(() => on.canActivate(call('Query.pairedDevices')))).toEqual(
      refused(PREVIEW_MESSAGE),
    );
    expect(refusalOf(() => on.canActivate(call('Mutation.setSpendCaps')))).toEqual(
      refused(PREVIEW_MESSAGE),
    );
    expect(off.canActivate(call('Query.pairedDevices'))).toBe(true);
    // REST routes aren't its: previewRoutes and Access have those.
    expect(on.canActivate(call('Query.pairedDevices', {}, null, 'http'))).toBe(true);
  });

  it('lets a sandbox name its own device only', () => {
    const on = new PreviewServerGuard(config({ PREVIEW_ONLY: 'on' }));
    const own = { deviceId: DEVICE };
    expect(on.canActivate(call('Query.pushStatus', own, DEVICE))).toBe(true);
    expect(on.canActivate(call('Mutation.registerDevice', { input: own }, DEVICE))).toBe(true);
    expect(
      refusalOf(() => on.canActivate(call('Query.pushStatus', { deviceId: 'b' }, DEVICE))),
    ).toEqual(refused(OTHER));
    expect(
      refusalOf(() =>
        on.canActivate(call('Mutation.registerDevice', { input: { deviceId: 'b' } }, DEVICE)),
      ),
    ).toEqual(refused(OTHER));
    // The shared preview's callers (no header) aren't held to one.
    expect(on.canActivate(call('Query.pushStatus', { deviceId: 'b' }))).toBe(true);
  });

  it('answers a refused REST route with a 403 problem, and lets it through elsewhere', () => {
    const sent: unknown[] = [];
    interface Fake {
      status: (code: number) => Fake;
      type: (type: string) => Fake;
      json: (body: unknown) => void;
    }
    const res: Fake = {
      status: vi.fn<(code: number) => Fake>(() => res),
      type: vi.fn<(type: string) => Fake>(() => res),
      json: (body) => {
        sent.push(body);
      },
    };
    const next = vi.fn<() => void>();
    const req = {} as Request;
    const response = res as unknown as Response;
    previewRoutes(false)(req, response, next);
    expect(next).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
    previewRoutes(true)(req, response, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(sent).toEqual([
      expect.objectContaining({ code: 'FORBIDDEN', previewOnly: true, detail: PREVIEW_MESSAGE }),
    ]);
  });
});
