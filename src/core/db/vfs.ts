import { WASQLiteVFS } from '@powersync/web';

export interface StorageCapabilities {
  /** `navigator.storage.getDirectory` exists (OPFS). */
  opfs: boolean;
  /** Safari / WebKit, where PowerSync advises OPFSCoopSyncVFS (brief 02). */
  safari: boolean;
}

/**
 * Pick the local database storage on purpose, instead of PowerSync's `vfs: 'auto'`, which
 * silently falls back to an in-memory database (losing every write) when OPFS is missing.
 *
 * - Safari with OPFS: OPFSCoopSyncVFS (works around a WebKit reload bug).
 * - Other browsers with OPFS: SimpleOpfsVFS.
 * - No OPFS: IDBBatchAtomicVFS (IndexedDB).
 * - Never in-memory.
 */
export function chooseVfs({ opfs, safari }: StorageCapabilities): WASQLiteVFS {
  if (!opfs) return WASQLiteVFS.IDBBatchAtomicVFS;
  return safari ? WASQLiteVFS.OPFSCoopSyncVFS : WASQLiteVFS.SimpleOpfsVFS;
}

export function detectCapabilities(): StorageCapabilities {
  const opfs =
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function' &&
    typeof Worker !== 'undefined';
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  // Every iOS browser is WebKit; desktop Safari has "Safari" but not "Chrome"/"Chromium"/"Android".
  const safari =
    /iPhone|iPad|iPod/.test(ua) || (/Safari\//.test(ua) && !/Chrome|Chromium|Android|Edg/.test(ua));
  return { opfs, safari };
}
