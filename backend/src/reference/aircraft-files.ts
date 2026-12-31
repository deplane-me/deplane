import { readFileSync } from 'node:fs';

import { z } from 'zod';

// The files behind aircraft-registry.ts and aircraft-past.ts, bundled, so
// nothing here asks the provider: US-registered airliners, from the FAA's
// registry (data/aircraft.json, built by scripts/build-aircraft.ts, which
// says what's kept); how many of each type were delivered worldwide and to
// whom (data/aircraft-fleets.json), and whose Boeing's customer codes are
// (data/aircraft-customers.json), both kept by hand.

/** What the apps have a small drawing of. */
export enum EarlierShape {
  BALLOON = 'BALLOON',
  BIPLANE = 'BIPLANE',
  FOUR_ENGINE_JET = 'FOUR_ENGINE_JET',
  FOUR_ENGINE_PROPLINER = 'FOUR_ENGINE_PROPLINER',
  HELICOPTER = 'HELICOPTER',
  HIGH_WING = 'HIGH_WING',
  HIGH_WING_TAILDRAGGER = 'HIGH_WING_TAILDRAGGER',
  JET = 'JET',
  LIGHT_TWIN = 'LIGHT_TWIN',
  LOW_WING = 'LOW_WING',
  LOW_WING_TAILDRAGGER = 'LOW_WING_TAILDRAGGER',
  PROPLINER = 'PROPLINER',
  TAIL_ENGINE_JET = 'TAIL_ENGINE_JET',
}

export enum FleetBasis {
  /** Handed to the airline by the maker. */
  DELIVERED = 'DELIVERED',
  /** In its fleet now. */
  FLYING = 'FLYING',
}

const PlanesFile = z.strictObject({
  asOf: z.iso.date(),
  columns: z.array(z.string()),
  rows: z.array(
    z.tuple([
      z.string(),
      z.string(),
      z.number().int().nullable(),
      z.iso.date().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.number().int().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.array(
        z.tuple([
          z.string(),
          z.string(),
          z.enum(EarlierShape).nullable(),
          z.number().positive(),
          z.boolean(),
          z.number().int(),
        ]),
      ),
    ]),
  ),
});

const FleetsFile = z.strictObject({
  /** Airlines' types whose count here agrees with the fleet the airline publishes. */
  checkedFleets: z.record(z.string(), z.array(z.string())),
  types: z.record(
    z.string(),
    z.strictObject({
      delivered: z.number().int().positive(),
      by: z.string(),
      asOf: z.iso.date(),
      source: z.url(),
      /** The airlines with the most, the most first. Merged airlines are counted with the one they became. */
      airlines: z
        .strictObject({
          basis: z.enum(FleetBasis),
          asOf: z.iso.date(),
          source: z.url(),
          most: z.array(
            z.strictObject({
              name: z.string(),
              count: z.number().int().positive(),
              /** Its main colour, or another of its own where two of a type's look alike. */
              color: z.string().regex(/^#[\dA-F]{6}$/u),
            }),
          ),
        })
        .optional(),
    }),
  ),
});

const CustomersFile = z.strictObject({
  source: z.url(),
  codes: z.record(
    z.string().length(2),
    z.strictObject({
      name: z.string(),
      airline: z.string().optional(),
      /** The airline it became part of. */
      joined: z.strictObject({ airline: z.string(), year: z.number().int() }).optional(),
    }),
  ),
});

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`data/${name}`, import.meta.url), 'utf8'));

export interface RegisteredPlane {
  registration: string;
  typeCode: string;
  built: number | null;
  /** The day the FAA certified it as airworthy: about when it was delivered, for one bought new. */
  certifiedOn: string | null;
  serialNumber: string | null;
  /** Its Mode S address, in hex. */
  transponderCode: string | null;
  engine: { maker: string; name: string; thrustPounds: number | null } | null;
  /** The US airline it flies for (ICAO), where that's known. */
  airline: string | null;
  /** Boeing's model where it has a customer's code in it: 737-724. */
  customerModel: string | null;
  /** The planes its tail number was on before, the first of them first. */
  earlier: EarlierPlane[];
}

interface EarlierPlane {
  name: string;
  shortName: string;
  shape: EarlierShape | null;
  lengthMeters: number;
  /** One worth telling of first: a DC-3. */
  notable: boolean;
  /** The year the number came off it. */
  until: number;
}

const planesFile = PlanesFile.parse(read('aircraft.json'));
export const FLEETS = FleetsFile.parse(read('aircraft-fleets.json'));
export const CUSTOMERS = CustomersFile.parse(read('aircraft-customers.json')).codes;

/** The day the registry was read. */
export const REGISTRY_AS_OF: string = planesFile.asOf;

export const PLANES = new Map<string, RegisteredPlane>(
  planesFile.rows.map(
    ([
      registration,
      typeCode,
      built,
      certifiedOn,
      serialNumber,
      transponderCode,
      maker,
      name,
      thrustPounds,
      airline,
      customerModel,
      earlier,
    ]) => [
      registration,
      {
        registration,
        typeCode,
        built,
        certifiedOn,
        serialNumber,
        transponderCode,
        engine: maker === null || name === null ? null : { maker, name, thrustPounds },
        airline,
        customerModel,
        earlier: earlier.map(([type, shortName, shape, lengthMeters, notable, until]) => ({
          name: type,
          shortName,
          shape,
          lengthMeters,
          notable,
          until,
        })),
      },
    ],
  ),
);
