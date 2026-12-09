import { findUser, type ListedUser, shortId, usersReport } from './admin.js';

const OWNER_ID = '0f1e2d3c-0000-4000-8000-000000000001';
const DALE_ID = '9a8b7c6d-0000-4000-8000-000000000002';
const OLD_ID = '9a8b1111-0000-4000-8000-000000000003';

const user = (over: Partial<ListedUser>): ListedUser => ({
  id: OWNER_ID,
  name: 'Owner',
  role: 'owner',
  createdAt: new Date('2026-11-01T10:00:00Z'),
  disabledAt: null,
  flights: 0,
  keys: [],
  ...over,
});

const disabled = user({
  id: OLD_ID,
  name: 'dale',
  role: 'member',
  disabledAt: new Date('2026-12-09T00:00:00Z'),
});
const rows = [user({}), user({ id: DALE_ID, name: 'Dale', role: 'member' }), disabled];

describe('findUser', () => {
  it('finds a user by id, by the start of it, or by name in any case', () => {
    expect(findUser(rows, OWNER_ID)).toEqual({ user: rows[0] });
    expect(findUser(rows, shortId(DALE_ID))).toEqual({ user: rows[1] });
    expect(findUser(rows, ' OWNER ')).toEqual({ user: rows[0] });
  });

  it('refuses a name or an id start that is more than one, saying which', () => {
    const found = findUser(rows, 'Dale');
    expect(found).toEqual({
      error:
        'More than one user is "Dale": 9a8b7c6d (active), 9a8b1111 (disabled). Name one by its id.',
    });
    expect(JSON.stringify(findUser(rows, '9a8b'))).toContain('More than one user is');
  });

  it('refuses nothing, too little of an id, and no one', () => {
    expect(findUser(rows, '  ')).toEqual({ error: 'Name a user: their id, or their name.' });
    expect(JSON.stringify(findUser(rows, '9a8'))).toContain('No user is');
    expect(JSON.stringify(findUser(rows, 'Sam'))).toContain('No user is');
  });
});

describe('usersReport', () => {
  it('prints each user, their keys, and whose a key with no user is', () => {
    const text = usersReport([
      user({
        flights: 3,
        keys: [{ id: 'abcdef12-3456', name: 'phone: iPhone', implicit: true }],
      }),
      disabled,
    ]);
    expect(text.split('\n')).toEqual([
      '0f1e2d3c  owner   Owner',
      `    3 saved flight(s), 1 live key(s), created 2026-11-01, id ${OWNER_ID}`,
      '    key abcdef12  phone: iPhone  (no user: the owner’s)',
      '9a8b1111  member  dale, disabled 2026-12-09',
      `    0 saved flight(s), 0 live key(s), created 2026-11-01, id ${OLD_ID}`,
      '    no live keys',
    ]);
  });

  it('says so when there are no users', () => {
    expect(usersReport([])).toContain('No users');
  });
});
