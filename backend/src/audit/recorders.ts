import { CallAudit } from './call-audit.service.js';
import { DeliveryAudit } from './delivery-audit.service.js';
import { IngestAudit } from './ingest-audit.service.js';
import { PollAudit } from './poll-audit.service.js';
import { PushAudit } from './push-audit.service.js';
import { UsualAudit } from './usual-audit.service.js';

/**
 * The trail's recorders, one per part of the app that writes it: the
 * ledger's calls, polling, a leg's one look for its usual terminals,
 * ingests, push decisions, delivery. Each wraps AuditTrail with what its
 * part records.
 */
export const RECORDERS = [CallAudit, PollAudit, UsualAudit, IngestAudit, PushAudit, DeliveryAudit];
