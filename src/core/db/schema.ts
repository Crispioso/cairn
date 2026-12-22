import { column, Schema, Table, type RowType } from '@powersync/web';
import type { ModuleDefinition } from '../module';
import { modules } from '../modules';

/**
 * Tables the core itself owns: spaces (brief 03). Read-only in the app; changed by scripts.
 * Keep in step with `supabase/migrations/*_core_space.sql` and the core section of
 * `powersync/sync-config.yaml`.
 */
const space = new Table({
  kind: column.text,
  name: column.text,
  created_at: column.text,
  updated_at: column.text,
});
const space_member = new Table(
  {
    space_id: column.text,
    user_id: column.text,
    role: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  { indexes: { user: ['user_id'] } },
);
const space_module = new Table(
  {
    space_id: column.text,
    module: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  { indexes: { space: ['space_id'] } },
);

const coreTables: Record<string, Table> = { space, space_member, space_module };

export type Space = RowType<typeof space>;
export type SpaceModule = RowType<typeof space_module>;

/** A user's personal space has the same id as the user, so it's known before the first sync. */
export const personalSpaceId = (userId: string): string => userId;

/**
 * Merge the core's tables with every module's. A module's tables must start with its
 * `tablePrefix`, and no two tables may share a name.
 */
export function buildSchema(
  enabled: readonly ModuleDefinition[],
  core: Record<string, Table> = coreTables,
): Schema {
  const tables: Record<string, Table> = { ...core };
  for (const mod of enabled) {
    for (const [name, table] of Object.entries(mod.tables)) {
      if (!name.startsWith(`${mod.tablePrefix}_`)) {
        throw new Error(`Table "${name}" must start with "${mod.tablePrefix}_" (module ${mod.id})`);
      }
      if (name in tables) throw new Error(`Table "${name}" is defined twice`);
      tables[name] = table;
    }
  }
  return new Schema(tables);
}

/**
 * Client-side schema. PowerSync stores synced rows as JSON and exposes these as SQLite views,
 * so adding a column never needs a device migration. `id` is added automatically.
 */
export const AppSchema = buildSchema(modules);
