import type { Table } from '@powersync/web';

/**
 * The contract every module fulfils in its `module.ts`. The core reads only this; it never
 * imports anything else from a module. Keep it small: add a field only when two modules need it.
 */
export interface ModuleDefinition {
  /** Stable identifier, lower case. Matches the folder name and the `space_module.module` value. */
  id: string;
  /** Shown to people. */
  name: string;
  /** Placeholder until the design kit (#21) has icons: any short string, such as an emoji. */
  icon: string;
  /** The module's entry in navigation. `path` is a route under `src/routes/`. */
  nav: { label: string; path: string };
  /**
   * The module flag from brief 03: the value in the space's module list that turns this module
   * on. Today it equals `id`. Nothing reads it yet; it is here so the access work (#19) can gate
   * navigation and sync without changing every module.
   */
  requiredFlag: string;
  /**
   * Prefix of every table this module owns, without the trailing underscore. It is usually the
   * singular of the id (`workouts` has `workout`, so tables are `workout_*`). The core checks it.
   */
  tablePrefix: string;
  /** PowerSync tables, keyed by table name. Keep in step with `supabase/migrations`. */
  tables: Record<string, Table>;
}
