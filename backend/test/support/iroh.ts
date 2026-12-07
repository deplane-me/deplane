import type { Connection, Endpoint } from '@number0/iroh';

import { iroh } from '../../src/iroh/native.js';

// Iroh in the e2e tests, with no network: endpoints on 127.0.0.1 with no
// relay and no discovery (the minimal preset), reached by their full address
// (id and direct addresses) instead of by the ticket's id alone.

/** Binds an endpoint on 127.0.0.1 only, with no relay or discovery. */
export async function localEndpoint(
  secretKey?: number[],
  alpns: number[][] = [],
): Promise<Endpoint> {
  const { Endpoint } = await iroh();
  const builder = Endpoint.builder();
  builder.applyMinimal();
  if (secretKey !== undefined) {
    builder.secretKey(secretKey);
  }
  builder.alpns(alpns);
  builder.bindAddr('127.0.0.1:0');
  return builder.bind();
}

/** IrohBinder for the tests (overrideProvider): local, and online at once. */
export const localBinder = {
  bind: (secretKey: number[], alpns: number[][]) => localEndpoint(secretKey, alpns),
  online: () => Promise.resolve(),
};

/** An HTTP response as the phone parses it (IROH-CONTRACT.md): status, headers, body. */
export interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** Decodes Transfer-Encoding: chunked. */
function unchunk(body: Buffer): Buffer {
  const parts: Buffer[] = [];
  let at = 0;
  for (;;) {
    const lineEnd = body.indexOf('\r\n', at);
    const size = Number.parseInt(body.subarray(at, lineEnd).toString(), 16);
    if (size === 0) {
      return Buffer.concat(parts);
    }
    parts.push(body.subarray(lineEnd + 2, lineEnd + 2 + size));
    at = lineEnd + 2 + size + 2;
  }
}

export function parseResponse(raw: Buffer): RawResponse {
  const end = raw.indexOf('\r\n\r\n');
  const [statusLine = '', ...lines] = raw.subarray(0, end).toString().split('\r\n');
  const headers = Object.fromEntries(
    lines.map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
    }),
  );
  let body = raw.subarray(end + 4);
  if (headers['transfer-encoding'] === 'chunked') {
    body = unchunk(body);
  } else if (headers['content-length'] !== undefined) {
    body = body.subarray(0, Number(headers['content-length']));
  }
  return { status: Number(statusLine.split(' ')[1]), headers, body: body.toString() };
}

/** Sends raw bytes on a new stream, as the phone does, and reads the answer to the end. */
export async function exchange(connection: Connection, request: string | Buffer): Promise<Buffer> {
  const bi = await connection.openBi();
  await bi.send.writeAll([...Buffer.from(request)]);
  await bi.send.finish();
  return Buffer.from(await bi.recv.readToEnd(10 << 20));
}

/** An HTTP/1.1 request as the phone writes it (IROH-CONTRACT.md, "Wire protocol"). */
export function httpRequest(
  method: string,
  path: string,
  { headers = {}, body }: { headers?: Record<string, string>; body?: string } = {},
): string {
  const all: Record<string, string> = { Host: 'flights', Connection: 'close', ...headers };
  if (body !== undefined) {
    all['Content-Length'] = String(Buffer.byteLength(body));
  }
  const head = Object.entries(all).map(([name, value]) => `${name}: ${value}`);
  return [`${method} ${path} HTTP/1.1`, ...head, '', body ?? ''].join('\r\n');
}
