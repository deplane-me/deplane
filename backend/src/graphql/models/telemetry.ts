import { Field, ObjectType } from '@nestjs/graphql';

// What this server sends to an OpenTelemetry backend (docs/telemetry.md), for
// Settings › Diagnostics. Read-only: the server's environment sets it.

@ObjectType({
  description:
    'Added: what this server sends to an OpenTelemetry backend (its OTEL_* environment, docs/telemetry.md). Off by default.',
})
export class Telemetry {
  @Field({ description: 'Whether anything is sent.' })
  enabled: boolean;

  @Field(() => String, {
    nullable: true,
    description:
      'Where traces go: the OTLP endpoint’s host and port (never its path or credentials), or `console`; null when they aren’t sent.',
  })
  traces: string | null;

  @Field(() => String, { nullable: true, description: 'Where logs go, as `traces` says it.' })
  logs: string | null;

  @Field(() => String, { nullable: true, description: 'Where metrics go, as `traces` says it.' })
  metrics: string | null;
}
