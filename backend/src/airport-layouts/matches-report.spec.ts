import { matchesReport } from './matches-report.js';

const row = (airport: string, field: string, outcome: string, shape: string, count: number) => ({
  airport,
  field,
  outcome,
  shape,
  count,
});

describe('matchesReport', () => {
  it('gives each airport’s outcomes by field, with rates, and the top unmatched shapes', () => {
    expect(
      matchesReport([
        row('KJFK', 'gate', 'EXACT', '', 8),
        row('KJFK', 'gate', 'SPLIT', '', 1),
        row('KJFK', 'gate', 'none', 'A-99', 1),
        row('KJFK', 'terminal', 'NUMBERED', '', 4),
        row('KAAA', 'usual-terminal', 'none', 'A', 2),
      ]),
    ).toBe(
      [
        'KAAA:',
        '  usual-terminal     2: none 2 (100%)',
        '  unmatched shapes: usual-terminal "A" ×2',
        'KJFK:',
        '  gate              10: EXACT 8 (80%), SPLIT 1 (10%), none 1 (10%)',
        '  terminal           4: NUMBERED 4 (100%)',
        '  unmatched shapes: gate "A-99" ×1',
      ].join('\n'),
    );
    expect(matchesReport([])).toBe('No matches counted yet.');
  });
});
