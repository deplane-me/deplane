import { ActivityService } from './activity.service.js';
import { AuditService } from './audit.service.js';
import { AuditReader } from './reader.service.js';

/**
 * What reads the trail back: the rows (AuditReader), timelines with their
 * checks (AuditService), and the daily sums and latest events for a status
 * page (ActivityService).
 */
export const READERS = [AuditReader, AuditService, ActivityService];
