import { airlineOf } from './aircraft-airlines.ts';
import { earlierTypeOf } from './aircraft-earlier.ts';
import { customerModel, engineOf, typeCodeOf } from './aircraft-models.ts';
import { buildAircraft, builtIn, COLUMNS } from './build-aircraft.ts';

// What's kept of the FAA's aircraft registry, and how it's tidied. The rows
// here are made up in the registry's shape.

describe('a model’s type', () => {
  it.each([
    ['BOEING', '737-824', 'B738'],
    ['BOEING', '737-8', 'B38M'],
    ['BOEING', '737-9', 'B39M'],
    ['BOEING', '737-924ER', 'B739'],
    ['BOEING', '767-322', 'B763'],
    ['BOEING', '777-222', 'B772'],
    ['BOEING', '777-232LR', 'B77L'],
    ['BOEING', '777-322ER', 'B77W'],
    ['BOEING', '777-367', 'B773'],
    ['BOEING', '787-9', 'B789'],
    ['AIRBUS', 'A321-231', 'A321'],
    ['AIRBUS', 'A321-271NX', 'A21N'],
    ['AIRBUS SAS', 'A330-941', 'A339'],
    ['AIRBUS', 'A350-941', 'A359'],
    ['BOEING', '757-232', 'B752'],
    ['BOEING', '757-351', 'B753'],
    ['AIRBUS CANADA LP', 'BD-500-1A11', 'BCS3'],
    ['C SERIES AIRCRAFT LTD PTNRSP', 'BD-500-1A10', 'BCS1'],
    ['CANADAIR', 'CL-600-2B19', 'CRJ2'],
    ['BOMBARDIER INC', 'CL-600-2C11', 'CRJ7'],
    ['BOMBARDIER INC', 'CL-600-2D24', 'CRJ9'],
    ['EMBRAER', 'EMB-135KL', 'E135'],
    ['EMBRAER', 'EMB-145', 'E145'],
    ['EMBRAER', 'EMB-145LR', 'E145'],
    ['EMBRAER', 'EMB-145XR', 'E45X'],
    ['EMBRAER', 'ERJ 170-100SU', 'E170'],
    ['YABORA INDUSTRIA AERONAUTICA S', 'ERJ 170-200 LL', 'E175'],
    ['EMBRAER S A', 'ERJ 190-100 IGW', 'E190'],
  ])('%s %s is %s', (maker, model, code) => {
    expect(typeCodeOf(maker, model)).toBe(code);
  });

  it.each([
    ['BOEING', '777F'],
    ['BOEING', '767-300F'],
    ['BOEING', '747-422'],
    ['AIRBUS', 'A330-243F'],
    ['BOEING', '757-24APF'],
    ['BOMBARDIER INC', 'CL-600-2B16'],
    ['EMBRAER', 'EMB-135BJ'],
    ['EMBRAER', 'ERJ 190-100 ECJ'],
    ['EMBRAER S A', 'EMB-545'],
    ['CESSNA', '172S'],
  ])('%s %s isn’t kept', (maker, model) => {
    expect(typeCodeOf(maker, model)).toBeUndefined();
  });
});

describe('an engine', () => {
  it('is named as people say it', () => {
    expect(engineOf('B789', { maker: 'GE', model: 'GENX-1B74/75/', thrust: 76_700 })).toEqual({
      maker: 'GE',
      name: 'GEnx-1B',
      thrust: 76_700,
    });
    expect(engineOf('B738', { maker: 'GE', model: 'CFM56-7B26', thrust: 26_300 })?.maker).toBe(
      'CFM',
    );
    expect(engineOf('B763', { maker: 'P&W', model: 'JT9D-7R4D', thrust: 48_000 })?.name).toBe(
      'JT9D',
    );
    expect(engineOf('E145', { maker: 'ALLISON', model: 'AE 3007A', thrust: 7580 })).toEqual({
      maker: 'Rolls-Royce',
      name: 'AE 3007',
      thrust: 7580,
    });
  });

  it('has no thrust when the registry names only its series', () => {
    const series = { maker: 'CFM INTL', model: 'CFM56 SERIES', thrust: 22_000 };
    expect(engineOf('A320', series)).toMatchObject({
      name: 'CFM56-5',
      thrust: null,
    });
  });

  it('is unknown when it’s not one the type has', () => {
    expect(engineOf('B789', { maker: 'P & W', model: 'PW4000', thrust: 1 })).toBeNull();
    expect(engineOf('B789', { maker: 'LYCOMING', model: 'O-320', thrust: 0 })).toBeNull();
  });
});

describe('the year a plane was built', () => {
  it('is left out when it can’t be right', () => {
    expect(builtIn('B39M', '2021', '2021-01-21')).toBe(2021);
    expect(builtIn('B39M', '2000', '2020-11-30')).toBeNull();
    expect(builtIn('A339', '2022', '2020-04-28')).toBeNull();
    expect(builtIn('B763', '1999', null)).toBe(1999);
    expect(builtIn('B763', '', null)).toBeNull();
  });
});

describe('a plane’s airline', () => {
  it('is who it’s registered to, else told by its tail number when it’s held for another', () => {
    expect(airlineOf('UNITED AIRLINES INC', 'N27965')).toBe('UAL');
    expect(airlineOf('SOME BANK NA TRUSTEE', 'N123UA')).toBe('UAL');
    expect(airlineOf('SOME BANK NA TRUSTEE', 'N27965')).toBeNull();
    expect(airlineOf('A PERSON', 'N123UA')).toBeNull();
  });
});

describe('a Boeing’s customer', () => {
  it('is in its model’s name, where it has one', () => {
    expect(customerModel('BOEING', '737-724')).toBe('737-724');
    expect(customerModel('BOEING', '737-9GPER')).toBe('737-9GPER');
    expect(customerModel('BOEING', '737-800')).toBeNull();
    expect(customerModel('BOEING', '787-9')).toBeNull();
    expect(customerModel('AIRBUS', 'A321-231')).toBeNull();
  });
});

describe('an earlier plane', () => {
  it('is named only when it’s a type that’s known, never as the registry has it', () => {
    expect(earlierTypeOf('CESSNA', '172S')).toMatchObject({
      name: 'Cessna 172',
    });
    // Homebuilts are filed under whoever built them.
    expect(earlierTypeOf('A PERSON', 'RV-6')).toBeUndefined();
    expect(earlierTypeOf('A PERSON', 'SPECIAL')).toBeUndefined();
  });
});

describe('the planes’ file', () => {
  const registry = {
    models:
      '﻿CODE,MFR,MODEL,\r\n13,BOEING ,787-9 ,\r\n14,BOEING ,757-222 ,\r\n20,CESSNA ,172S ,\r\n21,A PERSON ,SPECIAL ,\r\n',
    engines: 'CODE,MFR,MODEL,THRUST,\r\n30,GE ,GENX-1B74/75/ ,76700,\r\n',
    master: [
      'N-NUMBER,SERIAL NUMBER,MFR MDL CODE,ENG MFR MDL,YEAR MFR,NAME,AIR WORTH DATE,MODE S CODE HEX,',
      '27965,37815 ,13,30,2016,UNITED AIRLINES INC ,20160220,A2CB33 ,',
      '1XX,1 ,20,30,2001,A PERSON ,20010101,A00001 ,',
      '101AB, ,13,99,    ,A PERSON , , ,',
      '901FD,2 ,14,99,1990,FEDERAL EXPRESS CORP ,20080101,A00002 ,',
    ].join('\r\n'),
    removed: [
      'N-NUMBER,SERIAL-NUMBER,MFR-MDL-CODE,NAME,CANCEL-DATE,',
      '27965,2 ,20,A PERSON ,19990301,',
      '27965,3 ,20,A PERSON ,19780301,',
      // Not kept: itself, one after it, a type that isn't known, an airliner.
      '27965,37815 ,20,A PERSON ,20100301,',
      '27965,4 ,20,A PERSON ,20200301,',
      '27965,5 ,21,A PERSON ,19900301,',
      '27965,6 ,13,A PERSON ,20140301,',
    ].join('\r\n'),
  };

  it('has the passenger airliners by tail number, with nulls for what’s missing', () => {
    const rows = buildAircraft(registry);
    expect(rows.map((row) => row.slice(0, 11))).toEqual([
      ['N101AB', 'B789', null, null, null, null, null, null, null, null, null],
      [
        'N27965',
        'B789',
        2016,
        '2016-02-20',
        '37815',
        'A2CB33',
        'GE',
        'GEnx-1B',
        76_700,
        'UAL',
        null,
      ],
    ]);
    expect(rows[0]).toHaveLength(COLUMNS.length);
  });

  it('has the planes a tail number was on before, the first of them first', () => {
    const [none, some] = buildAircraft(registry).map((row) => row.at(-1));
    expect(none).toEqual([]);
    expect(some).toEqual([
      ['Cessna 172', 'Cessna 172', 'HIGH_WING', 8.2, false, 1978],
      ['Cessna 172', 'Cessna 172', 'HIGH_WING', 8.2, false, 1999],
    ]);
  });

  it('never has who a plane is registered to', () => {
    expect(JSON.stringify(buildAircraft(registry))).not.toMatch(/PERSON|UNITED|FEDERAL/u);
  });

  it('isn’t built from a file whose layout changed', () => {
    expect(() => buildAircraft({ ...registry, models: 'CODE,MAKER\n1,BOEING\n' })).toThrow(
      'no column MFR',
    );
  });
});
