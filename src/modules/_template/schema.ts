import { column, Table } from '@powersync/web';

// PowerSync tables for this module. Keep them in step with a migration named
// `supabase/migrations/<timestamp>_<module>_<what>.sql` and with this module's section in
// `powersync/sync-config.yaml`. `id` is added automatically.
//
// Every table name starts with the module's `tablePrefix` (the core checks this).
// Every row belongs to a space (brief 03); `created_by`/`updated_by` are stamped by the server.
// See `supabase/migrations/*_workout_model.sql` for the matching table, policies and grants.
const template_item = new Table({
  space_id: column.text,
  title: column.text,
  created_by: column.text,
  updated_by: column.text,
  created_at: column.text,
  updated_at: column.text,
  deleted_at: column.text,
});

export const tables = { template_item };
