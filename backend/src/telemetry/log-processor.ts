import type { logs } from '@opentelemetry/sdk-node';

import { REDACTED, isSecretKey, redactAny } from './redact.js';

type ReadWriteLogRecord = logs.ReadWriteLogRecord;
type Body = NonNullable<ReadWriteLogRecord['body']>;
type Value = ReadWriteLogRecord['attributes'][string];

/** First in the log pipeline: redacts each record's body and attributes in place, before the batch takes it. */
export class RedactingLogRecordProcessor implements logs.LogRecordProcessor {
  onEmit(record: ReadWriteLogRecord): void {
    if (record.body !== undefined) {
      // redactAny gives back the shape it was given.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      record.setBody(redactAny(record.body) as Body);
    }
    for (const [key, value] of Object.entries(record.attributes)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      record.setAttribute(key, isSecretKey(key) ? REDACTED : (redactAny(value) as Value));
    }
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
