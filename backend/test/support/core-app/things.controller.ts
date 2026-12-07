import { Body, Controller, Get, Post } from '@nestjs/common';
import { z } from 'zod';

import { ApiKeyAuth } from './keys.js';

const ThingSchema = z.object({ name: z.string().min(1) });

@Controller('things')
export class ThingsController {
  @Get()
  list(): string[] {
    return ['one'];
  }

  @Post()
  @ApiKeyAuth('things:write')
  create(@Body({ schema: ThingSchema }) body: z.infer<typeof ThingSchema>): { name: string } {
    return { name: body.name };
  }

  @Get('broken')
  broken(): never {
    throw new Error('the database is on fire');
  }
}
