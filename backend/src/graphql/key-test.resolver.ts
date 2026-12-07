import { Args, Mutation, Resolver } from '@nestjs/graphql';

import { KeyTestService } from '../providers/aeroapi/key-test.service.js';
import { KeyTestOutcome, KeyTestResult } from './models/key-test.js';

const OUTCOMES = {
  accepted: KeyTestOutcome.ACCEPTED,
  refused: KeyTestOutcome.REFUSED,
  unreachable: KeyTestOutcome.UNREACHABLE,
} as const;

/** Settings' Test Key (the Mac app's): a FlightAware key tried on a free call. */
@Resolver()
export class KeyTestResolver {
  constructor(private readonly keys: KeyTestService) {}

  @Mutation(() => KeyTestResult, {
    description:
      'Added: tries a FlightAware key on AeroAPI’s free GET /account/usage, recorded at $0 like every call. `key` tests that key without saving it; without it, the configured one (AEROAPI_KEY). Works on the fake provider too. One test every 5 seconds (RATE_LIMITED); BAD_INPUT with no key to test.',
  })
  async testFlightAwareKey(
    @Args('key', {
      type: () => String,
      nullable: true,
      description: 'The key to test, not saved; the configured one when not given.',
    })
    key: string | null,
  ): Promise<KeyTestResult> {
    const test = await this.keys.test(key ?? null);
    return { ...test, ok: test.outcome === 'accepted', outcome: OUTCOMES[test.outcome] };
  }
}
