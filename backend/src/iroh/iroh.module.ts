import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { IrohIdentity } from './identity.service.js';
import { IrohService } from './iroh.service.js';
import { IrohBinder } from './native.js';

/** The app over Iroh, with IROH=on (iroh.service.ts), and its identity. */
@Module({
  imports: [DatabaseModule],
  providers: [IrohIdentity, IrohBinder, IrohService],
  exports: [IrohIdentity, IrohService],
})
export class IrohModule {}
