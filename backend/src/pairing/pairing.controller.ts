import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiTooManyRequestsResponse } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { RedeemLimit } from '../invites/redeem-limit.js';
import { InviteRedeemer } from '../invites/redeem.service.js';
import { ServerInfoService } from '../server/server-info.service.js';
import { PairingAddress } from './address.service.js';
import { deviceNameOf, normaliseCode } from './code.js';
import { PairingService } from './pairing.service.js';

const PairRequestSchema = z
  .object({
    code: z.string().max(64).describe('The pairing code, as shown (K7QM-3XPD-9T4B) or typed'),
    deviceName: z
      .string()
      .max(200)
      .optional()
      .describe('What the phone calls itself; the key is named after it (60 characters)'),
    client: z
      .enum(['phone', 'browser'])
      .optional()
      .describe(
        'Who is redeeming: the phone app (the default), or a browser signing in to the web UI, whose key is named browser: … and isn’t counted as a phone',
      ),
  })
  .meta({ id: 'PairRequest' });

const PairedSchema = z
  .object({
    apiKey: z.string().describe('The phone’s own key (scope flights), shown this once'),
    keyId: z.uuid(),
    ticket: z.string().nullable().describe('The Iroh ticket; null with IROH=off'),
    url: z.string().nullable().describe('PUBLIC_URL; null when unset'),
    server: z
      .object({
        id: z.uuid().describe('Stable for this server’s database'),
        name: z.string(),
        platform: z.enum(['kubernetes', 'docker', 'macos', 'other']),
        build: z
          .string()
          .describe('The build: the image tag CI baked in (IMAGE), or unknown; for showing'),
        version: z.string().describe('Deprecated: `build` again, which iOS 1.0 can’t pair without'),
        apiVersion: z
          .int()
          .describe('The API this server speaks (docs/api-versioning.md); absent: API 0'),
        oldestApiVersion: z.int().describe('The oldest app API this server still answers'),
        release: z.string().describe('The release people see, from package.json: 0.1.0'),
        dataSources: z.array(z.enum(['LIVE', 'PREVIEW', 'MOCK'])),
        routes: z.array(
          z.object({
            kind: z.enum(['URL', 'IROH']),
            address: z.string().describe('An http(s) URL or an Iroh ticket'),
            label: z.string(),
          }),
        ),
      })
      .describe('This server, as GraphQL’s serverInfo answers (SERVERS-CONTRACT.md)')
      .meta({ id: 'ServerInfo' }),
    user: z
      .object({ id: z.uuid(), name: z.string(), role: z.enum(['MEMBER']) })
      .nullable()
      .optional()
      .describe(
        'An invite’s (or a flight share’s, or a member’s own device code’s): the member this phone is now. Null or absent for a pairing code: the owner’s phone',
      ),
    follow: z
      .object({
        flightId: z.string(),
        sharedBy: z.object({ id: z.uuid(), name: z.string() }),
      })
      .nullable()
      .optional()
      .describe(
        'A flight share’s: the flight the new member now follows (in friendsFlights), and who shared it',
      ),
    follows: z
      .array(
        z.object({
          flightId: z.string(),
          sharedBy: z.object({ id: z.uuid(), name: z.string() }),
        }),
      )
      .optional()
      .describe(
        'Added: every flight the new member now follows from the code (in friendsFlights): a flight share’s one (as `follow`), or those an owner’s invite shares too; empty for none. Absent for a pairing code',
      ),
  })
  .meta({ id: 'Paired' });

const PairErrorSchema = z
  .object({ error: z.enum(['INVALID_CODE', 'RATE_LIMITED']) })
  .meta({ id: 'PairError' });

type Paired = z.infer<typeof PairedSchema>;
type PairError = z.infer<typeof PairErrorSchema>;

/**
 * POST /api/pair (PAIRING-CONTRACT.md, "Redeem"): the one route without a
 * key, since the phone has none yet. A code that's wrong, expired or used
 * is the same 400, and after 10 failures in a minute every redeem is a 429
 * for a while.
 */
@Controller('pair')
export class PairingController {
  constructor(
    private readonly pairing: PairingService,
    private readonly server: ServerInfoService,
    private readonly invites: InviteRedeemer,
    private readonly limit: RedeemLimit,
    private readonly address: PairingAddress,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOkResponse({ description: 'Paired: the phone’s new key', standardSchema: PairedSchema })
  @ApiBadRequestResponse({
    description: 'INVALID_CODE: wrong, expired or already used',
    standardSchema: PairErrorSchema,
  })
  @ApiTooManyRequestsResponse({
    description: 'RATE_LIMITED: too many failed redeems in the last minute',
    standardSchema: PairErrorSchema,
  })
  async pair(
    @Body({ schema: PairRequestSchema }) body: z.infer<typeof PairRequestSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paired | PairError> {
    // Never cached: the answer holds a key.
    res.setHeader('Cache-Control', 'no-store');
    // An invite's code first (invites/): a new member, or another device of one.
    const code = normaliseCode(body.code);
    if (code !== null) {
      if (this.limit.limited(req.socket.remoteAddress ?? '')) {
        res.status(429);
        return { error: 'RATE_LIMITED' };
      }
      const invited = await this.invites.redeem(code, deviceNameOf(body.deviceName));
      if (invited !== undefined) {
        return {
          apiKey: invited.apiKey,
          keyId: invited.keyId,
          ticket: await this.address.ticket(),
          url: this.address.url(),
          server: await this.server.describe(),
          user: invited.user,
          follow: invited.follow,
          follows: invited.follows,
        };
      }
    }
    const result = await this.pairing.redeem(body);
    if (!result.ok) {
      res.status(result.error === 'RATE_LIMITED' ? 429 : 400);
      return { error: result.error };
    }
    return {
      apiKey: result.apiKey,
      keyId: result.keyId,
      ticket: result.ticket,
      url: result.url,
      // What it paired with, before its first GraphQL call.
      server: await this.server.describe(),
    };
  }
}
