import { createServer, type Server, type Socket } from 'node:net';

import type { BiStream } from '@number0/iroh';

import { proxyStream } from './proxy.js';

// The proxy with a stand-in stream: what it does when the request can't be
// read, is empty, or the HTTP server isn't there, hangs or answers. The real
// thing, over Iroh, is test/iroh.e2e-spec.ts.

function stream(request: Buffer | Error) {
  const written: number[] = [];
  const send = {
    writeAll: vi.fn<(bytes: number[]) => Promise<void>>((bytes) => {
      written.push(...bytes);
      return Promise.resolve();
    }),
    finish: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    reset: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  };
  const recv = {
    readToEnd: vi.fn<() => Promise<number[]>>(() =>
      request instanceof Error ? Promise.reject(request) : Promise.resolve([...request]),
    ),
  };
  // Only what proxyStream uses.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const bi = { send, recv } as unknown as BiStream;
  return { bi, send, written: () => Buffer.from(written).toString() };
}

async function listen(onConnection: (socket: Socket) => void): Promise<Server> {
  const server = createServer(onConnection);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

const portOf = (server: Server): number => {
  const address = server.address();
  return typeof address === 'object' && address !== null ? address.port : 0;
};

describe('proxyStream', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.close();
    server = undefined;
  });

  it('resets a stream it cannot read (too big, or reset by the phone)', async () => {
    const { bi, send } = stream(new Error('stream too long'));
    await expect(proxyStream(bi, 1)).resolves.toBe('unreadable');
    expect(send.reset).toHaveBeenCalled();
  });

  it('finishes an empty request empty, without calling the server', async () => {
    const { bi, send } = stream(Buffer.alloc(0));
    await expect(proxyStream(bi, 1)).resolves.toBe('empty');
    expect(send.finish).toHaveBeenCalled();
    expect(send.writeAll).not.toHaveBeenCalled();
  });

  it('copies what the server sends back, until it closes', async () => {
    server = await listen((socket) => {
      socket.once('data', (data) => {
        socket.end(`echo:${data.toString()}`);
      });
    });
    const { bi, send, written } = stream(Buffer.from('GET / HTTP/1.1\r\n\r\n'));
    await expect(proxyStream(bi, portOf(server))).resolves.toBe('served');
    expect(written()).toBe('echo:GET / HTTP/1.1\r\n\r\n');
    expect(send.finish).toHaveBeenCalled();
  });

  it('resets the stream when the server is not there', async () => {
    server = await listen(() => {});
    const port = portOf(server);
    server.close();
    server = undefined;
    const { bi, send } = stream(Buffer.from('GET / HTTP/1.1\r\n\r\n'));
    await expect(proxyStream(bi, port)).resolves.toBe('failed');
    expect(send.reset).toHaveBeenCalled();
  });

  it('resets the stream when the server goes quiet', async () => {
    server = await listen(() => {});
    const { bi, send } = stream(Buffer.from('GET / HTTP/1.1\r\n\r\n'));
    await expect(proxyStream(bi, portOf(server), { idleTimeoutMs: 50 })).resolves.toBe('failed');
    expect(send.reset).toHaveBeenCalled();
  });
});
