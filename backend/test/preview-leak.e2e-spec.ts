import { airportLayouts } from '../src/airport-layouts/airport-layouts.table.js';
import { normalizeLayout } from '../src/airport-layouts/normalize.js';
import { OverpassAnswer } from '../src/airport-layouts/overpass.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';
import { notRefused, outcomes, outside, rootFields, sender } from './support/schema-fields.js';

// Nothing leaks from a Preview Server (src/preview/preview.ts): every Query
// and Mutation field of the schema as served (introspected, not listed by
// hand, so a field added later is run too) is called with the least it needs
// to run, as a sandboxed phone (X-Deplane-Device, no key), as the shared
// preview with no key at all (the web UI, OPEN_ACCESS) and with a key. Only
// the fields below answer; every other one is FORBIDDEN with previewOnly,
// before it reads its arguments, so it can't answer data or tell what exists
// (NOT_FOUND, BAD_INPUT). A new field a phone needs goes in both lists, here
// and PREVIEW_SERVER_FIELDS, on purpose; one only a sandbox may use (it acts
// on the caller's own sandbox), here and SANDBOX_FIELDS. A field on a type
// below the root (Airport.layout, Departure.gatePlace, terminalPlace, usualTerminal)
// comes with the root field it's reached through, as the last test checks
// for the layouts.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '10000';
  process.env.PREVIEW_ONLY = 'on';
  process.env.OPEN_ACCESS = 'on';
  process.env.PREVIEW_PER_DEVICE_PER_MINUTE = '10000';
  process.env.PREVIEW_PER_IP_PER_MINUTE = '10000';
});

const DEVICE = '14379373bafb116ad14b757a3cd2bdc9';

/** What a phone may use on a Preview Server, in its sandbox or the shared preview. */
const ALLOWED: ReadonlySet<string> = new Set([
  'Query.myFlights',
  'Query.flight',
  'Query.flightsByNumber',
  'Query.flightsByRoute',
  'Query.airportConditions',
  'Query.pushStatus',
  'Query.pushRegistration',
  'Query.viewer',
  'Query.serverInfo',
  'Query.setupStatus',
  'Mutation.addFlight',
  'Mutation.removeFlight',
  'Mutation.setFlightForFriend',
  'Mutation.setLeaveBy',
  'Mutation.registerDevice',
  'Mutation.setDeviceNotify',
  'Mutation.removeDevice',
  'Mutation.registerLiveActivity',
  'Mutation.endLiveActivity',
  'Mutation.testNotification',
  'Mutation.sendTestNotification',
  'Mutation.reportClientEvents',
]);

/** And only from a sandbox: the mock's controls, on the caller's own sandbox (src/preview/controls.service.ts). */
const IN_A_SANDBOX: ReadonlySet<string> = new Set([
  ...ALLOWED,
  'Query.mockClock',
  'Query.mockScenarios',
  'Mutation.setMockClock',
  'Mutation.startMockJourney',
  'Mutation.resetMockWorld',
]);

describe('a Preview Server answers only what a phone uses (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const callers = {
    'a sandbox (X-Deplane-Device, no key)': {
      as: (app: TestApp) => sender(app, { 'X-Deplane-Device': DEVICE }),
      allowed: IN_A_SANDBOX,
    },
    'the shared preview, no key (OPEN_ACCESS)': {
      as: (app: TestApp) => sender(app, {}),
      allowed: ALLOWED,
    },
    'the shared preview, with a key': {
      as: (app: TestApp) => sender(app, { Authorization: `Bearer ${app.key}` }),
      allowed: ALLOWED,
    },
  };

  it.each(Object.entries(callers))('as %s', async (_who, { as, allowed }) => {
    const send = as(t);
    const fields = await rootFields(send, DEVICE);
    // The introspection found the schema: some of both kinds.
    expect(fields.length).toBeGreaterThan(40);
    const answered = await outcomes(send, fields);
    // Every field not allowed is refused as a Preview Server refuses…
    const refused = outside(answered, allowed);
    expect(refused).toEqual(
      Object.fromEntries(Object.keys(refused).map((name) => [name, 'FORBIDDEN+previewOnly'])),
    );
    // …and every allowed one answers (data, or an answer about its arguments), never that.
    expect(notRefused(answered)).toEqual([...allowed].toSorted());
    expect(Object.values(answered)).not.toContain('INTERNAL_SERVER_ERROR');
  });

  // Not root fields, so not in the lists: a phone gets them inside its flights.
  it.each(Object.entries(callers))(
    'as %s, answers the airport layouts and gate places in a flight',
    async (_who, { as }) => {
      const { layout, dataAsOf } = normalizeLayout(OverpassAnswer.parse(OVERPASS_FIXTURE));
      await t.app
        .get(Database)
        .db.insert(airportLayouts)
        .values({ icao: 'KJFK', layout, dataAsOf, fetchedAt: t.clock.now() });
      const response = await as(t)({
        query: `{ flightsByNumber(airline: "DL", number: "671", on: "2026-11-27") {
          origin { layout { attribution gates { ref } terminals { name hasGates } } }
          departure { gatePlace { ref match } terminalPlace { name names match } }
          arrival { gatePlace { ref } terminalPlace { name } usualTerminal likelyTerminalPlace { name } }
        } }`,
      });
      expect(response.body).not.toHaveProperty('errors');
      expect(response.body).toMatchObject({
        data: {
          flightsByNumber: [
            {
              origin: {
                layout: {
                  attribution: '© OpenStreetMap contributors',
                  terminals: [
                    { name: 'Terminal 8', hasGates: true },
                    { name: 'Terminal 4', hasGates: true },
                  ],
                },
              },
              departure: {
                gatePlace: { ref: 'B24', match: 'EXACT' },
                terminalPlace: { name: 'Terminal 4', names: ['Terminal 4'], match: 'NUMBERED' },
              },
              arrival: {
                gatePlace: null,
                terminalPlace: null,
                usualTerminal: null,
                likelyTerminalPlace: null,
              },
            },
          ],
        },
      });
    },
  );
});
