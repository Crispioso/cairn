import type { Authenticator } from '@powersync/web';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * PowerSync's "authenticator" (the current replacement for a connector's `fetchCredentials`):
 * hands the SDK the user's current Supabase access token.
 */
export function createAuthenticator(client: SupabaseClient): Authenticator {
  return {
    async resolveCredentials() {
      const {
        data: { session },
        error,
      } = await client.auth.getSession();
      if (error || !session) throw error ?? new Error('Not signed in');
      return session.access_token;
    },
    invalidateCredentials() {
      // Token is near expiry or was rejected: ask Supabase for a fresh one. Offline this
      // fails quietly and PowerSync keeps retrying; local reads and writes carry on.
      client.auth.refreshSession().catch(() => {});
    },
  };
}
