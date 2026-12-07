import { useQuery } from '@tanstack/react-query';

import { telemetryStatus } from '@/api/telemetry.ts';
import { KeyValueRow } from '@/components/board/key-value-row.tsx';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { telemetryLine } from '@/model/telemetry.ts';
import { valueOrDash } from '@/model/text.ts';

// Settings › Diagnostics: whether the server sends traces, logs and metrics
// to an OpenTelemetry backend, and where. Read-only: the server's environment
// sets it (docs/telemetry.md).

const FOOTER =
  'Off unless the server’s environment sets OTEL_EXPORTER_OTLP_ENDPOINT. Then it sends only to that endpoint, redacting keys, codes and tokens first.';

/** OpenTelemetry: Off, or what goes where. */
export function DiagnosticsGroup() {
  const data = useQuery(telemetryStatus()).data;
  return (
    <SettingsGroup title="Diagnostics" footer={FOOTER}>
      <KeyValueRow label="OpenTelemetry" mono>
        {valueOrDash(data === undefined ? undefined : telemetryLine(data))}
      </KeyValueRow>
    </SettingsGroup>
  );
}
