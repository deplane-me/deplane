import { z } from 'zod';

import { limit, switchOf } from '../preview/env.js';

// TRIAL (docs/server.md), part of EnvSchema (src/env.ts): a live server that
// lets anyone try real flights, a few each, with a key of their own and no
// sign-up (POST /api/trial). Off, the default, nothing here changes anything.

export const TRIAL_ENV = {
  TRIAL: switchOf('TRIAL', 'off').describe(
    'on for a trial server (1 and true work too, as do 0 and false for off): GET and POST /api/trial answer, and anyone may start a trial, a member of the server with TRIAL_FLIGHTS real flights for good and nothing to share or manage. Not with PREVIEW_ONLY or OPEN_ACCESS',
  ),
  TRIAL_OPEN: switchOf('TRIAL_OPEN', 'off').describe(
    'With TRIAL=on: whether new trials may start. Off: nobody new, and those who have one keep it',
  ),
  TRIAL_FLIGHTS: limit(2).describe(
    'With TRIAL=on: how many different flights a trial may ever add; one removed still counts, and may be added again',
  ),
  TRIAL_SEARCH_CAP_USD: z.coerce
    .number()
    .positive()
    .default(0.15)
    .describe(
      "With TRIAL=on: what one trial's searches may cost in a (UTC) month, a fixed amount however many trials there are",
    ),
  TRIAL_NEW_PER_IP_PER_DAY: limit(5).describe(
    'With TRIAL=on: new trials one client address (CLIENT_IP_HEADER) may start in 24 hours; RATE_LIMITED past it',
  ),
  TRIAL_NEW_PER_DAY: limit(100).describe(
    'With TRIAL=on: new trials that may start in any 24 hours, every address together, counted in the database; RATE_LIMITED past it',
  ),
};

type Switch = 'on' | 'off';

/** What's wrong with the trial settings together, as [variable, message]. */
export function trialIssues(env: {
  TRIAL: Switch;
  TRIAL_OPEN: Switch;
  PREVIEW_ONLY: Switch;
  OPEN_ACCESS: Switch;
}): [string, string][] {
  if (env.TRIAL === 'off') {
    return env.TRIAL_OPEN === 'on'
      ? [['TRIAL_OPEN', 'TRIAL_OPEN=on needs TRIAL=on: only a trial server starts trials']]
      : [];
  }
  const issues: [string, string][] = [];
  if (env.PREVIEW_ONLY === 'on') {
    issues.push([
      'TRIAL',
      'TRIAL=on can’t be combined with PREVIEW_ONLY=on: a Preview Server has no real flights to try',
    ]);
  }
  if (env.OPEN_ACCESS === 'on') {
    issues.push([
      'TRIAL',
      'TRIAL=on can’t be combined with OPEN_ACCESS=on: anyone could manage the server with no key',
    ]);
  }
  return issues;
}
