import { isIPv6 } from 'node:net';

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

const groups = (part: string | undefined): string[] =>
  part === undefined || part === '' ? [] : part.split(':');

/**
 * Whose address it is, for a limit someone would walk around by changing it:
 * an IPv6 address's /64, which one connection has all of, and an IPv4 address
 * itself (one written as IPv6 too). Anything else as it is.
 */
export function clientNetwork(address: string): string {
  const mapped = /^::ffff:(?<v4>[\d.]+)$/iu.exec(address)?.groups?.['v4'];
  if (mapped !== undefined) {
    return mapped;
  }
  const bare = address.replace(/%.*$/u, '');
  if (!isIPv6(bare)) {
    return address;
  }
  const [head = '', tail] = new URL(`http://[${bare}]`).hostname.slice(1, -1).split('::');
  const start = groups(head);
  const end = groups(tail);
  const zeros = Array.from({ length: 8 - start.length - end.length }, () => '0');
  return `${[...start, ...zeros, ...end].slice(0, 4).join(':')}::/64`;
}

/** The client's address: the trusted header's first, if one is configured and sent, else the connection's. */
export function clientIp(req: Request, header: string | undefined): string {
  const given = header === undefined ? undefined : req.headers[header];
  const first = (Array.isArray(given) ? given[0] : given)?.split(',')[0]?.trim();
  return first === undefined || first === '' ? (req.socket.remoteAddress ?? 'unknown') : first;
}
