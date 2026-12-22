-- LOCAL / CI ONLY. Never a migration: production creates its own roles with real passwords.
-- Run against the local Supabase Postgres by `npm run backend:start` (idempotent).

-- Role PowerSync replicates with. Local-only password.
do $$
begin
  if not exists (select from pg_roles where rolname = 'powersync_role') then
    create role powersync_role with replication bypassrls login password 'powersync_local';
  end if;
  if not exists (select from pg_roles where rolname = 'powersync_storage') then
    create role powersync_storage with login createdb password 'powersync_local';
  end if;
end
$$;

grant usage on schema public to powersync_role;
-- Every table in public, including ones later migrations add (production has the same default).
grant select on all tables in schema public to powersync_role;
alter default privileges for role postgres in schema public grant select on tables to powersync_role;

-- Bucket storage lives in its own database on the same server.
select 'create database powersync_storage'
where not exists (select from pg_database where datname = 'powersync_storage')\gexec
grant all privileges on database powersync_storage to powersync_storage;
