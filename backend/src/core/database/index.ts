import { Module } from '@nestjs/common';

import { Database } from './database.js';

export { Database, type Db } from './database.js';

// A module whose providers query the database imports this one, and injects
// Database. Nest makes one instance however many modules import it: one pool,
// one migration run.
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
