// What the FAA's names for planes' models and engines mean, tidied for
// scripts/build-aircraft.ts.

const BOEING_BY_NAME: Record<string, string> = {
  '737-7': 'B37M',
  '737-8': 'B38M',
  '737-8200': 'B38M',
  '737-9': 'B39M',
  '737-10': 'B3XM',
  '787-8': 'B788',
  '787-9': 'B789',
  '787-10': 'B78X',
};
const BOEING_BY_SERIES: Record<string, string> = {
  '737-7': 'B737',
  '737-8': 'B738',
  '737-9': 'B739',
  '757-2': 'B752',
  '757-3': 'B753',
  '767-2': 'B762',
  '767-3': 'B763',
  '767-4': 'B764',
};
const AIRBUS_WIDE: Record<string, string> = {
  'A330-2': 'A332',
  'A330-3': 'A333',
  'A330-8': 'A338',
  'A330-9': 'A339',
  'A350-9': 'A359',
  'A350-1': 'A35K',
};
/** The regional jets, and the A220, which was Bombardier's. Their business jets aren't here. */
const SMALLER: { maker: RegExp; models: [RegExp, string][] }[] = [
  {
    maker: /^(AIRBUS CANADA|C SERIES AIRCRAFT)/u,
    models: [
      [/^BD-500-1A10/u, 'BCS1'],
      [/^BD-500-1A11/u, 'BCS3'],
    ],
  },
  {
    maker: /^(BOMBARDIER|CANADAIR)/u,
    models: [
      [/^CL-600-2B19/u, 'CRJ2'],
      // The 2C11 is a CRJ550: a CRJ700 with fewer seats.
      [/^CL-600-2C1[01]/u, 'CRJ7'],
      [/^CL-600-2D24/u, 'CRJ9'],
      [/^CL-600-2E25/u, 'CRJX'],
    ],
  },
  {
    maker: /^(EMBRAER|YABORA)/u,
    models: [
      [/^EMB-135(ER|KL|LR)/u, 'E135'],
      [/^EMB-145XR/u, 'E45X'],
      [/^EMB-145(EP|LR|$)/u, 'E145'],
      [/^ERJ 170-100/u, 'E170'],
      // With either wing: the registry doesn't say which.
      [/^ERJ 170-200/u, 'E175'],
      [/^ERJ 190-100(?! ECJ)/u, 'E190'],
      [/^ERJ 190-200/u, 'E195'],
    ],
  },
];

/**
 * The ICAO type code of a model as the FAA names it: B738 for "737-823" (a
 * 737-800 with American's customer code). Undefined for a type the apps don't
 * draw, and for one built as a freighter.
 */
export function typeCodeOf(maker: string, model: string): string | undefined {
  const smaller = SMALLER.find((each) => each.maker.test(maker));
  if (smaller !== undefined) {
    return smaller.models.find(([pattern]) => pattern.test(model))?.[1];
  }
  if (maker.startsWith('AIRBUS')) {
    const narrow = /^A3(18|19|20|21)-\d{3}(N?)/u.exec(model);
    if (narrow !== null) {
      const [, size = '', neo] = narrow;
      return neo === 'N' ? `A${size}N` : `A3${size}`;
    }
    const wide = /^(A3[35]0-\d)\d{2,3}(F?)/u.exec(model);
    return wide === null || wide[2] === 'F' ? undefined : AIRBUS_WIDE[wide[1] ?? ''];
  }
  if (!maker.startsWith('BOEING') || /F$|-FS\d/u.test(model)) {
    return undefined;
  }
  const byName = BOEING_BY_NAME[model];
  if (byName !== undefined) {
    return byName;
  }
  const series = /^(7[3567]7-\d)[\dA-Z]{2}(.*)$/u.exec(model);
  if (series === null) {
    return undefined;
  }
  const [, name = '', rest = ''] = series;
  if (name === '777-2') {
    return rest.includes('LR') ? 'B77L' : 'B772';
  }
  if (name === '777-3') {
    return rest.includes('ER') ? 'B77W' : 'B773';
  }
  return BOEING_BY_SERIES[name];
}

const CFM = 'CFM';
const GE = 'GE';
const PRATT = 'Pratt & Whitney';
const ROLLS = 'Rolls-Royce';
const IAE = 'IAE';

/** Each family of types' engines, by who makes them: a type has one from each at most. */
const ENGINES: { types: RegExp; by: Record<string, string> }[] = [
  { types: /^B73[789]$/u, by: { [CFM]: 'CFM56-7B' } },
  { types: /^B3[789X]M$/u, by: { [CFM]: 'LEAP-1B' } },
  {
    types: /^A(318|319|320|321)$/u,
    by: { [CFM]: 'CFM56-5', [IAE]: 'V2500', [PRATT]: 'PW6000' },
  },
  { types: /^A(19|20|21)N$/u, by: { [CFM]: 'LEAP-1A', [PRATT]: 'PW1100G' } },
  {
    types: /^B76[234]$/u,
    by: { [GE]: 'CF6-80', [PRATT]: 'PW4000', [ROLLS]: 'RB211' },
  },
  {
    types: /^B77[23LW]$/u,
    by: { [GE]: 'GE90', [PRATT]: 'PW4000', [ROLLS]: 'Trent 800' },
  },
  { types: /^B7(88|89|8X)$/u, by: { [GE]: 'GEnx-1B', [ROLLS]: 'Trent 1000' } },
  {
    types: /^A33[23]$/u,
    by: { [GE]: 'CF6-80E1', [PRATT]: 'PW4000', [ROLLS]: 'Trent 700' },
  },
  { types: /^A33[89]$/u, by: { [ROLLS]: 'Trent 7000' } },
  { types: /^A35[9K]$/u, by: { [ROLLS]: 'Trent XWB' } },
  { types: /^B75[23]$/u, by: { [PRATT]: 'PW2000', [ROLLS]: 'RB211' } },
  { types: /^BCS[13]$/u, by: { [PRATT]: 'PW1500G' } },
  { types: /^CRJ2$/u, by: { [GE]: 'CF34-3' } },
  { types: /^CRJ[79X]$/u, by: { [GE]: 'CF34-8C' } },
  { types: /^E(135|145|45X)$/u, by: { [ROLLS]: 'AE 3007' } },
  { types: /^E17[05]$/u, by: { [GE]: 'CF34-8E' } },
  { types: /^E19[05]$/u, by: { [GE]: 'CF34-10E' } },
];

/** Who makes an engine, as people say it. The FAA files a CFM56 under GE at times, and a geared turbofan under IAE. */
function engineMakerOf(maker: string, model: string): string | undefined {
  if (model.startsWith('CFM') || maker.startsWith('CFM')) {
    return CFM;
  }
  if (model.startsWith('PW') || /^P ?& ?W/u.test(maker)) {
    return PRATT;
  }
  if (maker.startsWith('IAE')) {
    return IAE;
  }
  // Allison, whose engines the ERJs have, is Rolls-Royce now.
  if (/^(ROLLS|ALLISON)/u.test(maker)) {
    return ROLLS;
  }
  return maker === 'GE' ? GE : undefined;
}

interface Engine {
  maker: string;
  name: string;
  /** Pounds, of one engine; null when the registry only names the series. */
  thrust: number | null;
}

/** A plane's engine, tidied: GE, GEnx-1B, 76,700 for "GENX-1B74/75/". Null when the registry's makes no sense on the type. */
export function engineOf(
  typeCode: string,
  engine: { maker: string; model: string; thrust: number },
): Engine | null {
  const maker = engineMakerOf(engine.maker, engine.model);
  const name =
    maker === undefined ? undefined : ENGINES.find(({ types }) => types.test(typeCode))?.by[maker];
  // The 767s with Pratt & Whitney's older engine.
  const older = name === 'PW4000' && engine.model.startsWith('JT9D') ? 'JT9D' : name;
  if (maker === undefined || older === undefined) {
    return null;
  }
  // "CFM56 SERIES" covers engines of many strengths.
  const exact = engine.thrust > 0 && !engine.model.includes('SER');
  return { maker, name: older, thrust: exact ? engine.thrust : null };
}

/** "737-724", for the 24 in it: Boeing's code for who ordered the plane. Null without one, as "00" is. */
export function customerModel(maker: string, model: string): string | null {
  const code = /^7[3-7]7-\d([\dA-Z]{2})(ER|LR)?$/u.exec(model)?.[1];
  return maker.startsWith('BOEING') && code !== undefined && code !== '00' ? model : null;
}
