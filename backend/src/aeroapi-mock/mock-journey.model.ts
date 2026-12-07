import { Field, ObjectType } from '@nestjs/graphql';

import { Flight } from '../graphql/models/flight.js';
import { MockClock } from './mock-clock.model.js';

// startMockJourney's answer (mock-clock.resolver.ts).

@ObjectType({
  description: 'Added: a mock flight made, saved in the mock data source, and its clock set going.',
})
export class MockJourney {
  @Field(() => Flight)
  flight: Flight;

  @Field(() => MockClock)
  clock: MockClock;
}
