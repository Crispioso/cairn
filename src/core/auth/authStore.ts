import { useSyncExternalStore } from 'react';
import { readStoredUser, type StoredUser } from './storedSession';
import { SUPABASE_STORAGE_KEY, supabase } from './supabase';

let current: StoredUser | null = readStoredUser(localStorage, SUPABASE_STORAGE_KEY);
const listeners = new Set<() => void>();

function set(next: StoredUser | null) {
  if (next?.userId === current?.userId && next?.email === current?.email) return;
  current = next;
  listeners.forEach((l) => l());
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') set(null);
  // A null session on INITIAL_SESSION/TOKEN_REFRESHED can mean "couldn't refresh while
  // offline", which is not a sign-out. Only SIGNED_OUT (a real rejection) clears the user.
  else if (session) set({ userId: session.user.id, email: session.user.email ?? null });
});

/** The signed-in user according to the stored session. Never waits for the network. */
export function getCurrentUser(): StoredUser | null {
  return current;
}

export function useCurrentUser(): StoredUser | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
