import { aboutProvider, realProvider } from './about.js';

describe('a provider as the API names it', () => {
  it('names each adapter as it names itself', () => {
    expect(aboutProvider('aeroapi')).toEqual({ id: 'aeroapi', name: 'FlightAware', madeUp: false });
    expect(aboutProvider('fake')).toEqual({ id: 'fake', name: 'Made-up flights', madeUp: true });
  });

  it('says which real provider a key turns on, made-up flights or not', () => {
    expect(realProvider('aeroapi').name).toBe('FlightAware');
    expect(realProvider('fake').name).toBe('FlightAware');
  });

  it('names one it doesn’t know by its id', () => {
    expect(aboutProvider('other')).toEqual({ id: 'other', name: 'other', madeUp: false });
  });
});
