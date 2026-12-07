import { nameOf, parseRouteUrls, routesOf, routeUrlsProblem, dataSourcesOf } from './routes.js';

describe('routes', () => {
  const none = {
    publicUrl: undefined,
    routeLabel: 'Local network',
    routeUrls: undefined,
    ticket: null,
  };

  it('lists PUBLIC_URL, then ROUTE_URLS in order, then the Iroh ticket', () => {
    expect(
      routesOf({
        publicUrl: 'https://deplane.home.example.com/',
        routeLabel: 'Local network',
        routeUrls: 'Home network=http://10.0.0.5:3000,Office=https://deplane.office.example/',
        ticket: 'endpointabc',
      }),
    ).toEqual([
      { kind: 'URL', address: 'https://deplane.home.example.com', label: 'Local network' },
      { kind: 'URL', address: 'http://10.0.0.5:3000', label: 'Home network' },
      { kind: 'URL', address: 'https://deplane.office.example', label: 'Office' },
      { kind: 'IROH', address: 'endpointabc', label: 'Pairing' },
    ]);
  });

  it('labels PUBLIC_URL with ROUTE_LABEL, and lists none with nothing set', () => {
    expect(routesOf({ ...none, publicUrl: 'https://a.example', routeLabel: 'VPN' })).toEqual([
      { kind: 'URL', address: 'https://a.example', label: 'VPN' },
    ]);
    expect(routesOf(none)).toEqual([]);
    expect(routesOf({ ...none, ticket: 'endpointabc' })).toEqual([
      { kind: 'IROH', address: 'endpointabc', label: 'Pairing' },
    ]);
  });

  it('lists an address given twice once, where it first appears', () => {
    expect(
      routesOf({ ...none, publicUrl: 'https://a.example', routeUrls: 'Again=https://a.example/' }),
    ).toEqual([{ kind: 'URL', address: 'https://a.example', label: 'Local network' }]);
  });

  it('parses ROUTE_URLS leniently about spaces and a trailing comma, and splits at the first =', () => {
    expect(parseRouteUrls(' A = http://a.example , B=http://b.example/?x=1, ')).toEqual([
      { kind: 'URL', address: 'http://a.example', label: 'A' },
      { kind: 'URL', address: 'http://b.example/?x=1', label: 'B' },
    ]);
    expect(parseRouteUrls(' , ')).toEqual([]);
    expect(parseRouteUrls('')).toEqual([]);
  });

  it('says what’s wrong with a ROUTE_URLS that doesn’t parse', () => {
    expect(routeUrlsProblem('A=http://a.example')).toBeUndefined();
    expect(routeUrlsProblem('http://a.example')).toMatch(/is not label=url/u);
    expect(routeUrlsProblem('=http://a.example')).toMatch(/needs a label/u);
    expect(routeUrlsProblem('A=ftp://a.example')).toMatch(/not an http or https URL/u);
    expect(routeUrlsProblem('A=not a url')).toMatch(/not an http or https URL/u);
  });
});

describe('dataSources', () => {
  it('offers live only with real flight data, preview always, mock while it’s on', () => {
    expect(dataSourcesOf({ realFlightData: true, mock: true })).toEqual([
      'LIVE',
      'PREVIEW',
      'MOCK',
    ]);
    expect(dataSourcesOf({ realFlightData: false, mock: true })).toEqual(['PREVIEW', 'MOCK']);
    expect(dataSourcesOf({ realFlightData: true, mock: false })).toEqual(['LIVE', 'PREVIEW']);
    expect(dataSourcesOf({ realFlightData: false, mock: false })).toEqual(['PREVIEW']);
  });
});

describe('name', () => {
  it('is SERVER_NAME, else the platform’s', () => {
    expect(nameOf('Homelab', 'kubernetes')).toBe('Homelab');
    expect(nameOf(undefined, 'kubernetes')).toBe('Kubernetes');
    expect(nameOf(undefined, 'docker')).toBe('Docker');
    expect(nameOf('  ', 'macos')).toBe('Mac');
    expect(nameOf(undefined, 'other')).toBe('Deplane');
  });
});
