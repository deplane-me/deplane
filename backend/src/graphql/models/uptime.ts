import { Field, Float, Int, ObjectType } from '@nestjs/graphql';

// serverInfo.uptime (added): the server's own record of when it was up
// (uptime/uptime.ts, docs/server.md "Uptime").

@ObjectType({ description: 'Added: a day of the server’s uptime, in the zone asked for.' })
export class UptimeDay {
  @Field({ description: 'The local date, YYYY-MM-DD, in the summary’s timeZone.' })
  date: string;

  @Field(() => Int, {
    description:
      'Minutes the server noted it was running (a heartbeat). Today’s so far; 0 before recordingSince.',
  })
  upMinutes: number;

  @Field(() => Int, {
    description:
      'Minutes with no heartbeat between two it noted: it was down (off, crashed, or its database away). 0 before recordingSince.',
  })
  downMinutes: number;
}

@ObjectType({
  description:
    'Added: a time the server was down: a minute or more with no heartbeat, between two minutes it noted. A restart back within the minute isn’t one.',
})
export class UptimeDowntime {
  @Field(() => Date, { description: 'The first minute with no heartbeat.' })
  from: Date;

  @Field(() => Date, { description: 'When it was back: the first minute it noted again.' })
  to: Date;

  @Field(() => Int, { description: 'Whole minutes down, from `from` to `to`.' })
  minutes: number;
}

@ObjectType({
  description:
    'Added: the server’s uptime over the last 30 days, today among them, from its own heartbeat: every minute it runs it notes so, whether or not anyone is looking. The server’s own record, kept on it.',
})
export class ServerUptime {
  @Field({ description: 'The IANA zone the days are in (the timeZone asked for; UTC by default).' })
  timeZone: string;

  @Field(() => Date, { description: 'When the server came up this time.' })
  since: Date;

  @Field(() => Date, {
    description:
      'The first minute it has a record of. A server newer than 30 days (or one updated to a version that records uptime) has days before it with nothing recorded, neither up nor down.',
  })
  recordingSince: Date;

  @Field(() => Float, {
    nullable: true,
    description:
      'Up minutes over up and down minutes in the 30 days, 0 to 100, unrounded; null with nothing recorded.',
  })
  percent: number | null;

  @Field(() => Int, { description: 'Up minutes in the 30 days.' })
  upMinutes: number;

  @Field(() => Int, { description: 'Down minutes in the 30 days.' })
  downMinutes: number;

  @Field(() => Int, {
    description: 'How many times it was down in the 30 days (downtimes’ count).',
  })
  downtimeCount: number;

  @Field(() => [UptimeDay], { description: 'The 30 days, oldest first, today last.' })
  days: UptimeDay[];

  @Field(() => [UptimeDowntime], {
    description:
      'The latest 20 times it was down in the 30 days, newest first (downtimeCount counts them all).',
  })
  downtimes: UptimeDowntime[];
}
