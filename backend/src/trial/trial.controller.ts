import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { PairingAddress } from '../pairing/address.service.js';
import { deviceNameOf } from '../pairing/code.js';
import { type Paired, PairedSchema } from '../pairing/paired.js';
import { ServerInfoService } from '../server/server-info.service.js';
import {
  type StartTrial,
  StartTrialSchema,
  type Trial,
  type TrialError,
  TrialErrorSchema,
  TrialSchema,
} from './answers.js';
import { TrialServerGuard } from './trial-server.guard.js';
import { Trials } from './trials.service.js';

const NOT_A_TRIAL_SERVER = {
  description: 'Not a trial server (TRIAL=off, the default), or asked over Iroh',
};

/**
 * GET and POST /api/trial (docs/server.md, TRIAL), with no key: whether
 * anyone may try real flights here, and starting to. Without TRIAL=on, and
 * over Iroh, there's no such route (trial-server.guard.ts).
 */
@Controller('trial')
@UseGuards(TrialServerGuard)
export class TrialController {
  constructor(
    private readonly trials: Trials,
    private readonly server: ServerInfoService,
    private readonly address: PairingAddress,
  ) {}

  @Get()
  @ApiOkResponse({
    description: 'Whether a trial may start, and what it has',
    standardSchema: TrialSchema,
  })
  @ApiNotFoundResponse(NOT_A_TRIAL_SERVER)
  async trial(@Res({ passthrough: true }) res: Response): Promise<Trial> {
    const open = await this.trials.open();
    res.setHeader('Cache-Control', 'public, max-age=60');
    return { open, flights: this.trials.flights };
  }

  @Post()
  @HttpCode(200)
  @ApiOkResponse({
    description: 'Started: the phone’s own key, as an invite’s (ticket null, no follow)',
    standardSchema: PairedSchema,
  })
  @ApiConflictResponse({
    description: 'TRIAL_FULL: no new trials, or no budget left this month',
    standardSchema: TrialErrorSchema,
  })
  @ApiTooManyRequestsResponse({
    description: 'RATE_LIMITED: too many new trials from this address, or from everyone, in a day',
    standardSchema: TrialErrorSchema,
  })
  @ApiNotFoundResponse(NOT_A_TRIAL_SERVER)
  async start(
    @Body({ schema: StartTrialSchema }) body: StartTrial,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paired | TrialError> {
    // Never cached: the answer holds a key.
    res.setHeader('Cache-Control', 'no-store');
    const started = await this.trials.start(req, deviceNameOf(body.deviceName));
    if (typeof started === 'string') {
      res.status(started === 'TRIAL_FULL' ? 409 : 429);
      return { error: started };
    }
    return {
      apiKey: started.key,
      keyId: started.keyId,
      ticket: null,
      url: this.address.url(),
      server: await this.server.describe(),
      user: started.user,
    };
  }
}
