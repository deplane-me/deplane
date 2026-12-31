import { builtFor, placeOnLine } from './aircraft-past.js';
import { registeredPlane } from './aircraft-registry.js';

describe('a plane’s past', () => {
  it('has the planes its tail number was on before, the first of them first', () => {
    expect(registeredPlane('N13716', 'B737')?.earlier).toEqual([
      {
        name: 'Douglas DC-2',
        shortName: 'DC-2',
        shape: 'PROPLINER',
        lengthMeters: 18.9,
        notable: true,
        until: 1943,
      },
      expect.objectContaining({
        name: 'Cessna 172',
        notable: false,
        until: 1989,
      }),
    ]);
  });

  it('has who it was built for, unless that’s who flies it', () => {
    const continental = { customerModel: '737-724' };
    expect(builtFor(continental, 'UAL')).toEqual({
      customer: 'Continental',
      code: '24',
      model: '737-724',
      joinedYear: 2010,
    });
    // Continental didn't become part of Delta.
    expect(builtFor(continental, 'DAL')?.joinedYear).toBeNull();
    const lionAir = { customerModel: '737-9GPER' };
    expect(builtFor(lionAir, 'DAL')).toMatchObject({
      customer: 'the Lion Air group',
      code: 'GP',
    });
    expect(builtFor({ customerModel: '737-832' }, 'DAL')).toBeNull();
    expect(builtFor({ customerModel: '737-8ZZ' }, 'DAL')).toBeNull();
    expect(builtFor({ customerModel: null }, 'DAL')).toBeNull();
  });

  it('has about where it came on the A320 line', () => {
    const a321 = { typeCode: 'A321', built: 2014, serialNumber: '6094' };
    expect(placeOnLine(a321)).toEqual({ about: 6100, newest: 13_600 });
    expect(placeOnLine({ ...a321, typeCode: 'A332' })).toBeNull();
    expect(placeOnLine({ ...a321, built: null })).toBeNull();
    // The registry's serial or year is wrong.
    expect(placeOnLine({ ...a321, built: 2006 })).toBeNull();
    expect(placeOnLine({ ...a321, serialNumber: '94' })).toBeNull();
  });
});
