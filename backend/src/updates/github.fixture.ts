import type { Fetcher } from './github.js';

// GitHub's answers, made up, for the update check's specs.

/** A release as GitHub's list has it. */
export const release = (tag: string, published = '2026-12-07T03:17:33Z', extra = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/deplane-me/deplane/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  published_at: published,
  ...extra,
});

/** A fetch that answers each call with the next of `answers`, and keeps what it was asked. */
export function fakeFetch(...answers: (Response | Error)[]) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetcher: Fetcher = (url, init) => {
    // The checker's headers are a plain object.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    asked.push({ url, headers: init.headers as Record<string, string> });
    const answer = answers.shift() ?? new Error('no more answers');
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { fetcher, asked };
}

/** A 200 with `body` as JSON. */
export const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });

export const T0 = new Date('2026-12-21T12:00:00Z');
export const T1 = new Date('2026-12-21T18:00:00Z');
