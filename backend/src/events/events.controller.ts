import { BadRequestException, Controller, Get, Req, Res } from '@nestjs/common';
import { ApiHeader, ApiOkResponse, ApiProduces, ApiQuery } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { Access } from '../access/access.js';
import { callerOf, FlightsAccess } from '../access/guard.js';
import { MODE_HEADER, dataSourceFrom } from '../data-source.js';
import { DEVICE_HEADER } from '../preview/sandbox.js';
import { ChangeFeed } from './change-feed.js';
import { serveStream } from './stream.js';

/**
 * GET /api/events: Server-Sent Events saying when something a client shows
 * has changed, so it reads it again instead of polling or a Refresh button.
 * `event: changed` with `{"topics":["flights","usage","audit"]}` (what
 * changed: change-feed.ts's Topic), once per burst; a `: heartbeat` comment
 * every 15 s. A key with the flights scope, or none with OPEN_ACCESS=on (or
 * X-Deplane-Device on a Preview Server: its sandbox's stream), as GraphQL; X-Flights-Mode picks the data source, as there, or `?mode=` for a
 * browser's EventSource, which can't send headers. The event names no data:
 * the client re-reads it.
 */
@Controller('events')
export class EventsController {
  constructor(
    private readonly feed: ChangeFeed,
    private readonly access: Access,
  ) {}

  @Get()
  @FlightsAccess()
  @ApiProduces('text/event-stream')
  @ApiHeader({
    name: MODE_HEADER,
    required: false,
    description: '`preview`, `mock`, or `live` (the default)',
  })
  @ApiHeader({
    name: DEVICE_HEADER,
    required: false,
    description:
      'On a Preview Server: the app’s device id for this server (32 lowercase hex characters), for its own sandbox’s stream, with no key',
  })
  @ApiQuery({
    name: 'mode',
    required: false,
    enum: ['live', 'preview', 'mock'],
    description:
      'The data source, as X-Flights-Mode, for a client that cannot send headers (EventSource)',
  })
  @ApiOkResponse({
    schema: { type: 'string' },
    description:
      'A text/event-stream: `event: changed` with data `{"topics":[…]}` (flights, usage, phones, iroh, audit) after each burst of changes, and a `: heartbeat` comment every 15 s',
  })
  events(@Req() req: Request, @Res() res: Response): void {
    const caller = callerOf(req);
    // On a Preview Server, the preview's (or the device's sandbox's), as GraphQL answers there;
    // the caller's own flights' changes, and a member's nothing else (docs/api.md, "Users").
    serveStream(
      res,
      this.feed,
      this.access.dataSourceFor(caller, () => dataSourceOf(req)),
      { userId: caller.userId, member: caller.role === 'member' },
    );
  }
}

/** The data source X-Flights-Mode (else `?mode=`) names, or a 400 saying what it can be. */
function dataSourceOf(req: Request) {
  const query = req.query['mode'];
  try {
    return dataSourceFrom(
      req.headers[MODE_HEADER] ?? (typeof query === 'string' ? query : undefined),
    );
  } catch (error) {
    throw new BadRequestException(error instanceof Error ? error.message : String(error));
  }
}
