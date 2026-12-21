export interface StoredUser {
  userId: string;
  email: string | null;
}

/**
 * Read "who is signed in" from the session supabase-js keeps in localStorage, without any
 * network call (brief 03): an expired access token still means signed in. Refreshing is
 * supabase-js's job, and a failed refresh only signs out when the server really rejects it.
 */
export function readStoredUser(storage: Pick<Storage, 'getItem'>, key: string): StoredUser | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const user = (parsed as { user?: { id?: unknown; email?: unknown } }).user;
    if (typeof user?.id !== 'string' || user.id === '') return null;
    return { userId: user.id, email: typeof user.email === 'string' ? user.email : null };
  } catch {
    return null;
  }
}
