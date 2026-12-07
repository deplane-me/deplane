// An audit event, as `latestAuditEvents` answers it, and its `detail` (JSON
// text) read a field at a time, as the Mac app's DashboardData.Event does.

export interface AuditEventLike {
  id: string;
  at: string;
  kind: string;
  flightId?: string | null;
  deviceId?: string | null;
  summary: string;
  detail?: string | null;
}

function detailOf(event: AuditEventLike): Record<string, unknown> {
  if (event.detail === null || event.detail === undefined) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(event.detail);
    return typeof parsed === 'object' && parsed !== null
      ? Object.fromEntries(Object.entries(parsed))
      : {};
  } catch {
    return {};
  }
}

/** One of an event's detail fields, if it's a string. */
export function detailString(event: AuditEventLike, key: string): string | undefined {
  const value = detailOf(event)[key];
  return typeof value === 'string' ? value : undefined;
}

/** One of an event's detail fields, if it's a number. */
export function detailNumber(event: AuditEventLike, key: string): number | undefined {
  const value = detailOf(event)[key];
  return typeof value === 'number' ? value : undefined;
}

/** One of an event's detail fields, if it's an object of numbers (a count by name). */
export function detailCounts(event: AuditEventLike, key: string): Record<string, number> {
  const value = detailOf(event)[key];
  if (typeof value !== 'object' || value === null) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number',
    ),
  );
}
