// How the update check talks to GitHub's API (update-check.ts, release-commit.ts):
// the repo, the headers every request sends, and what a failure means in words.

/** This repo on GitHub's API. */
export const REPO_API = 'https://api.github.com/repos/deplane-me/deplane';

/** How long a request to GitHub may take. */
export const TIMEOUT_MS = 10_000;

/**
 * Every request to GitHub's API sends these, and nothing else about the
 * server. The User-Agent is a fixed "deplane-server", which GitHub requires.
 */
export const HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'deplane-server',
};

/** `fetch`, or a test's stand-in. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Why a request failed, in words: its cause's (ENOTFOUND …) when it has one. */
export function failureOf(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') {
      return 'GitHub didn’t answer in time.';
    }
    return `GitHub couldn’t be reached: ${error.cause instanceof Error ? error.cause.message : error.message}.`;
  }
  return `GitHub couldn’t be reached: ${String(error)}.`;
}

/** What a refusal from GitHub means, in words. */
export function refusalOf(response: Response): string {
  const limited =
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
  return limited
    ? 'GitHub’s rate limit for this address is used up (60 requests an hour without a sign-in); it will be tried again later.'
    : `GitHub answered ${response.status}.`;
}
