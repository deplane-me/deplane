import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import type { Env } from './env.js';

// The client's address, for the limits that go by one (a Preview Server's
// sandboxes, new trials). A header is only believed when CLIENT_IP_HEADER
// names it: anyone can send one.

/** The header trusted to hold the client's address: CLIENT_IP_HEADER, or its older name. */
export const clientIpHeader = (config: ConfigService<Env, true>): string | undefined =>
  config.get('CLIENT_IP_HEADER', { infer: true }) ??
  config.get('PREVIEW_CLIENT_IP_HEADER', { infer: true });

/** The client's address: the trusted header's first, if one is configured and sent, else the connection's. */
export function clientIp(req: Request, header: string | undefined): string {
  const given = header === undefined ? undefined : req.headers[header];
  const first = (Array.isArray(given) ? given[0] : given)?.split(',')[0]?.trim();
  return first === undefined || first === '' ? (req.socket.remoteAddress ?? 'unknown') : first;
}
