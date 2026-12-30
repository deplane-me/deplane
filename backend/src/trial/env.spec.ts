import { EnvSchema } from '../env.js';

/** What EnvSchema says is wrong, as [variable, message]; undefined when nothing is. */
const issues = (env: Record<string, string>) =>
  EnvSchema.safeParse(env).error?.issues.map((issue) => [issue.path.join('.'), issue.message]);

describe('the trial settings', () => {
  it('turn a live server into a trial server, closed to new ones until TRIAL_OPEN', () => {
    expect(EnvSchema.parse({ TRIAL: 'true' })).toMatchObject({ TRIAL: 'on', TRIAL_OPEN: 'off' });
    expect(issues({ TRIAL: 'on', TRIAL_OPEN: '1', TRIAL_FLIGHTS: '3' })).toBeUndefined();
  });

  it('refuse a Preview Server, open access, and TRIAL_OPEN on its own', () => {
    expect(issues({ TRIAL: 'on', PREVIEW_ONLY: 'on' })).toEqual([
      ['TRIAL', expect.stringContaining('can’t be combined with PREVIEW_ONLY=on')],
    ]);
    expect(issues({ TRIAL: 'on', OPEN_ACCESS: 'on' })).toEqual([
      ['TRIAL', expect.stringContaining('can’t be combined with OPEN_ACCESS=on')],
    ]);
    expect(issues({ TRIAL_OPEN: 'on' })).toEqual([
      ['TRIAL_OPEN', expect.stringContaining('needs TRIAL=on')],
    ]);
  });

  it('refuse a limit of none', () => {
    expect(issues({ TRIAL_FLIGHTS: '0' })?.map(([path]) => path)).toEqual(['TRIAL_FLIGHTS']);
    expect(issues({ TRIAL_SEARCH_CAP_USD: '0' })?.map(([path]) => path)).toEqual([
      'TRIAL_SEARCH_CAP_USD',
    ]);
  });
});
