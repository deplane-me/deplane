// JFK's gates by terminal, for the mock's JFK flights (airports.ts,
// scenarios.ts): real ones, so a mock JFK flight's gate is on the server's
// layout of JFK (src/airport-layouts/). Gate numbers are public facts; each
// was checked against OpenStreetMap's JFK as the server serves it
// (2026-12-12), keeping only refs a flight's gate matches exactly (not
// "31 A,B,C,D" or "3 A-B").

/** `from` to `to` with `prefix` before each, less `skip`: B20, B22, … */
const run = (prefix: string, from: number, to: number, skip: number[] = []): string[] =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index)
    .filter((number) => !skip.includes(number))
    .map((number) => `${prefix}${String(number)}`);

/** Terminal ("1", "4", "5", "8", as FlightAware names them) → its gates. */
export const JFK_GATES: Record<string, readonly string[]> = {
  '1': ['1A', '1B', '2A', '2B', '5A', '5B', '7A', '7B', '8A', '8B', '9', '11'],
  '4': [...run('A', 2, 12), ...run('B', 20, 49, [21, 23, 40, 45])],
  '5': run('', 501, 530, [513]),
  '8': [...run('', 1, 8), '10', '12', '14', '16', '18', '20', ...run('', 32, 47)],
};
