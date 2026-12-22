# Supabase setup for ПОНЯЛ?

For a new installation, run schema.sql once, then questions.sql. For an existing installation with the classroom schema, run only questions.sql. This grants teachers deletion rights for their lessons and creates a private JPEG and PNG bucket for question attachments.

The app supports two modes:

- **Demo:** keep `url` and `publishableKey` empty in `src/backend-config.js`. The app opens its sign-in screen; choose “Продолжить без аккаунта · демо” to use local demo data in this browser.
- **Connected accounts:** create a Supabase project, run `supabase/schema.sql` in its SQL Editor, then paste the project URL and publishable key into `src/backend-config.js`.

The app then requires email/password sign-up or sign-in before opening account data. New accounts are students by default. To make a teacher account, create/sign up the account, then promote it in Supabase SQL Editor with the commented example at the end of `schema.sql`. The user must sign out and back in to refresh their role. The local demo remains available from the sign-in screen.

Once connected, the app stores lessons, membership, understanding responses, questions, and teacher answers in Supabase. Students join a lesson with its code; RLS limits them to their own questions and responses. Teachers can read data for lessons they own.

Use only the project's publishable key in the browser config. Never put a secret or `service_role` key into this static site. Passwords are managed by Supabase Auth and are not stored in the project tables.

## Values needed to connect

From the Supabase project settings, provide:

1. Project URL.
2. Publishable key (it may be labeled `anon` in older projects).

Do not send a secret/service-role key or anyone's password.
