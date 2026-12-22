import { column, Table } from '@powersync/web';

// PowerSync tables for this module. Keep them in step with a migration named
// `supabase/migrations/<timestamp>_<module>_<what>.sql` and with this module's section in
// `powersync/sync-config.yaml`. `id` is added automatically.
//
// Every table name starts with the module's `tablePrefix` (the core checks this).
const template_item = new Table({
  user_id: column.text,
  title: column.text,
  created_at: column.text,
  updated_at: column.text,
  deleted_at: column.text,
});

export const tables = { template_item };
