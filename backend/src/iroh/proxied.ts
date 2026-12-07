// Which of the HTTP server's connections are the Iroh proxy's (proxy.ts):
// it reaches the server on 127.0.0.1 like any local client, so the only way
// to tell its requests apart is the local port each of its sockets came
// from. Open access (access/access.ts) never lets these in without a key:
// Iroh is reachable from anywhere through n0's relays, not only the LAN.

const ports = new Set<number>();

/** The proxy's socket from this local port is open: its requests came over Iroh. */
export function markProxied(port: number): () => void {
  ports.add(port);
  return () => {
    ports.delete(port);
  };
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Whether a request's connection (its remote address and port) is the Iroh proxy's. */
export function isProxied(address: string | undefined, port: number | undefined): boolean {
  return address !== undefined && port !== undefined && LOOPBACK.has(address) && ports.has(port);
}
