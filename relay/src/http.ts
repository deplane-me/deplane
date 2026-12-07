import type { IncomingMessage, ServerResponse } from 'node:http';

import type { RelayConfig } from './config.js';

// The HTTP plumbing under the API (server.ts): answering JSON, finding the
// client's address, reading a bounded body.

export function reply(response: ServerResponse, answer: unknown, status: number): void {
  const body = JSON.stringify(answer);
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

/**
 * The client's address: the socket's; with RELAY_CLIENT_IP_HEADER that
 * header's (one value, as the edge in front sets it); or with
 * RELAY_TRUST_PROXY the last X-Forwarded-For hop (the proxy's own record).
 * Without the header or hop, the socket's: one bucket for all of those.
 */
export function clientOf(request: IncomingMessage, config: RelayConfig): string {
  if (config.clientIpHeader !== null) {
    const value = request.headers[config.clientIpHeader];
    const address = typeof value === 'string' ? value.trim() : '';
    if (address !== '' && !address.includes(',')) {
      return address;
    }
    return request.socket.remoteAddress ?? 'unknown';
  }
  const forwarded = request.headers['x-forwarded-for'];
  if (config.trustProxy && typeof forwarded === 'string') {
    const hops = forwarded
      .split(',')
      .map((hop) => hop.trim())
      .filter((hop) => hop !== '');
    const last = hops.at(-1);
    if (last !== undefined) {
      return last;
    }
  }
  return request.socket.remoteAddress ?? 'unknown';
}

/** The body, up to `limit` bytes; 'too large' past it (the rest is left for Node to discard). */
export function bodyOf(request: IncomingMessage, limit: number): Promise<Buffer | 'too large'> {
  const declared = Number(request.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    return Promise.resolve('too large');
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        request.off('data', onData);
        request.off('end', onEnd);
        resolve('too large');
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      resolve(Buffer.concat(chunks));
    };
    request.on('data', onData);
    request.on('end', onEnd);
    request.on('error', reject);
  });
}

export const jsonOf = (body: Buffer): unknown => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
};
