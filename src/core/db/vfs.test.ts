import { WASQLiteVFS } from '@powersync/web';
import { describe, expect, it } from 'vitest';
import { chooseVfs } from './vfs';

describe('chooseVfs', () => {
  it('uses SimpleOpfsVFS where OPFS exists', () => {
    expect(chooseVfs({ opfs: true, safari: false })).toBe(WASQLiteVFS.SimpleOpfsVFS);
  });
  it('uses OPFSCoopSyncVFS on Safari', () => {
    expect(chooseVfs({ opfs: true, safari: true })).toBe(WASQLiteVFS.OPFSCoopSyncVFS);
  });
  it('falls back to IndexedDB when OPFS is missing, never to memory', () => {
    for (const safari of [true, false]) {
      const vfs = chooseVfs({ opfs: false, safari });
      expect(vfs).toBe(WASQLiteVFS.IDBBatchAtomicVFS);
      expect(vfs).not.toBe(WASQLiteVFS.InMemoryVfs);
    }
  });
});
