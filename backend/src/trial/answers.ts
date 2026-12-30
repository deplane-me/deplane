import { z } from 'zod';

// What GET and POST /api/trial take and answer (trial.controller.ts). A trial
// that started is answered as POST /api/pair answers (pairing/paired.ts).

export const TrialSchema = z
  .object({
    open: z
      .boolean()
      .describe(
        'Whether a new trial may start: false while the server takes no new ones, or has no budget left this month to follow another flight',
      ),
    flights: z.int().describe('How many different real flights a trial may add, for good'),
  })
  .meta({ id: 'Trial' });

export type Trial = z.infer<typeof TrialSchema>;

export const StartTrialSchema = z
  .object({
    deviceName: z
      .string()
      .max(200)
      .optional()
      .describe('What the phone calls itself; its key is named after it (60 characters)'),
  })
  .meta({ id: 'StartTrial' })
  // No body at all is a phone that doesn't say its name.
  .prefault({});

export type StartTrial = z.infer<typeof StartTrialSchema>;

export const TrialErrorSchema = z
  .object({ error: z.enum(['TRIAL_FULL', 'RATE_LIMITED']) })
  .meta({ id: 'TrialError' });

export type TrialError = z.infer<typeof TrialErrorSchema>;
