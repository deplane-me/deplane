import { PREVIEW, isPreview, LIVE, MOCK, dataSourceFrom } from './data-source.js';
import { FlightsError } from './errors.js';

describe('the data source a request asks for', () => {
  it.each([
    [undefined, LIVE],
    ['', LIVE],
    ['live', LIVE],
    [' Live ', LIVE],
    ['preview', PREVIEW],
    ['PREVIEW', PREVIEW],
    [['preview'], PREVIEW],
    ['mock', MOCK],
    [' Mock ', MOCK],
  ])('reads %j as %s', (header, dataSource) => {
    expect(dataSourceFrom(header)).toBe(dataSource);
  });

  it('refuses anything else as BAD_INPUT, saying what it can be', () => {
    // Preview's old name is gone with the app builds that sent it.
    expect(() => dataSourceFrom('demo')).toThrow(FlightsError);
    expect(() => dataSourceFrom('staging')).toThrow(
      new FlightsError(
        'BAD_INPUT',
        'X-Flights-Mode can be “live”, “preview” or “mock”, not “staging”.',
      ),
    );
    expect(() => dataSourceFrom(['preview', 'live'])).toThrow(FlightsError);
    // A device's own data source is for a preview server later, not a header value now.
    expect(() => dataSourceFrom('preview:phone')).toThrow(FlightsError);
  });

  it('knows a preview data source, its own and any per-device one', () => {
    expect(isPreview(PREVIEW)).toBe(true);
    expect(isPreview('preview:3f2a')).toBe(true);
    expect(isPreview(LIVE)).toBe(false);
    // The AeroAPI mock's data source is AeroAPI's adapter, priced as live is: not a preview.
    expect(isPreview(MOCK)).toBe(false);
    expect(isPreview('previewing')).toBe(false);
  });
});
