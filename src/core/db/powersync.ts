import { PowerSyncDatabase, type WASQLiteVFS } from '@powersync/web';
import { AppSchema } from './schema';
import { chooseVfs, detectCapabilities } from './vfs';

const capabilities = detectCapabilities();
// Test builds only: lets e2e force a VFS (Playwright's WebKit can't open OPFS; see e2e/README).
const forced = import.meta.env.MODE === 'test' ? localStorage.getItem('daybook:test-vfs') : null;
export const vfs = (forced as WASQLiteVFS | null) ?? chooseVfs(capabilities);

/** The one local database. Reads and writes in the app go through this, never the network. */
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'daybook.db', vfs },
});
