import { useQuery, useStatus } from '@powersync/react';
import { useEffect, useState } from 'react';
import { requestPersistentStorage } from '../../core/pwa/storage';
import { signOut } from '../../core/db/sync';
import { vfs } from '../../core/db/powersync';
import { useCurrentUser } from '../../core/auth/authStore';

/** One calm line: connection, queued uploads, storage. */
export function SyncStatusLine() {
  const user = useCurrentUser();
  const status = useStatus();
  const { data } = useQuery<{ n: number }>('SELECT COUNT(*) AS n FROM ps_crud');
  const pending = data[0]?.n ?? 0;
  const [persisted, setPersisted] = useState<boolean | null>(null);

  // Ask once signed in, so Android doesn't evict the local database.
  useEffect(() => {
    if (user) void requestPersistentStorage().then(setPersisted);
  }, [user]);

  const connection = status.connected ? 'Synced' : status.connecting ? 'Connecting…' : 'Offline';
  const storage = persisted === null ? '' : persisted ? 'protected' : 'not protected';

  return (
    <footer className="status" role="status" data-testid="sync-status">
      <span data-testid="connection" data-connected={status.connected}>
        {connection}
      </span>
      <span data-testid="pending" data-count={pending}>
        {pending === 0 ? 'Nothing waiting' : `${pending} waiting to upload`}
      </span>
      <span className="muted">
        Storage {storage || 'unknown'} · {vfs}
      </span>
      <button
        type="button"
        className="link"
        onClick={() =>
          void signOut((n) =>
            window.confirm(
              `${n} change${n === 1 ? '' : 's'} haven't uploaded yet and will be lost. Sign out anyway?`,
            ),
          )
        }
      >
        Sign out
      </button>
    </footer>
  );
}
