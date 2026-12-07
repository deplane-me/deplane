import { closeServed } from './pglite/served.js';
import { shutdownTracing } from './tracing.js';

/**
 * What the app does last as it stops (AppModule's onApplicationShutdown),
 * after the worker, HTTP and Iroh have: with DATABASE=pglite, the database
 * itself closed (pglite/served.ts), so PGlite shuts down cleanly; then the
 * traces flushed.
 */
export async function shutDown(): Promise<void> {
  await closeServed();
  await shutdownTracing();
}
