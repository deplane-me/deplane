import { z } from 'zod';

import { stateFrom } from '../../push/activity.js';
import { minutes } from '../../time.js';
import {
  AttemptDetail,
  byId,
  type Check,
  finding,
  type Finding,
  ofKind,
  parse,
  QueuedDetail,
  type TrailEvent,
} from './shared.js';

// Whether what APNs took reached the phone, from what the phone reports it
// saw (reportClientEvents: AUDIT-CONTRACT.md).

const ClientDetail = z.looseObject({
  notificationId: z.string().nullable().optional(),
  observedAt: z.number().nullable().optional(),
});

const SEEN = new Set(['client.push_received', 'client.activity_updated']);

/** Whether a client event is the phone seeing this sent push. */
function sees(
  seen: TrailEvent,
  sent: TrailEvent,
  pushed: { push: string; apnsId?: string; observedAt?: number },
) {
  const client = parse(ClientDetail, seen);
  if (seen.deviceId !== sent.deviceId || client === undefined) {
    return false;
  }
  // iOS's notification identifier is the apns-id only when no collapse id was sent.
  if (typeof client.notificationId === 'string' && client.notificationId === pushed.apnsId) {
    return true;
  }
  if (pushed.push === 'alert') {
    const near = Math.abs(seen.at.getTime() - sent.at.getTime()) <= minutes(2);
    return seen.kind === 'client.push_received' && seen.flightId === sent.flightId && near;
  }
  return (
    seen.kind === 'client.activity_updated' &&
    seen.flightId === sent.flightId &&
    client.observedAt === pushed.observedAt
  );
}

export const phoneSaw: Check = {
  name: 'phone-saw',
  rule: 'When a phone reports what it receives (it sent client events in this timeline), each alert and Live Activity update APNs took for it shows up within 10 minutes: by its apns-id when the phone’s notification id is one, else an alert by its flight within 2 minutes, an update by its content state’s observedAt. One never seen is worth a look, as is an alert the phone saw that the trail never sent.',
  run(events, context) {
    const reporting = new Set(
      events.filter((each) => each.kind.startsWith('client.')).map((each) => each.deviceId),
    );
    const seen = events.filter((each) => SEEN.has(each.kind));
    const index = byId(events);
    const matched = new Set<number>();
    const out: Finding[] = [];
    for (const sent of ofKind(events, 'apns.attempt').filter((each) =>
      reporting.has(each.deviceId),
    )) {
      const attempt = parse(AttemptDetail, sent);
      const queued = sent.causeId === null ? undefined : index.get(sent.causeId);
      const content = parse(QueuedDetail, queued)?.payload.aps['content-state'];
      const pushed = {
        push: attempt?.push ?? '',
        apnsId: attempt?.apnsId,
        observedAt: stateFrom(content)?.observedAt,
      };
      if (attempt?.result !== 'sent' || !['alert', 'update'].includes(pushed.push)) {
        continue;
      }
      const match = seen.find((each) => !matched.has(each.id) && sees(each, sent, pushed));
      if (match !== undefined) {
        matched.add(match.id);
      } else if (context.until.getTime() - sent.at.getTime() > minutes(10)) {
        out.push(
          finding(this.name, 'look', `The phone never said it saw this ${pushed.push}`, [
            sent,
            queued,
          ]),
        );
      }
    }
    const unsent = seen.filter(
      (each) => !matched.has(each.id) && each.kind === 'client.push_received',
    );
    return [
      ...out,
      ...unsent.map((each) =>
        finding(this.name, 'look', 'The phone saw a push the trail has no record of sending', [
          each,
        ]),
      ),
    ];
  },
};
