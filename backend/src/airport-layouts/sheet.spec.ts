import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { normalizeLayout } from './normalize.js';
import { sheetHtml } from './sheet.js';

const { layout } = normalizeLayout(OVERPASS_FIXTURE);

describe('sheetHtml', () => {
  it('draws each airport: terminals with gates lit and named, gates outside one in red, the credit', () => {
    const html = sheetHtml([{ icao: 'KJFK', layout }]);
    expect(html).toContain('<figcaption>KJFK: 12 gates</figcaption>');
    expect(html).toContain('>Terminal 4</text>');
    expect(html).toContain('>Terminal 8</text>');
    // One gate (Z9) is in no terminal.
    expect(html.match(/fill="#e5484d"/gu)).toHaveLength(1);
    expect(html).toContain('© OpenStreetMap contributors');
  });

  it('escapes names', () => {
    const odd = {
      ...layout,
      terminals: layout.terminals.map((area) => ({ ...area, name: 'A & <B>' })),
      gates: layout.gates.map((gate) => ({ ...gate, terminal: 'A & <B>' })),
    };
    expect(sheetHtml([{ icao: 'KJFK', layout: odd }])).toContain('A &amp; &lt;B&gt;');
  });
});
