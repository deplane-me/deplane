import { parseArgs } from 'node:util';

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { EnvSchema } from '../env.js';
import { Refused, usersReport } from './admin.js';
import { type Change, UserAdmin } from './admin.service.js';

/** What `cli users` needs: the environment, the database, the trail. */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }), DatabaseModule],
  providers: [Clock, AuditTrail, UserAdmin],
})
class UsersCliModule {}

const USAGE = `Usage:
  cli users list                                   everyone: role, name, saved flights, live keys
  cli users make-owner <user> [--merge] [--yes]    make a member the owner, and the owner a member;
                                                   --merge folds the member into the owner instead:
                                                   their keys, saved and followed flights become the
                                                   owner's, then they're disabled
  cli users rename <user> <name> [--yes]           rename a user (the owner too)
  cli users disable <user> [--yes]                 refuse a member's keys (nothing is deleted)
  cli users enable <user> [--yes]                  let a disabled member's keys work again

  <user> is an id (or its first 8 characters, as list shows) or a name.
  Without --yes, a change is a dry run: it says what it would do and writes nothing.
  (docs/server.md, "Who owns this server")`;

/** A change for a person: what it did (or would), and the users before and after. */
function printed(change: Change): string {
  return [
    change.dryRun ? 'Dry run: nothing was changed. Run it again with --yes to do it.' : 'Done.',
    ...change.done.map((line) => `  ${line}`),
    '',
    'Before:',
    usersReport(change.before),
    '',
    change.dryRun ? 'After (with --yes):' : 'After:',
    usersReport(change.after),
  ].join('\n');
}

/**
 * `cli users list|make-owner|rename|disable|enable`, against DATABASE_URL
 * (admin.service.ts). Returns the exit status: 2 for a wrong command line, 1
 * for a change refused (no such user, or one it can't be done to).
 */
export async function runUsersCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      merge: { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
    },
  });
  const [verb, user, name] = positionals;
  const dryRun = !values.yes;
  const known =
    verb === 'list' ||
    (verb === 'rename' && user !== undefined && name !== undefined) ||
    ((verb === 'make-owner' || verb === 'disable' || verb === 'enable') && user !== undefined);
  if (!known) {
    console.error(USAGE);
    return 2;
  }
  const app = await NestFactory.createApplicationContext(UsersCliModule, {
    logger: ['error', 'warn'],
  });
  try {
    const admin = app.get(UserAdmin);
    if (verb === 'list') {
      console.log(usersReport(await admin.list()));
      return 0;
    }
    const who = user ?? '';
    const change =
      verb === 'make-owner'
        ? await admin.makeOwner(who, { merge: values.merge, dryRun })
        : verb === 'rename'
          ? await admin.rename(who, name ?? '', { dryRun })
          : await admin.setDisabled(who, verb === 'disable', { dryRun });
    console.log(printed(change));
    return 0;
  } catch (error) {
    if (error instanceof Refused) {
      console.error(error.message);
      return 1;
    }
    throw error;
  } finally {
    await app.close();
  }
}
