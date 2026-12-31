import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { REGISTRY_AS_OF } from '../reference/aircraft-files.js';
import { builtFor, placeOnLine } from '../reference/aircraft-past.js';
import { registeredPlane, typeFleet } from '../reference/aircraft-registry.js';
import { AircraftFleet, AircraftRegistry } from './models/aircraft.js';
import { Aircraft } from './models/flight.js';

const planeOf = ({ registration, typeCode }: Aircraft) =>
  registration === null ? undefined : registeredPlane(registration, typeCode);

/** A plane's own fields, from the bundled registry: asks the provider nothing. */
@Resolver(() => Aircraft)
export class AircraftResolver {
  @ResolveField(() => AircraftRegistry, {
    nullable: true,
    description: 'Added: the plane as the FAA registered it. Null for one that isn’t in the US.',
  })
  registry(@Parent() aircraft: Aircraft): AircraftRegistry | null {
    const plane = planeOf(aircraft);
    return plane === undefined
      ? null
      : {
          builtYear: plane.built,
          certifiedOn: plane.certifiedOn,
          serialNumber: plane.serialNumber,
          transponderCode: plane.transponderCode,
          engine: plane.engine,
          earlier: plane.earlier,
          builtFor: builtFor(plane, aircraft.airlineIcao),
          line: placeOnLine(plane),
          asOf: REGISTRY_AS_OF,
        };
  }

  @ResolveField(() => AircraftFleet, {
    nullable: true,
    description: 'Added: the planes of its type. Null for a type the server has no count of.',
  })
  fleet(@Parent() aircraft: Aircraft): AircraftFleet | null {
    const plane = planeOf(aircraft);
    const typeCode = aircraft.typeCode ?? plane?.typeCode;
    return typeCode === undefined
      ? null
      : (typeFleet(typeCode, aircraft.airlineIcao, plane) ?? null);
  }
}
