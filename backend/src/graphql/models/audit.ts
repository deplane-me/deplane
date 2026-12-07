import { Field, Float, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// The audit trail's types (added; not in the app's contract): what the
// backend knew, decided and sent about flights, for a reader after the fact
// (scripts/audit.ts), and what the phone reports it saw (AUDIT-CONTRACT.md).

export enum AuditSeverity {
  CERTAIN = 'CERTAIN',
  LOOK = 'LOOK',
}
registerEnumType(AuditSeverity, {
  name: 'AuditSeverity',
  description: 'CERTAIN: the trail shows something wrong. LOOK: odd, worth a person’s eye.',
});

@ObjectType({
  description: 'One thing that happened: a poll, a call, an ingest, a push decided or sent …',
})
export class AuditEvent {
  @Field(() => ID)
  id: string;

  @Field(() => Date)
  at: Date;

  @Field({ description: 'poll.started, provider.call, ingest, push.queued, apns.attempt …' })
  kind: string;

  @Field(() => ID, { nullable: true })
  flightId: string | null;

  @Field(() => ID, { nullable: true })
  legId: string | null;

  @Field(() => ID, { nullable: true })
  deviceId: string | null;

  @Field(() => ID, { description: 'Shared by a poll’s (or request’s) events.' })
  correlationId: string;

  @Field(() => String, {
    nullable: true,
    description: 'The OpenTelemetry trace, when tracing was on.',
  })
  traceId: string | null;

  @Field(() => ID, { nullable: true, description: 'The event that led to this one.' })
  causeId: string | null;

  @Field(() => ID, { nullable: true, description: 'provider_calls.id.' })
  callId: string | null;

  @Field(() => ID, { nullable: true, description: 'flight_observations.id.' })
  observationId: string | null;

  @Field(() => ID, { nullable: true, description: 'push_outbox.id.' })
  outboxId: string | null;

  @Field()
  summary: string;

  @Field({ description: 'The detail, as JSON text (raw provider bodies only when asked for).' })
  detail: string;
}

@ObjectType({ description: 'Something a check found in a timeline.' })
export class AuditFinding {
  @Field({ description: 'The check’s name (auditChecks says its rule).' })
  check: string;

  @Field(() => AuditSeverity)
  severity: AuditSeverity;

  @Field()
  message: string;

  @Field(() => [ID], { description: 'The events it’s about.' })
  eventIds: string[];
}

@ObjectType({
  description:
    'Added: one local day’s polls, pushes and the phone’s reports, from the audit trail.',
})
export class ActivityDay {
  @Field({ description: 'YYYY-MM-DD, in the zone asked for.' })
  date: string;

  @Field(() => Int, { description: 'Polls that finished, however they ended.' })
  polls: number;

  @Field(() => Int, {
    description: 'Polls refused before a call went out: the budget’s caps or the rate limit.',
  })
  pollsRefused: number;

  @Field(() => Int, { description: 'Polls that ended with an error.' })
  pollsFailed: number;

  @Field(() => Int, { description: 'Pushes APNs accepted.' })
  pushesSent: number;

  @Field(() => Int, {
    description: 'Pushes APNs turned down for good (failed, or the token dropped).',
  })
  pushesFailed: number;

  @Field(() => Int, { description: 'Everything the phone reported seeing (reportClientEvents).' })
  clientEvents: number;

  @Field(() => Int, { description: 'The phone’s app_opened reports among them.' })
  appOpens: number;
}

@ObjectType({ description: 'One of the checks run over a timeline, and its rule.' })
export class AuditCheck {
  @Field()
  name: string;

  @Field()
  rule: string;
}

@ObjectType()
export class AuditCount {
  @Field({ description: 'An event kind, or kind:outcome (poll.finished:ok, push.queued:alert …).' })
  name: string;

  @Field(() => Int)
  count: number;
}

@ObjectType({ description: 'A flight the timeline is about, and the zones its times are told in.' })
export class AuditFlight {
  @Field(() => ID)
  flightId: string;

  @Field(() => ID)
  legId: string;

  @Field(() => String, { nullable: true })
  originTimeZone: string | null;

  @Field(() => String, { nullable: true })
  destinationTimeZone: string | null;
}

@ObjectType({
  description: 'A flight’s, or a window’s, events in order, what the checks found, and counts.',
})
export class AuditTimeline {
  @Field()
  dataSource: string;

  @Field(() => Date, { nullable: true })
  since: Date | null;

  @Field(() => Date, { description: 'Where it ends: what the checks take as now.' })
  until: Date;

  @Field(() => [AuditFlight])
  flights: AuditFlight[];

  @Field(() => [AuditEvent])
  events: AuditEvent[];

  @Field(() => [AuditFinding])
  findings: AuditFinding[];

  @Field(() => [AuditCount])
  counts: AuditCount[];

  @Field(() => Float, { description: 'What the provider calls in it cost.' })
  spentUsd: number;

  @Field({ description: 'More events than the limit: the oldest are given.' })
  truncated: boolean;
}

@InputType({ description: 'One thing the phone saw (AUDIT-CONTRACT.md).' })
export class ClientEventInput {
  @Field(() => ID, {
    description: 'A UUID the app makes for the event: sending it again is a no-op.',
  })
  id: string;

  @Field({
    description:
      'push_received, push_opened, activity_started, activity_updated, … (AUDIT-CONTRACT.md).',
  })
  kind: string;

  @Field(() => Date, { description: 'When the phone saw it, by its clock.' })
  at: Date;

  @Field(() => ID, { nullable: true })
  flightId: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'UNNotificationRequest.identifier, as iOS gives it.',
  })
  notificationId: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'A Live Activity’s event: start, update, end.',
  })
  event: string | null;

  @Field(() => Float, {
    nullable: true,
    description: 'The content state’s observedAt (seconds) it shows.',
  })
  observedAt: number | null;

  @Field(() => String, {
    nullable: true,
    description: 'A token (hex); only its first 8 characters are kept.',
  })
  token: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'A permission or activity state, as iOS names it.',
  })
  state: string | null;

  @Field(() => String, { nullable: true })
  appVersion: string | null;

  @Field(() => String, { nullable: true })
  build: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Anything else, a JSON object of at most 2,000 characters.',
  })
  detail: string | null;
}

@ObjectType()
export class ClientEventRejection {
  @Field(() => Int, { description: 'Its place in the batch, from 0.' })
  index: number;

  @Field()
  reason: string;
}

@ObjectType({ description: 'What was kept of a batch of the phone’s events.' })
export class ClientEventsResult {
  @Field(() => Int, { description: 'Recorded, or already recorded under the same id.' })
  accepted: number;

  @Field(() => [ClientEventRejection])
  rejected: ClientEventRejection[];
}
