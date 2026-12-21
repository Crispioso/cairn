import { PowerSyncDatabase } from '@powersync/web';
import { AppSchema } from './schema';
import { chooseVfs, detectCapabilities } from './vfs';

const capabilities = detectCapabilities();
export const vfs = chooseVfs(capabilities);

/** The one local database. Reads and writes in the app go through this, never the network. */
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'daybook.db', vfs },
});
