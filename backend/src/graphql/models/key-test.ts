import { Field, Float, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// Testing a FlightAware key (added, for Settings' Test Key: the Mac app's):
// FlightAware's free GET /account/usage, and what it said.

export enum KeyTestOutcome {
  ACCEPTED = 'ACCEPTED',
  REFUSED = 'REFUSED',
  UNREACHABLE = 'UNREACHABLE',
}
registerEnumType(KeyTestOutcome, {
  name: 'KeyTestOutcome',
  description:
    'ACCEPTED: the key works. REFUSED: FlightAware said no (401 or 403). UNREACHABLE: no answer, or another status.',
});

@ObjectType({ description: 'How FlightAware answered a key, from its free GET /account/usage.' })
export class KeyTestResult {
  @Field({ description: 'The key works.' })
  ok: boolean;

  @Field(() => KeyTestOutcome)
  outcome: KeyTestOutcome;

  @Field(() => Int, {
    nullable: true,
    description: 'FlightAware’s HTTP status; null when it didn’t answer.',
  })
  httpStatus: number | null;

  @Field({
    description:
      'A sentence to show: “FlightAware accepted the key.”, “FlightAware refused the key (401).”, “Couldn’t reach FlightAware: …”.',
  })
  message: string;

  @Field(() => Int, {
    nullable: true,
    description:
      'The key’s calls this month (UTC), by FlightAware’s count (updated every 10 minutes); null unless accepted.',
  })
  monthCalls: number | null;

  @Field(() => Float, {
    nullable: true,
    description:
      'What they cost, before FlightAware’s volume discount and the free $5; null unless accepted.',
  })
  monthCostUsd: number | null;
}
