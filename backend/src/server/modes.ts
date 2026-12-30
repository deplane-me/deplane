import { PREVIEW_ENV, providerIssues } from '../preview/env.js';
import { TRIAL_ENV, trialIssues } from '../trial/env.js';

// What kind of server this is, part of EnvSchema (src/env.ts): a Preview
// Server (preview/env.ts), a trial server (trial/env.ts), or, by default,
// neither.

export const MODE_ENV = { ...PREVIEW_ENV, ...TRIAL_ENV };

type ModeSettings = Parameters<typeof providerIssues>[0] & Parameters<typeof trialIssues>[0];

/** What's wrong with those settings together, as [variable, message]. */
export const modeIssues = (env: ModeSettings): [string, string][] => [
  ...providerIssues(env),
  ...trialIssues(env),
];
