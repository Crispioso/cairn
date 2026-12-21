import { UpdateType } from '@powersync/web';
import type { CrudEntry, MutationUploader } from '@powersync/web';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Postgres error classes that retrying can never fix: drop the transaction instead of blocking the queue. */
const FATAL_CODES = [/^22...$/, /^23...$/, /^42501$/];

export function isFatalUploadError(code: unknown): boolean {
  return typeof code === 'string' && FATAL_CODES.some((re) => re.test(code));
}

export type UploadRequest =
  | { kind: 'insert'; table: string; row: Record<string, unknown> }
  | { kind: 'update'; table: string; id: string; changes: Record<string, unknown> }
  | { kind: 'delete'; table: string; id: string };

type Op = Pick<CrudEntry, 'op' | 'table' | 'id' | 'opData'>;

/** Drop `id` (it's the row key, not a change) and undefined values. */
function cleanColumns(data: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (key !== 'id' && value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * Turn a queued local write into one request. Updates carry only the changed columns
 * (PowerSync records exactly those in `opData` for a PATCH), so two phones editing
 * different fields of the same row don't overwrite each other.
 */
export function toUploadRequest(op: Op): UploadRequest {
  switch (op.op) {
    case UpdateType.PUT:
      return { kind: 'insert', table: op.table, row: { ...cleanColumns(op.opData), id: op.id } };
    case UpdateType.PATCH:
      return { kind: 'update', table: op.table, id: op.id, changes: cleanColumns(op.opData) };
    case UpdateType.DELETE:
      return { kind: 'delete', table: op.table, id: op.id };
  }
}

async function send(client: SupabaseClient, req: UploadRequest) {
  const table = client.from(req.table);
  switch (req.kind) {
    case 'insert':
      // ON CONFLICT DO NOTHING: a retry after a half-applied transaction must not fail, and
      // it only needs INSERT permission. Attempts are insert-only, so there is nothing to merge.
      return table.upsert(req.row, { onConflict: 'id', ignoreDuplicates: true });
    case 'update':
      return table.update(req.changes).eq('id', req.id);
    case 'delete':
      return table.delete().eq('id', req.id);
  }
}

/**
 * Uploads queued writes to Supabase as the signed-in user (the client carries the user's JWT),
 * so Postgres row-level security decides what is allowed. Never uses the service key.
 */
export function createUploader(client: SupabaseClient): MutationUploader {
  return async ({ database }) => {
    const transaction = await database.getNextCrudTransaction();
    if (!transaction) return;

    let lastOp: CrudEntry | null = null;
    try {
      for (const op of transaction.crud) {
        lastOp = op;
        const { error } = await send(client, toUploadRequest(op));
        if (error) throw error;
      }
      await transaction.complete();
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (isFatalUploadError(code)) {
        // A bug or a rejected write: retrying forever would block every later write.
        console.error('Upload rejected, discarding transaction:', lastOp, error);
        await transaction.complete();
      } else {
        throw error; // network or server trouble: the SDK retries after a delay
      }
    }
  };
}
