import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { ApiKeyAuth } from '../api-keys/api-key.js';
import { OwnerKeyGuard } from '../users/owner-key.guard.js';
import { BadRequest, type NewFlight } from './flights.js';
import { MockService } from './mock.service.js';
import { SCENARIOS } from './scenarios.js';

// /api/aeroapi-mock: the mock's own HTTP surface, for tests and a person
// looking (README.md beside this): AeroAPI as the mock answers it under
// /aeroapi/…, and the admin API, which makes flights and announcements,
// injects faults and shows what was served. Any flights key of the owner's
// works (a member's is a 403: users/member-guard.ts). Left out
// of openapi.json: it's a test tool, not the app's API. X-Mock-Now sets the
// time a request is answered at; the backend's clock otherwise. The admin
// bodies are parsed by the service (admin.ts).

/** Runs an admin call, turning the mock's BadRequest into a 400. */
async function guarded<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BadRequest) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
}

@ApiExcludeController()
// Guards run in the order they're listed, bottom up: the key's, then the owner's.
@UseGuards(OwnerKeyGuard)
@ApiKeyAuth('flights')
@Controller('aeroapi-mock')
export class MockController {
  constructor(private readonly mock: MockService) {}

  private now(header: string | undefined): number {
    return this.mock.nowFrom(header);
  }

  /** AeroAPI, as the backend's mock data source gets it: the same answer, over HTTP. */
  @Get('aeroapi/*path')
  async aeroapi(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
    @Headers('x-mock-now') now: string | undefined,
  ): Promise<void> {
    const path = req.path.slice(req.path.indexOf('/aeroapi/') + '/aeroapi'.length);
    const result = await guarded(() =>
      this.mock.aeroapi(path, query, req.header('x-apikey') ?? 'bearer', this.now(now)),
    );
    res.status(result.status).json(result.body);
  }

  @Get('health')
  health(@Headers('x-mock-now') now: string | undefined) {
    return guarded(() => this.mock.health(this.now(now)));
  }

  @Post('reset')
  @HttpCode(200)
  async reset() {
    await this.mock.reset();
    return { ok: true };
  }

  @Get('scenarios')
  scenarios() {
    return SCENARIOS;
  }

  @Get('flights')
  day(@Query('on') on: string | undefined, @Headers('x-mock-now') now: string | undefined) {
    return guarded(() => this.mock.day(on, this.now(now)));
  }

  @Post('flights')
  create(@Body() body: NewFlight, @Headers('x-mock-now') now: string | undefined) {
    return guarded(() => this.mock.create(body, this.now(now)));
  }

  @Get('flights/:id')
  async view(@Param('id') id: string, @Headers('x-mock-now') now: string | undefined) {
    const view = await guarded(() => this.mock.view(id, this.now(now)));
    if (view === null) {
      throw new NotFoundException(`No flight ${id}`);
    }
    return view;
  }

  @Post('flights/:id/events')
  async announce(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-mock-now') now: string | undefined,
  ) {
    const result = await guarded(() => this.mock.announce(id, body, this.now(now)));
    if (result === null) {
      throw new NotFoundException(`No flight ${id}`);
    }
    if (typeof result === 'string') {
      throw new ConflictException(result);
    }
    return result;
  }

  @Get('transitions')
  transitions(@Query('bad') bad: string | undefined) {
    return this.mock.transitions(bad !== undefined);
  }

  @Post('airports/:code/delays')
  async delays(@Param('code') code: string, @Body() body: unknown) {
    await guarded(() => this.mock.addDelay(code, body));
    return { ok: true };
  }

  @Post('faults')
  async faults(@Body() body: unknown) {
    await this.mock.addFault(body);
    return { ok: true };
  }

  @Get('requests')
  requests(@Query('limit') limit: string | undefined) {
    return this.mock.requests(Number(limit ?? 100));
  }
}
