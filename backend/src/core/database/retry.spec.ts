import { retry } from './retry.js';

// Fails `failures` times, then answers 'yes'.
function flaky(failures: number): () => Promise<string> {
  let calls = 0;
  return () => {
    calls += 1;
    return calls <= failures ? Promise.reject(new Error(`no ${calls}`)) : Promise.resolve('yes');
  };
}

describe('retry', () => {
  it('returns the first success, after reporting each failure', async () => {
    const onRetry = vi.fn<(error: unknown) => void>();
    await expect(retry(flaky(2), { attempts: 5, delayMs: 1, onRetry })).resolves.toBe('yes');
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('gives up after its attempts, with the last error', async () => {
    await expect(
      retry(flaky(5), { attempts: 3, delayMs: 1, onRetry: vi.fn<(error: unknown) => void>() }),
    ).rejects.toThrow('no 3');
  });
});
