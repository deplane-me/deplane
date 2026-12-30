import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiTooManyRequestsResponse } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { RedeemLimit } from '../invites/redeem-limit.js';
import { InviteRedeemer } from '../invites/redeem.service.js';
import { ServerInfoService } from '../server/server-info.service.js';
import { PairingAddress } from './address.service.js';
import { deviceNameOf, normaliseCode } from './code.js';
import {
  type Paired,
  PairedSchema,
  type PairError,
  PairErrorSchema,
  type PairRequest,
  PairRequestSchema,
} from './paired.js';
import { PairingService } from './pairing.service.js';

/**
 * POST /api/pair (PAIRING-CONTRACT.md, "Redeem"): needs no key, since the
 * phone has none yet. A code that's wrong, expired or used is the same 400,
 * and after 10 failures in a minute every redeem is a 429 for a while.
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
    @Body({ schema: PairRequestSchema }) body: PairRequest,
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
