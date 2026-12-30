import { Field, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// When to leave for the airport (docs/api.md, "Leave by"): only numbers, as
// the phone worked them out. `alertsDevice` is on its resolver
// (leave-by.resolver.ts).

export enum LeaveByTravelMode {
  DRIVING = 'DRIVING',
  TRANSIT = 'TRANSIT',
}

registerEnumType(LeaveByTravelMode, {
  name: 'LeaveByTravelMode',
  description: 'Added: how someone gets to the airport.',
});

@ObjectType({
  description:
    'Added: when to leave for the airport, from the travel time the caller’s phone worked out. The server holds only these numbers, never where anyone is.',
})
export class LeaveBy {
  @Field(() => Int, {
    description: 'How long before the gate departure to leave: the travel time and time to spare.',
  })
  minutesBefore: number;

  @Field(() => Int, { description: 'The travel time in it.' })
  travelMinutes: number;

  @Field(() => LeaveByTravelMode)
  travelMode: LeaveByTravelMode;

  @Field(() => Date, { description: 'When the phone worked the travel time out.' })
  checkedAt: Date;

  @Field(() => Date, {
    description:
      'When to leave: minutesBefore before the scheduled gate departure, or the estimated one if that’s earlier. A delay doesn’t move it.',
  })
  leaveAt: Date;
}

@InputType()
export class LeaveByInput {
  @Field(() => Int, {
    description:
      'How long before the gate departure to leave: 1 to 1440, and no less than travelMinutes.',
  })
  minutesBefore: number;

  @Field(() => Int, { description: 'The travel time in it: 0 to 1440.' })
  travelMinutes: number;

  @Field(() => LeaveByTravelMode)
  travelMode: LeaveByTravelMode;

  @Field(() => Date, {
    description:
      'When the phone worked the travel time out: not in the future, give or take 5 minutes for its clock.',
  })
  checkedAt: Date;
}
