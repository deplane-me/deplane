import { Field, Float, ObjectType, registerEnumType } from '@nestjs/graphql';

import { Coordinates } from './reference.js';

// An airport's terminals and gates from OpenStreetMap
// (src/airport-layouts/), and where a flight's gate and terminal are on them
// (layout-views.ts). Points are [longitude, latitude].

export enum GateMatch {
  EXACT = 'EXACT',
  SPLIT = 'SPLIT',
  STAND = 'STAND',
}
registerEnumType(GateMatch, { name: 'GateMatch' });

@ObjectType({
  description: 'Rings of [longitude, latitude]: the first is the outline, any others holes.',
})
export class LayoutArea {
  @Field()
  id: string;

  @Field(() => String, { nullable: true })
  name: string | null;

  @Field(() => [[[Float]]])
  rings: number[][][];

  @Field({
    description:
      "Added: whether a gate is in it (a gate's terminal is its name). An area without is a building, not a terminal: cargo, an FBO, a connector.",
  })
  hasGates: boolean;
}

@ObjectType()
export class LayoutLine {
  @Field()
  id: string;

  @Field(() => String, {
    nullable: true,
    description:
      "Added: its name as OpenStreetMap has it: a runway's both ends (04L/22R), a taxiway's letter (A). Null when it isn't tagged.",
  })
  ref: string | null;

  @Field(() => [[Float]])
  points: number[][];

  @Field(() => Float, { nullable: true })
  widthMeters: number | null;
}

@ObjectType()
export class LayoutGate {
  @Field()
  id: string;

  @Field()
  ref: string;

  @Field(() => String, { nullable: true })
  terminal: string | null;

  @Field(() => Coordinates)
  coordinates: Coordinates;
}

@ObjectType({ description: 'A door from the street into a terminal.' })
export class LayoutDoor {
  @Field()
  id: string;

  @Field(() => String, {
    nullable: true,
    description: "The terminal it's a door of: LayoutArea.name.",
  })
  terminal: string | null;

  @Field(() => Coordinates)
  coordinates: Coordinates;
}

@ObjectType({ description: 'A station by a terminal, on a train to the airport.' })
export class LayoutStation {
  @Field()
  id: string;

  @Field(() => String, { nullable: true })
  name: string | null;

  @Field({ description: "The train's own name: AirTrain JFK." })
  network: string;

  @Field(() => Coordinates)
  coordinates: Coordinates;
}

@ObjectType({ description: 'A taxi rank by a terminal.' })
export class LayoutTaxiRank {
  @Field()
  id: string;

  @Field(() => String, { nullable: true })
  name: string | null;

  @Field(() => Coordinates)
  coordinates: Coordinates;
}

@ObjectType()
export class AirportLayout {
  @Field({ description: 'Show this wherever the layout is drawn: © OpenStreetMap contributors.' })
  attribution: string;

  @Field({
    description: 'Where the attribution links: https://www.openstreetmap.org/copyright.',
  })
  attributionUrl: string;

  @Field({ description: 'ODbL-1.0.' })
  license: string;

  @Field(() => Date, {
    nullable: true,
    description: 'The newest edit in OpenStreetMap among these features.',
  })
  dataAsOf: Date | null;

  @Field(() => Date)
  fetchedAt: Date;

  @Field(() => [LayoutArea])
  terminals: LayoutArea[];

  @Field(() => [LayoutGate])
  gates: LayoutGate[];

  @Field(() => [LayoutLine])
  jetBridges: LayoutLine[];

  @Field(() => [LayoutArea])
  aprons: LayoutArea[];

  @Field(() => [LayoutLine])
  runways: LayoutLine[];

  @Field(() => [LayoutLine])
  taxiways: LayoutLine[];

  @Field(() => [LayoutDoor], {
    description:
      "Added: the terminals' doors from the street, one for each level it's on. Empty when none is mapped, or it can't tell which side of security they're on.",
  })
  doors: LayoutDoor[];

  @Field(() => [LayoutStation], {
    description: 'Added: the stations by the terminals, but not of a train between gates.',
  })
  stations: LayoutStation[];

  @Field(() => [LayoutTaxiRank], { description: 'Added: the taxi ranks by the terminals.' })
  taxis: LayoutTaxiRank[];
}

@ObjectType({ description: "Where a flight's gate is on its airport's layout." })
export class GatePlace {
  @Field()
  ref: string;

  @Field(() => String, { nullable: true })
  terminal: string | null;

  @Field(() => Coordinates)
  coordinates: Coordinates;

  @Field(() => GateMatch, {
    description: "EXACT, SPLIT (a lettered gate: 31 → 31A) or STAND (a parking stand's ref).",
  })
  match: GateMatch;
}

export enum TerminalMatch {
  EXACT = 'EXACT',
  NUMBERED = 'NUMBERED',
  CONTAINS = 'CONTAINS',
  GATE = 'GATE',
}
registerEnumType(TerminalMatch, { name: 'TerminalMatch' });

@ObjectType({ description: "A flight's terminal, found on its airport's layout." })
export class TerminalPlace {
  @Field({ description: "The layout's name for it, as on LayoutArea.name: Terminal 4." })
  name: string;

  @Field(() => [String], {
    description:
      'Added: every layout name that makes it up, the areas to light: Terminal A - East and Terminal A - West for Terminal A. [name] but for CONTAINS.',
  })
  names: string[];

  @Field(() => TerminalMatch, {
    description:
      "EXACT (the same name), NUMBERED (4 → Terminal 4), CONTAINS (a name holding Terminal 4: Harvey Milk Terminal 1, or several: Terminal A - East and - West; for I or D, a name holding International or Domestic) or GATE (from the matched gate's terminal).",
  })
  match: TerminalMatch;
}
