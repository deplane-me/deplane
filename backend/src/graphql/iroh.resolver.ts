import { Query, Resolver } from '@nestjs/graphql';

import { IrohService } from '../iroh/iroh.service.js';
import { IrohInfo } from './models/iroh.js';

/** Iroh (IROH-CONTRACT.md): whether it's on, behind the same API key as the rest. */
@Resolver()
export class IrohResolver {
  constructor(private readonly service: IrohService) {}

  @Query(() => IrohInfo, {
    description: 'Whether the backend answers over Iroh, its endpoint id and its connections now.',
  })
  iroh(): IrohInfo {
    return this.service.info();
  }
}
