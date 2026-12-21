import { Schema, type Table } from '@powersync/web';
import type { ModuleDefinition } from '../module';
import { modules } from '../modules';

/**
 * Tables the core itself owns. None yet; the access tables (spaces, members) arrive with #19.
 */
const coreTables: Record<string, Table> = {};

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
