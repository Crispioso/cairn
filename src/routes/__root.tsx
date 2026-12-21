import { PowerSyncContext } from '@powersync/react';
import { createRootRoute, Outlet } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useCurrentUser } from '../core/auth/authStore';
import { db } from '../core/db/powersync';
import { connectSync } from '../core/db/sync';
import { UpdateBar } from '../core/pwa/UpdateBar';
import { SyncStatusLine } from '../modules/attempts/SyncStatusLine';

export const Route = createRootRoute({ component: Root });

function Root() {
  const user = useCurrentUser();

  // Sync while signed in. Local reads and writes never depend on this being connected.
  useEffect(() => {
    if (!user) return;
    void connectSync();
    return () => {
      void db.disconnect();
    };
  }, [user?.userId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PowerSyncContext.Provider value={db}>
      <UpdateBar />
      <main className="page">
        <Outlet />
      </main>
      {user && <SyncStatusLine />}
    </PowerSyncContext.Provider>
  );
}
