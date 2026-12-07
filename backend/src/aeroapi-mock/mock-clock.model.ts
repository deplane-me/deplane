import { Field, Float, ObjectType } from '@nestjs/graphql';

// The mock data source's clock over GraphQL (added; the mock's README.md, "The
// clock"): for the app's Mock mode, which shows the mock data source in its time
// and sets its speed.

@ObjectType({
  description:
    'Added: the mock data source’s clock (X-Flights-Mode: mock). Its time is anchorWorld + (real time − anchorReal) × speed, so a client can keep it without asking again; on the real clock, now is the real time and the anchors are null.',
})
export class MockClock {
  @Field({ description: 'The mock data source’s time now.' })
  now: Date;

  @Field(() => Float, {
    description: 'How fast it runs: 1 is real time, 60 an hour a minute, 0 paused.',
  })
  speed: number;

  @Field({ description: 'Whether it’s on a clock of its own (sped up, paused or jumped).' })
  ownTime: boolean;

  @Field({ description: 'The real time now, by the server.' })
  realNow: Date;

  @Field(() => Date, { nullable: true })
  anchorReal: Date | null;

  @Field(() => Date, { nullable: true })
  anchorWorld: Date | null;
}
