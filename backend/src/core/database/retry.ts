import { setTimeout as sleep } from 'node:timers/promises';

/**
 * `attempt`, again every `delayMs` until it succeeds or `attempts` have
 * failed (then its last error). For connecting at startup: in the cluster, a
 * new pod's traffic is let through a few seconds after it starts.
 */
export async function retry<T>(
  attempt: () => Promise<T>,
  options: { attempts: number; delayMs: number; onRetry: (error: unknown) => void },
): Promise<T> {
  for (let tried = 1; ; tried += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (tried >= options.attempts) {
        throw error;
      }
      options.onRetry(error);
      await sleep(options.delayMs);
    }
  }
}
