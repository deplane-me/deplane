// A Preview Server with its limits out of the way, for the sandbox tests
// (support/sandboxes.ts): a file imports this in its vi.hoisted, before the
// app reads its environment. It imports nothing, so nothing loads early.

export function sandboxEnv(): void {
  process.env.RATE_LIMIT_PER_MINUTE = '10000';
  process.env.PREVIEW_ONLY = 'on';
  process.env.PREVIEW_PER_DEVICE_PER_MINUTE = '10000';
  process.env.PREVIEW_PER_IP_PER_MINUTE = '10000';
  process.env.PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY = '10000';
}
