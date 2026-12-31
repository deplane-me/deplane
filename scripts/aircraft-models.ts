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

/**
 * The ICAO type code of a model as the FAA names it: B738 for "737-823" (a
 * 737-800 with American's customer code). Undefined for a type the apps don't
 * draw, and for one built as a freighter.
 */
export function typeCodeOf(maker: string, model: string): string | undefined {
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
  const series = /^(7[367]7-\d)[\dA-Z]{2}(.*)$/u.exec(model);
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
  if (maker.startsWith('ROLLS')) {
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
