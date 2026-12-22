-- Local development only: one test user who can sign in with an email code.
-- Sign-up is off, so this is also what an admin-created ("invited") user looks like.
-- Email: test@cairn.test. No password; request a code from the app (read it in Mailpit
-- at http://127.0.0.1:54324) or use scripts/otp.mjs.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-4111-8111-111111111111',
  'authenticated', 'authenticated', 'test@cairn.test', '', now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', ''
);

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
) values (
  gen_random_uuid(),
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111',
  'email',
  '{"sub":"11111111-1111-4111-8111-111111111111","email":"test@cairn.test","email_verified":true}',
  now(), now(), now()
);

-- The trigger in the core_space migration gave the test user a personal space (id = user id).
-- Turn workouts on for it, as the invite script will for real users.
insert into public.space_module (space_id, module)
values ('11111111-1111-4111-8111-111111111111', 'workouts');
