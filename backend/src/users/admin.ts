// `cli users` (users/cli.ts) as plain functions: finding the user a person
// names, and the users as a person reads them. The work is admin.service.ts's.

/** A live key (not revoked, not expired), as `cli users list` shows it. */
interface ListedKey {
  id: string;
  name: string;
  /** A key with no api_key_users row: the owner's, whoever that is (docs/DESIGN.md, "Users"). */
  implicit: boolean;
}

/** A user as `cli users list` shows them. */
export interface ListedUser {
  id: string;
  name: string;
  role: string;
  createdAt: Date;
  disabledAt: Date | null;
  /** Live flights they have saved. */
  flights: number;
  keys: ListedKey[];
}

/** A change refused: no such user, more than one, or one it can't be done to. */
export class Refused extends Error {}

/** An id's first 8 characters: enough to tell users or keys apart, and to name one. */
export const shortId = (id: string): string => id.slice(0, 8);

/** The fewest characters of an id that name a user. */
const MIN_PREFIX = 4;

/**
 * The user `query` names: their id, the start of it (4 characters or more,
 * as `list` shows 8), or their name, any case. A message saying why for
 * none, or for more than one.
 */
export function findUser<T extends { id: string; name: string; disabledAt: Date | null }>(
  rows: readonly T[],
  query: string,
): { user: T } | { error: string } {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') {
    return { error: 'Name a user: their id, or their name.' };
  }
  const byId = rows.filter(
    (row) =>
      row.id === wanted || (wanted.length >= MIN_PREFIX && row.id.toLowerCase().startsWith(wanted)),
  );
  const matches = byId.length > 0 ? byId : rows.filter((row) => row.name.toLowerCase() === wanted);
  const [only, ...others] = matches;
  if (only === undefined) {
    return { error: `No user is "${query}". \`cli users list\` shows who there is.` };
  }
  if (others.length > 0) {
    const named = matches
      .map((row) => `${shortId(row.id)} (${row.disabledAt === null ? 'active' : 'disabled'})`)
      .join(', ');
    return { error: `More than one user is "${query}": ${named}. Name one by its id.` };
  }
  return { user: only };
}

const day = (at: Date) => at.toISOString().slice(0, 10);

/** One user as a line of the list, and their keys under it. */
function userLines(user: ListedUser): string[] {
  const state = user.disabledAt === null ? '' : `, disabled ${day(user.disabledAt)}`;
  const keys =
    user.keys.length === 0
      ? ['    no live keys']
      : user.keys.map(
          (k) =>
            `    key ${shortId(k.id)}  ${k.name}${k.implicit ? '  (no user: the owner’s)' : ''}`,
        );
  return [
    `${shortId(user.id)}  ${user.role.padEnd(6)}  ${user.name}${state}`,
    `    ${String(user.flights)} saved flight(s), ${String(user.keys.length)} live key(s), created ${day(user.createdAt)}, id ${user.id}`,
    ...keys,
  ];
}

/** The users as `cli users list` prints them, the owner first. */
export function usersReport(users: readonly ListedUser[]): string {
  if (users.length === 0) {
    return 'No users: the migrations have not run.';
  }
  return users.flatMap((user) => userLines(user)).join('\n');
}
