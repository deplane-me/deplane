import { Field, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// Whether a newer release of the server is out (updates/update-check.ts):
// serverInfo.updates, for the web UI's Settings › Server, and an app.

export enum UpdateStatusEnum {
  OFF = 'OFF',
  CHECKING = 'CHECKING',
  UP_TO_DATE = 'UP_TO_DATE',
  AVAILABLE = 'AVAILABLE',
  AHEAD = 'AHEAD',
  UNKNOWN = 'UNKNOWN',
}
registerEnumType(UpdateStatusEnum, {
  name: 'UpdateStatus',
  description:
    'Added: this server’s release against the latest on GitHub. OFF (UPDATE_CHECK=off), CHECKING (no check has finished since the start), UP_TO_DATE, AVAILABLE (a newer release is out: latest), AHEAD (newer than the latest release, such as a build of main) or UNKNOWN (no check has worked yet, no release is out, or this server’s release can’t be read: problem says which). A client treats a value it doesn’t know as UNKNOWN.',
});

@ObjectType({ description: 'Added: a release of the server on GitHub.' })
export class ServerRelease {
  @Field({ description: 'Its version, X.Y.Z (the tag without its v).' })
  version: string;

  @Field({ description: 'Its page on GitHub, with what changed and how to upgrade.' })
  url: string;

  @Field(() => Date, { nullable: true, description: 'When it was published.' })
  publishedAt: Date | null;
}

@ObjectType({
  description:
    'Added: whether a newer release of the server is out. The server asks GitHub itself, every 6 hours, and only says: it never updates itself (docs/server.md, “Upgrading”).',
})
export class ServerUpdates {
  @Field(() => UpdateStatusEnum)
  status: UpdateStatusEnum;

  @Field({
    description: 'This server’s release, as serverInfo.release: “0.1.0”, or “0.1.1-dev” from main.',
  })
  current: string;

  @Field(() => ServerRelease, {
    nullable: true,
    description:
      'The newest release on GitHub, from the last check that worked; null before one has, or with none out.',
  })
  latest: ServerRelease | null;

  @Field(() => Int, {
    nullable: true,
    description:
      'How many releases (vX.Y.Z on GitHub, never merges to main) are newer than this server’s: 0 when UP_TO_DATE or AHEAD, 2 when two have come out since. Null when not known (OFF, CHECKING, UNKNOWN).',
  })
  releasesBehind: number | null;

  @Field(() => Date, { nullable: true, description: 'When a check last worked.' })
  checkedAt: Date | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Why the status is UNKNOWN, or why the last check failed while an older answer stands (GitHub offline or rate-limited), in words.',
  })
  problem: string | null;
}
