import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../../../src/core/database/index.js';
import { Logging } from '../../../src/core/logging.js';
import { ApiKeysModule, EnvSchema } from './keys.js';
import { ThingsController } from './things.controller.js';

// A small app made on src/core/ alone, as the app is: CoreEnvSchema extended,
// logging, the database, and API keys with a scope of its own.
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }),
    Logging,
    DatabaseModule,
    ApiKeysModule,
  ],
  controllers: [ThingsController],
})
export class CoreAppModule {}
