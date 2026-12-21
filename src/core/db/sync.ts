import { supabase } from '../auth/supabase';
import { createAuthenticator } from './connector';
import { db } from './powersync';
import { createUploader } from './uploader';

export function connectSync() {
  return db.connect({
    powerSyncEndpoint: import.meta.env.VITE_POWERSYNC_URL,
    authenticator: createAuthenticator(supabase),
    upload: createUploader(supabase),
  });
}

export async function pendingUploadCount(): Promise<number> {
  const row = await db.getOptional<{ n: number }>('SELECT COUNT(*) AS n FROM ps_crud');
  return row?.n ?? 0;
}

/**
 * Sign out. `disconnectAndClear()` wipes the local database, queued writes included, so the
 * caller must confirm first when anything hasn't uploaded yet.
 */
export async function signOut(confirmDataLoss: (pending: number) => boolean): Promise<boolean> {
  const pending = await pendingUploadCount();
  if (pending > 0 && !confirmDataLoss(pending)) return false;
  await db.disconnectAndClear();
  await supabase.auth.signOut();
  return true;
}
