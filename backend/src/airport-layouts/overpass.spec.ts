import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { overpassFetch, overpassRefusal } from './guard.js';
import { type Fetcher, fetchFeatures, overpassQuery } from './overpass.js';

const REAL = 'https://overpass-api.de/api/interpreter';
const STUB = 'http://127.0.0.1:9/api/interpreter';

/** A fetch answering `body` with `status`, and the requests it was given. */
function stub(body: unknown, status = 200) {
  const asked: { url: string; init: RequestInit; query: string | null }[] = [];
  const fetcher: Fetcher = (url, init) => {
    const form = new URLSearchParams(typeof init.body === 'string' ? init.body : '');
    asked.push({ url, init, query: form.get('data') });
    return Promise.resolve(Response.json(body, { status }));
  };
  return { fetcher, asked };
}

describe('the Overpass query', () => {
  it('asks for the layout’s kinds inside the aerodrome with that ICAO code, with geometry and metadata', () => {
    const query = overpassQuery('KJFK');
    expect(query).toContain('[timeout:180]');
    expect(query).toContain('area["aeroway"="aerodrome"]["icao"="KJFK"]');
    expect(query).toContain(
      'nwr["aeroway"~"^(terminal|gate|parking_position|jet_bridge|apron|runway|taxiway)$"](area.airport)',
    );
    expect(query).toContain('out geom meta;');
  });

  it('asks for the doors, stations and taxi ranks round the terminals', () => {
    const query = overpassQuery('KJFK');
    expect(query).toContain('wr.layout["aeroway"="terminal"]->.terminals;');
    expect(query).toContain('node["entrance"~"^(yes|main)$"](around.terminals:20);');
    expect(query).toContain('nwr["railway"~"^(station|halt|tram_stop)$"](around.terminals:300);');
    expect(query).toContain('nwr["amenity"="taxi"](around.terminals:300);');
  });

  it('keeps only a code’s letters and digits', () => {
    expect(overpassQuery('KJ"FK')).toContain('["icao"="KJFK"]');
  });
});

describe('fetchFeatures', () => {
  it('posts the query, naming Deplane and its version, and reads the answer', async () => {
    const { fetcher, asked } = stub(OVERPASS_FIXTURE);
    const answer = await fetchFeatures(fetcher, { url: STUB, version: '1.2.3' }, 'KJFK');
    expect(answer.elements.length).toBe(OVERPASS_FIXTURE.elements.length);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.url).toBe(STUB);
    expect(asked[0]?.init.method).toBe('POST');
    expect(asked[0]?.init.headers).toMatchObject({
      'User-Agent': 'Deplane/1.2.3 (+https://deplane.me)',
    });
    expect(asked[0]?.query).toBe(overpassQuery('KJFK'));
  });

  it('fails on a refusal, a partial answer or an empty one', async () => {
    const request = { url: STUB, version: '1' };
    await expect(fetchFeatures(stub({}, 429).fetcher, request, 'KJFK')).rejects.toThrow(
      'Overpass answered 429',
    );
    const partial = {
      elements: OVERPASS_FIXTURE.elements,
      remark: 'runtime error: Query timed out',
    };
    await expect(fetchFeatures(stub(partial).fetcher, request, 'KJFK')).rejects.toThrow('gave up');
    await expect(fetchFeatures(stub({ elements: [] }).fetcher, request, 'KJFK')).rejects.toThrow(
      'nothing for KJFK',
    );
    await expect(fetchFeatures(stub({ nope: 1 }).fetcher, request, 'KJFK')).rejects.toThrow(
      'elements',
    );
  });
});

describe('the guard', () => {
  it('never lets the app’s fetch reach Overpass itself under tests: it fails before fetching', async () => {
    const real = vi.spyOn(globalThis, 'fetch');
    try {
      await expect(
        fetchFeatures(overpassFetch(), { url: REAL, version: '1' }, 'KJFK'),
      ).rejects.toThrow('refused under tests and CI');
      expect(real).not.toHaveBeenCalled();
    } finally {
      real.mockRestore();
    }
  });

  it('lets it reach a stub on this machine', async () => {
    const real = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(OVERPASS_FIXTURE));
    try {
      await fetchFeatures(overpassFetch(), { url: STUB, version: '1' }, 'KJFK');
      expect(real).toHaveBeenCalledTimes(1);
    } finally {
      real.mockRestore();
    }
  });

  it('refuses anything but this machine under tests, and nothing otherwise', () => {
    expect(overpassRefusal(REAL, true)).toContain('refused');
    expect(overpassRefusal('not a url', true)).toContain('refused');
    expect(overpassRefusal(STUB, true)).toBeUndefined();
    expect(overpassRefusal('http://localhost:8080/', true)).toBeUndefined();
    expect(overpassRefusal(REAL, false)).toBeUndefined();
  });
});
