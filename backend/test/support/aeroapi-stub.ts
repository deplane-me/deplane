import { createServer, type Server } from 'node:http';

// A stand-in for AeroAPI over HTTP, for the adapter's e2e tests: answers by
// path what a test gives it, and a 404 for anything else. It records each
// request (path, query, key), so a test can check what was asked. What it
// serves is made up for these tests (aeroapi-fixtures.ts).

export interface StubRequest {
  path: string;
  query: Record<string, string>;
  apiKey: string | undefined;
}

export interface Answer {
  status?: number;
  body: unknown;
}

const NOT_FOUND = { title: 'Not found', reason: 'NOT_FOUND', detail: '', status: 404 };

export class AeroApiStub {
  readonly requests: StubRequest[] = [];
  private readonly answers = new Map<string, Answer>();
  private server: Server | undefined;

  constructor(private readonly prefix = '/aeroapi') {}

  /** Answers GET {prefix}{path} with this. */
  on(path: string, answer: Answer): this {
    this.answers.set(path, answer);
    return this;
  }

  start(port: number): Promise<void> {
    this.server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://stub');
      const path = decodeURIComponent(url.pathname.slice(this.prefix.length));
      const key = request.headers['x-apikey'];
      this.requests.push({
        path,
        query: Object.fromEntries(url.searchParams),
        apiKey: Array.isArray(key) ? key[0] : key,
      });
      const answer = this.answers.get(path) ?? { status: 404, body: NOT_FOUND };
      response.writeHead(answer.status ?? 200, {
        'Content-Type': 'application/json; charset=UTF-8',
      });
      response.end(JSON.stringify(answer.body));
    });
    return new Promise((resolve) => {
      this.server?.listen(port, '127.0.0.1', () => {
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server === undefined) {
        resolve();
        return;
      }
      this.server.close(() => {
        resolve();
      });
    });
  }

  reset(): void {
    this.requests.length = 0;
    this.answers.clear();
  }

  paths(): string[] {
    return this.requests.map((request) => request.path);
  }
}
