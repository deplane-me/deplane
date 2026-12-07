import { once } from 'node:events';
import { connect } from 'node:net';

import type { BiStream } from '@number0/iroh';

import { markProxied } from './proxied.js';

/** The most a request may be, body and all (IROH-CONTRACT.md). */
const MAX_REQUEST_BYTES = 1 << 20;

// Longer than any answer takes (a search that calls the provider is a few
// seconds): past it the local socket is dropped and the stream reset, so a
// stuck request can't hold a stream forever.
const IDLE_TIMEOUT_MS = 120_000;

/** How a stream went: what flights.iroh.streams counts. */
export type StreamOutcome = 'served' | 'empty' | 'unreadable' | 'failed';

/**
 * Serves one bidirectional stream (IROH-CONTRACT.md, "Wire protocol"): reads
 * the raw HTTP/1.1 request to the end, writes it to the backend's own HTTP
 * server on 127.0.0.1:`port`, and copies what the server sends back to the
 * stream as it arrives, finishing it when the server closes the socket. It
 * never parses or rewrites HTTP: auth, rate limits, logging and GraphQL are
 * the normal HTTP path's. The phone sends `Connection: close`, so the server
 * closes once it has answered.
 *
 * The local socket's write side is never half-closed: Node's HTTP server
 * takes a client's FIN as the request being abandoned, and would drop an
 * answer still being worked out.
 *
 * A stream that can't be served is reset (or finished empty, for an empty
 * request): the phone treats either as a network error.
 */
export async function proxyStream(
  bi: BiStream,
  port: number,
  { maxBytes = MAX_REQUEST_BYTES, idleTimeoutMs = IDLE_TIMEOUT_MS } = {},
): Promise<StreamOutcome> {
  const send = bi.send;
  let request: number[];
  try {
    // Past maxBytes this throws: too big, like a stream reset by the phone.
    request = await bi.recv.readToEnd(maxBytes);
  } catch {
    await send.reset(0n).catch(() => {});
    return 'unreadable';
  }
  if (request.length === 0) {
    await send.finish().catch(() => {});
    return 'empty';
  }
  const socket = connect({ host: '127.0.0.1', port });
  socket.setTimeout(idleTimeoutMs, () => {
    socket.destroy(new Error(`No answer from the HTTP server in ${idleTimeoutMs} ms`));
  });
  try {
    // Connected before anything is written, so the server can tell this
    // socket's requests came over Iroh (proxied.ts) before it reads one.
    await once(socket, 'connect');
    socket.once('close', markProxied(socket.localPort ?? 0));
    socket.write(Buffer.from(request));
    // One chunk at a time: the socket waits while the stream takes each.
    for await (const chunk of socket) {
      // A socket without an encoding yields Buffers.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      await send.writeAll([...(chunk as Buffer)]);
    }
    await send.finish();
    return 'served';
  } catch {
    socket.destroy();
    await send.reset(0n).catch(() => {});
    return 'failed';
  }
}
