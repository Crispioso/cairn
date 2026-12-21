import { describe, expect, it } from 'vitest';
import { readStoredUser } from './storedSession';

const store = (value: string | null) => ({ getItem: () => value });

describe('readStoredUser', () => {
  it('reads the user from a stored session, even with an expired token', () => {
    const session = { access_token: 'x', expires_at: 1, user: { id: 'u1', email: 'a@b.test' } };
    expect(readStoredUser(store(JSON.stringify(session)), 'k')).toEqual({
      userId: 'u1',
      email: 'a@b.test',
    });
  });
  it('returns null when nothing is stored or it is malformed', () => {
    expect(readStoredUser(store(null), 'k')).toBeNull();
    expect(readStoredUser(store('not json'), 'k')).toBeNull();
    expect(readStoredUser(store('{}'), 'k')).toBeNull();
    expect(readStoredUser(store('{"user":{"id":""}}'), 'k')).toBeNull();
  });
});
