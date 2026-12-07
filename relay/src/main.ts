import { ApnsClient } from '@deplane/apns';

import { configFrom, type RelayConfig, underTest } from './config.js';
import { createRelay } from './server.js';

// The relay's process: its environment checked (config.ts), one APNs client
// for every push, and the HTTP server. SIGTERM lets the requests in flight
// finish, then closes the APNs sessions.

const line = (fields: Record<string, unknown>) => {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...fields })}\n`);
};

function load(): RelayConfig {
  try {
    return configFrom(process.env);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return process.exit(1);
  }
}

const config = load();

const client = new ApnsClient({
  ...config.apns,
  topic: config.topics[0] ?? '',
  refuseApple: underTest(),
});
const server = createRelay({ config, sender: client, log: line });

server.listen(config.port, () => {
  line({
    msg: 'listening',
    port: config.port,
    topics: config.topics,
    version: config.version,
    trustProxy: config.trustProxy,
    clientIpHeader: config.clientIpHeader,
    limits: config.limits,
    rawTokens: config.allowRawTokens,
    handleTtlDays: config.handleTtlDays,
    handleKeys: config.handleKeys.length,
  });
  if (config.allowRawTokens) {
    line({
      msg: 'ALLOW_RAW_TOKENS=on: raw device tokens are taken as well as handles. Temporary, for apps from before handles (relay/README.md)',
    });
  }
});

const stop = () => {
  server.close(() => {
    client.close();
    process.exit(0);
  });
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
