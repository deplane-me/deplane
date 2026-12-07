import { auditEvents } from '../../src/audit/audit.table.js';
import { Database } from '../../src/core/database/index.js';
import { providerCalls } from '../../src/providers/usage/provider-calls.table.js';
import type { TestApp } from './app.js';

// The usage breakdown's tests write calls and refusals straight into the
// ledger and the audit trail, at the instants a test needs: the fake
// provider's own calls are made at the test clock's one instant.

interface Call {
  at: string;
  purpose: string;
  costUsd: number;
  endpoint?: string;
  legId?: string | null;
  dataSource?: string;
  provider?: string;
}

/** Settled calls, in the live data source to the fake unless said. */
export const record = (t: TestApp, calls: Call[]) =>
  t.app
    .get(Database)
    .db.insert(providerCalls)
    .values(
      calls.map((call) => ({
        dataSource: call.dataSource ?? 'live',
        provider: call.provider ?? 'fake',
        endpoint: call.endpoint ?? '/flights/{ident}',
        purpose: call.purpose,
        legId: call.legId ?? null,
        status: 'ok',
        pages: 1,
        costUsd: call.costUsd,
        calledAt: new Date(call.at),
        finishedAt: new Date(call.at),
      })),
    );

/** A provider.refused event, as the ledger's CallAudit records one. */
export const refused = (
  t: TestApp,
  at: string,
  refusal: { code: string; message: string; dataSource?: string; provider?: string },
) => {
  const { code, message, dataSource = 'live', provider = 'fake' } = refusal;
  return t.app
    .get(Database)
    .db.insert(auditEvents)
    .values({
      dataSource,
      at: new Date(at),
      kind: 'provider.refused',
      correlationId: 'test',
      summary: `${provider} refused: ${code}`,
      detail: { provider, endpoint: '/flights/{ident}', purpose: 'search', code, message },
    });
};
