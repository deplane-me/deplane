import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Connection, Endpoint } from '@number0/iroh';

import { AppModule } from '../src/app.module.js';
import { setUp } from '../src/app.setup.js';
import { ApiKeysService } from '../src/core/api-keys/index.js';
import { IrohService } from '../src/iroh/iroh.service.js';
import { ALPN, iroh, IrohBinder } from '../src/iroh/native.js';
import { runPair } from '../src/pairing/cli.js';
import {
  exchange,
  httpRequest,
  localBinder,
  localEndpoint,
  parseResponse,
} from './support/iroh.js';

// The app over Iroh (IROH-CONTRACT.md), as the phone uses it: a second
// endpoint connects to the app's, opens a stream per request, writes the raw
// HTTP/1.1 request and reads the raw answer. No network: both endpoints are
// on 127.0.0.1, with no relay or discovery (support/iroh.ts), and the phone
// dials the app's full address rather than looking the ticket's id up.
// OPEN_ACCESS on, as platforms/kubernetes/ runs it: it lets a keyless request in over
// HTTP, never over Iroh.
vi.hoisted(() => {
  process.env.IROH = 'on';
  process.env.OPEN_ACCESS = 'on';
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

async function startIrohApp(): Promise<NestExpressApplication> {
  const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(IrohBinder)
    .useValue(localBinder)
    .compile();
  const app = setUp(moduleFixture.createNestApplication<NestExpressApplication>());
  // Listening, as in production: the streams go to this server's port.
  await app.listen(0, '127.0.0.1');
  return app;
}

const IROH_QUERY = JSON.stringify({
  query: '{ iroh { enabled endpointId connections { direct relay } } }',
});

/** A pairing code's redeem (POST /api/pair), as the phone sends it: no key. */
const redeem = (body: Record<string, unknown>) =>
  httpRequest('POST', '/api/pair', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

interface IrohAnswer {
  data: {
    iroh: {
      enabled: boolean;
      endpointId: string;
      connections: { direct: number; relay: number };
    };
  };
}

describe('the app over Iroh (e2e)', () => {
  let app: NestExpressApplication;
  let phone: Endpoint;
  let connection: Connection;
  let key: string;

  const graphql = (body: string, bearer = key) =>
    httpRequest('POST', '/graphql', {
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body,
    });

  beforeAll(async () => {
    app = await startIrohApp();
    ({ key } = await app.get(ApiKeysService).create({ name: 'phone', scopes: ['flights'] }));
    phone = await localEndpoint();
    const address = app.get(IrohService).address();
    if (address === undefined) {
      throw new Error('The app bound no Iroh endpoint');
    }
    connection = await phone.connect(address, ALPN);
  });

  afterAll(async () => {
    await phone.close();
    await app.close();
  });

  it('answers GET /health on a stream', async () => {
    const response = parseResponse(await exchange(connection, httpRequest('GET', '/health')));
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ status: 'ok', apiVersion: 1 });
  });

  it('answers GET /api/info on a stream with no key: what an unpaired app asks first', async () => {
    const response = parseResponse(await exchange(connection, httpRequest('GET', '/api/info')));
    expect(response.status).toBe(200);
    const info: unknown = JSON.parse(response.body);
    // api-version.e2e-spec.ts has the release and the rest over HTTP.
    expect(info).toMatchObject({ apiVersion: 1, oldestApiVersion: 1, build: 'unknown' });
    expect(info).toHaveProperty('release');
  });

  it('answers GraphQL with the API key, as over HTTPS; its ticket is the endpoint id alone', async () => {
    const response = parseResponse(await exchange(connection, graphql(IROH_QUERY)));
    expect(response.status).toBe(200);
    // The answer is what the server parsed from JSON.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const { data } = JSON.parse(response.body) as IrohAnswer;
    const { ticket, ...answered } = app.get(IrohService).info();
    expect(data.iroh).toEqual(answered);
    expect(data.iroh.enabled).toBe(true);
    expect(ticket).toMatch(/^endpoint[a-z0-9]+$/u);
    // This test's own connection, on 127.0.0.1 with no relay: direct.
    expect(data.iroh.connections.direct).toBeGreaterThanOrEqual(1);
    expect(data.iroh.connections.relay).toBe(0);
    // The ticket is the id alone (no relay, no addresses): what discovery finds.
    const { EndpointTicket } = await iroh();
    const addr = EndpointTicket.fromString(String(ticket)).endpointAddr();
    expect(addr.id().toString()).toBe(data.iroh.endpointId);
    expect(addr.directAddresses()).toEqual([]);
    expect(addr.relayUrl()).toBeNull();
  });

  it('leaves auth to the HTTP path: a wrong key is its 401', async () => {
    const response = parseResponse(await exchange(connection, graphql(IROH_QUERY, 'sk_wrong')));
    expect(response.status).toBe(401);
    expect(response.body).toContain('UNAUTHENTICATED');
  });

  it('wants a key over Iroh even with OPEN_ACCESS=on, which lets the same request in over HTTP', async () => {
    const keyless = httpRequest('POST', '/graphql', {
      headers: { 'Content-Type': 'application/json' },
      body: IROH_QUERY,
    });
    const overIroh = parseResponse(await exchange(connection, keyless));
    expect(overIroh.status).toBe(401);
    expect(overIroh.body).toContain('UNAUTHENTICATED');
    const overHttp = await fetch(`${await app.getUrl()}/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: IROH_QUERY,
    });
    expect(overHttp.status).toBe(200);
  });

  it('serves many streams on one connection at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => exchange(connection, graphql(IROH_QUERY))),
    );
    expect(answers.map((raw) => parseResponse(raw).status)).toEqual(
      Array.from({ length: 8 }, () => 200),
    );
  });

  it('streams GET /api/events as it’s written: the change feed reaches the phone live', async () => {
    const bi = await connection.openBi();
    const request = httpRequest('GET', '/api/events', {
      headers: { Authorization: `Bearer ${key}`, 'X-Flights-Mode': 'preview' },
    });
    await bi.send.writeAll([...Buffer.from(request)]);
    await bi.send.finish();
    let text = '';
    const until = async (pattern: RegExp) => {
      while (!pattern.test(text)) {
        text += Buffer.from(await bi.recv.read(64 << 10)).toString();
      }
    };
    // The head and the first comment, while the response is still open.
    await until(/: connected\n\n/u);
    expect(text).toMatch(/^HTTP\/1\.1 200 /u);
    // A preview save after it opened (over HTTP) comes through on the same stream.
    const saved = await fetch(`${await app.getUrl()}/graphql`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'X-Flights-Mode': 'preview',
      },
      body: JSON.stringify({
        query: 'mutation { addFlight(id: "UAL2113-KSFO-2026-11-27") { id } }',
      }),
    });
    expect(saved.status).toBe(200);
    await until(/event: changed\ndata: \{"topics":\[[^\]]*"flights"/u);
    await bi.recv.stop(0n);
  });

  it('finishes an empty request empty', async () => {
    expect(await exchange(connection, '')).toHaveLength(0);
  });

  it('pairs a phone from the CLI: a code and the same ticket, redeemed over Iroh for a key that works there', async () => {
    const out: string[] = [];
    const err: string[] = [];
    await runPair(['--name', 'second phone'], {
      out: (line: string) => {
        out.push(line);
      },
      err: (line: string) => {
        err.push(line);
      },
    });
    expect(out).toHaveLength(1);
    const [printed] = out;
    const link = new URL(printed);
    expect(link.protocol).toBe('deplane:');
    expect(link.host).toBe('pair');
    expect(link.searchParams.get('ticket')).toBe(app.get(IrohService).info().ticket);
    // No key in the link any more: a code, traded for one.
    expect(link.searchParams.has('key')).toBe(false);
    const code = String(link.searchParams.get('code'));
    expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/u);
    // The QR code, in block characters, and the code; never a key.
    expect(err[0]).toMatch(/[█▀▄]/u);
    expect(err.join('\n')).toContain(code);
    expect(err.join('\n')).not.toMatch(/sk_/u);

    const response = parseResponse(
      await exchange(connection, redeem({ code: code.toLowerCase(), deviceName: 'Second phone' })),
    );
    expect(response.status).toBe(200);
    // The answer is what the server wrote as JSON.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const paired = JSON.parse(response.body) as { apiKey: string; ticket: string; url: null };
    expect(paired.ticket).toBe(app.get(IrohService).info().ticket);
    expect(paired.url).toBeNull();
    expect(paired.apiKey).toMatch(/^sk_/u);
    const asked = parseResponse(await exchange(connection, graphql(IROH_QUERY, paired.apiKey)));
    expect(asked.status).toBe(200);

    // Once only.
    const again = parseResponse(await exchange(connection, redeem({ code })));
    expect(again.status).toBe(400);
    expect(JSON.parse(again.body)).toEqual({ error: 'INVALID_CODE' });
  });

  it('keeps its identity across a restart: the same endpoint id and ticket', async () => {
    const { enabled, endpointId, ticket } = app.get(IrohService).info();
    const again = await startIrohApp();
    try {
      // The identity, not the connections: the new app has none yet.
      expect(again.get(IrohService).info()).toEqual({
        enabled,
        endpointId,
        ticket,
        connections: { direct: 0, relay: 0 },
      });
    } finally {
      await again.close();
    }
  });
});
