Español: [backups.es.md](backups.es.md)

# Backups

Decision: ADR 0031.

## What it is

* The Supabase Free plan has no downloadable backups and no point in time recovery (PITR). Pro is not paid for now
* The backup is an encrypted snapshot of the database, made on your machine with `pg_dump` and `gpg` (AES256). It is restored with `pg_restore`
* Nothing readable touches the disk. `pg_dump` writes to a pipe, `gpg` encrypts it and writes only the encrypted file
* The script refuses to write inside the repository or inside any folder that has a `.git`
* The scripts are `backup.mjs`, `verify.mjs`, `restore-check.mjs` and `backup-pipeline.mjs` in `packages/db/scripts`

## What it holds and what it does not

* It holds these schemas:
  * `app`: helper functions of the policies
  * `public`: all our tables, functions, row level security policies and grants
  * `auth`: users, identities and sessions
  * `drizzle`: the log of applied migrations
* Without `auth`, the `user_id` of every row would point to nobody
* Without `drizzle`, a restored project would not know which migrations it already has
* It does not hold `storage` (no files are stored yet), `realtime`, `vault`, `graphql`, `graphql_public`, extensions or roles
* Those are Supabase internals that a new project already has, and restoring them on top breaks it
* It does not hold the project settings: Auth providers, email templates, SMTP, CAPTCHA, redirect URLs and API keys. Configure them again by hand
* The script uses `--no-owner`, because object owners are Supabase roles that differ between projects
* The script does not use `--no-privileges`, because the grants and revokes of our migrations are part of the security model

## How to run it

Requirements:

* `pg_dump` and `pg_restore` 17 or newer (the server is PostgreSQL 17), and `gpg` (it comes with Git for Windows)
* If they are not on PATH, the script looks for the PostgreSQL tools in `C:/Program Files/PostgreSQL/18/bin`, `C:/Program Files/PostgreSQL/17/bin` and `/usr/lib/postgresql/17/bin`
* For `gpg` it looks in `C:/Program Files/Git/usr/bin`, `C:/Program Files (x86)/GnuPG/bin` and `/usr/bin`
* A client older than the server makes `pg_dump` refuse. Upgrade the client, never the other way

Back up gym-dev (real data). You type it in a terminal. The passphrase is asked twice and is not shown as you type:

* `cd packages/db`
* `pnpm db:backup:dev`

Connection:

* The script reads `DATABASE_URL` from `packages/db/.env.dev.local` (`.env.qae.local` for QAE)
* Use port 5432 (session pooler or direct connection)
* The connection is `verify-full` against `packages/db/certs/supabase-prod-ca-2021.crt`, see [ADR 0049](adr/0049-verified-tls-for-every-connection.md)
* The transaction pooler, port 6543, does not work with `pg_dump`. The script stops before it connects
* The script also refuses a URL with a query string, and a URL that does not point to the project of the target
* The database password reaches `pg_dump` only through the `PG*` variables of that one child process, never through arguments or a file
* The child processes receive a whitelist of environment variables, not the whole environment

Passphrase:

* At least 12 characters, with no line breaks and no spaces at the start or the end. Use a long phrase of several words
* Keep it in a password manager or on paper, never next to the file. If you lose it, the backup cannot be opened
* It reaches `gpg` only through its standard input, never through arguments, environment variables or a file
* `gpg` runs with `--no-symkey-cache`

Result:

* The script prints only the file name, the size in bytes and the sha256 of the encrypted file. Note the sha256 to detect damaged copies
* It writes first to a `.partial` file and renames it only when `pg_dump` and `gpg` both ended well
* A failure or Ctrl+C deletes the partial file
* After a power cut a `.partial` file may remain. It is not a backup. Never rename or use it, delete it
* Error output of the child processes is redacted, so it holds no connection data
* If the output file already exists, the script stops. Wait one second and run again

Check that it opens:

* Always do it after a backup. A backup that was never tested is not a backup
* `pnpm db:backup:verify -- "$HOME/Backups/gym/gym-dev-<date>.dump.gpg"`
* It asks for the passphrase once, decrypts into a pipe and runs `pg_restore --list`
* It shows the number of entries and the table names of `public`
* It fails with a wrong passphrase, a truncated or damaged file, an archive that `pg_restore` cannot read, or an archive without tables in `public`

Other options:

* Another folder: `pnpm db:backup:dev -- --out D:/Backups/gym`. A folder inside the repository or inside another git repository is refused
* Rehearsal against gym-QAE (disposable data): `pnpm db:backup:qae`
* The variable `BACKUP_TEST_PASSPHRASE_FILE` (path of a file with a random passphrase) exists only for QAE and allows a rehearsal without a terminal
* The backup script refuses it when the target is dev. `verify` refuses it for `gym-dev-...` files. Delete that file when done and never use it with real data
* The dev or qae guard of `verify` comes from the file name. It protects against mistakes, not against someone who renames a file

## Where the files live

* By default in `%USERPROFILE%/Backups/gym` on Windows, and in `$HOME/Backups/gym` elsewhere
* On POSIX systems the script creates the folder with mode 700 and the file with mode 600, so only your user opens them. On Windows the permissions of your user profile apply. A folder that already exists keeps its mode, so check it. Files made by the script are always owner only (umask 077)
* Never in the repository, never in git, never in a synced or shared folder (OneDrive, Drive, Dropbox)
* The script warns when the path looks like a synced folder. The file is encrypted, but still avoid those folders
* Turn on BitLocker (or the disk encryption of your system). It is a second layer, because the file is already encrypted
* Keep a copy on a second device that is unplugged when not in use. Compare it with the noted sha256. The 3 2 1 plan, retention and recovery targets are in [ransomware.md](ransomware.md)
* Old files: `pnpm db:backup:prune -- <folder>` lists what it would delete and deletes nothing. Add `--apply` to delete. It keeps the newest three of each target. Run `db:backup:verify` on the newest file first, because it counts names, not validity

## How often

* Before every migration to gym-dev
* At least once a week during the pilot
* Note the date and the sha256 in the Notion log
* Right after each backup, run `pnpm db:erasures:export:dev` so `erasures.log` is as new as the backup

## Rehearse a restore on this machine

It restores a backup into a throwaway PostgreSQL, counts the rows of each table and deletes everything. It does not change any Supabase project.

* Needs Linux, `gpg` and the PostgreSQL 17 server tools (`initdb`, `pg_ctl`, `pg_restore`)
* `cd packages/db`
* `pnpm db:restore:check -- "$HOME/Backups/gym/gym-dev-<date>.dump.gpg" --compare`
* It asks for the passphrase once. Type it yourself
* `--compare` reads gym-dev or gym-QAE, taken from the file name, in one read only transaction, with the URL of `packages/db/.env.<target>.local`. Without it only the copy is judged
* Make a new backup right before, and do not use the app until the check ends. Rows added after the backup show as differences

What it checks:

* Rows of every table of `public`, `auth` and `drizzle`
* Applied migrations, policies, functions, triggers and grants of `anon` and `authenticated`
* Every table of `public` has row level security
* Differences in sign in and export tables are only noted, for example `auth.sessions`
* A table of `public`, `drizzle`, `auth.users` or `auth.identities` that cannot be compared fails the check. Other tables of `auth` are noted

Where the copy lives:

* In `/dev/shm`, which is memory, in a folder only your user can open
* The local server has no network port and writes no log
* It is deleted at the end, also after a failure, Ctrl+C or Ctrl+\. After a `kill -9` it stays until the restart of the machine, and the next run warns about it
* Memory can be swapped to disk, so keep disk encryption on

The result is `restore: OK` and exit code 0. It prints names and counts only. It does not prove the recovery into a new Supabase project, described below

## Restore into a new empty Supabase project

Preparation:

* Rehearse in an empty project, never on top of gym-dev. If something goes wrong, delete the project and repeat
* Create the new project in the same region, `eu-central-1` today (see [environments.md](environments.md)), and keep its database password
* Build a connection URL in your terminal, with port 5432: `export NEW_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres'`. Do not write it in files or in the repository
* In the same terminal, from the repository root, verify the server: `export PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt"`
* Always decrypt into a pipe, never to a file: `gpg --decrypt --pinentry-mode loopback <file> | pg_restore ...`
* `gpg` asks for the passphrase in the terminal at each step. The file is read twice, in steps 1 and 3
* A new project already has the roles `anon`, `authenticated`, `service_role`, `supabase_auth_admin` and the extensions `pgcrypto` and `uuid-ossp`
* If one of our functions uses another extension, enable it first in the dashboard (Database, Extensions)

Order. It matters because of foreign keys, triggers and grants. **Step 4 always runs**, even if step 3 fails halfway.

1. Users of `auth` first, the data of two tables only. The structure of `auth` is not restored, because the new project brings it with its own GoTrue version and overwriting it breaks it
   * `gpg --decrypt --pinentry-mode loopback <file> | PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt" pg_restore --no-owner --data-only --dbname "$NEW_URL" -n auth -t users -t identities`
   * The form `-t auth.users` without `-n auth` exits with code 0 and restores nothing. Do not use it
   * Check afterwards with `select count(*) from auth.users`
   * Sessions and refresh tokens are not restored, so everyone signs in again
   * Our trigger `on_auth_user_created` does not exist yet, so users come in without creating empty profiles
2. Create the schemas and remove the default privileges before restoring, in the SQL editor
   * `pg_restore -n` does not create schemas
   * A Supabase project gives by default all privileges on new `public` tables to `anon`, `authenticated` and `service_role`
   * The dump holds the grants that exist, not the revokes. Without this step those roles end up with extra privileges
   * `CREATE SCHEMA app; CREATE SCHEMA drizzle;`
   * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;`
   * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;`
   * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;`
3. Our schemas, structure and data
   * `gpg --decrypt --pinentry-mode loopback <file> | PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt" pg_restore --no-owner --dbname "$NEW_URL" -n app -n drizzle -n public`
   * Expected and harmless errors: three `permission denied to change default privileges` (`ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin`, which the new project already has)
   * The command exits with code 1 because of those errors. Read any other error before moving on
   * The row level security policies and the grants live in the dump of `public` and `app`, so they are restored here
4. Put back the default privileges of a Supabase project, for future migrations
   * The same three `ALTER DEFAULT PRIVILEGES` commands with `GRANT ALL ON ... TO anon, authenticated, service_role` instead of `REVOKE ALL ON ... FROM`
5. Create the two triggers on `auth.users`, in the SQL editor. They belong to the `auth` schema, so they were not restored. They come from migration `0001_rls_policies.sql`
   * `CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app.handle_new_user();`
   * `CREATE TRIGGER on_auth_user_deleted BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION app.erase_user_data();`
   * If a future migration adds another object on `auth`, add it to this list

Check:

* Compare with the source:
  * Row counts per `public` table, tables with RLS and policies
  * Table, column and function grants
  * `SECURITY DEFINER` functions and triggers
  * Rows of `drizzle.__drizzle_migrations`
* In the local rehearsal all of these matched the source. For the expected tables and policies see [data-model.md](data-model.md)
* Sign in with a test account. Check that a user does not see the data of another user and that `anon` cannot read tables
* `pnpm db:migrate` pointed at the new project must apply nothing

Afterwards:

* Point the app environment variables to the URL and keys of the new project
* Configure Auth providers, SMTP, CAPTCHA and redirect URLs again

## After a restore: erase again the accounts erased after the backup

A backup is a snapshot. If a person erased their account after the date of the backup, restoring brings the account and its data back. We must erase it again before anyone uses the restored project. Erasure leaves no row behind in the database on purpose, so the list of accounts to erase has to come from outside the backup.

Status:

* Since migration 0048 (issue 84, [ADR 0042](adr/0042-erasure-log-for-restores.md), status proposed) `erase_my_account()` writes the id and the date of every erasure to the table `public.erasure_tombstones`. Only admins read it
* The table lives in the database, so a restore of a backup made before the erasure does not bring the row. The copy that survives is the file `erasures.log` next to the backups, written by `pnpm db:erasures:export:dev` (see "Keep the erasure log outside the database")
* Erasures made before migration 0048 are in no table. The owner log by hand and Source A cover them
* The procedure below uses the `auth.users` ids and the SQL editor
* Not rehearsed yet on gym-QAE, see the checklist at the end. The migration is not applied to gym-dev until the owner rehearses and audits it
* LEGAL: whether keeping an id after an erasure is acceptable, the legal basis and the 180 day period are open for the legal review (issues 21 and 70). ADR 0042 explains the choice

What we keep, and what we never keep:

* Only opaque ids: the `auth.users.id` uuid, plus the date and time of the erasure. It is what the table and the file hold, nothing else
* Never an email, a name or any health data, in the repository, in an issue, in Notion or in chat
* The ids are not secret by themselves, but they point to a person once joined with a backup. Keep the list with the backup files, outside the repository, and delete it when the last backup older than those erasures is deleted
* The list is plain text, one line per account: `<uuid> <ISO date time>`. For example `3f2c0b9e-0000-0000-0000-000000000000 2026-12-01T10:15:00Z` is a fake id

How to know which accounts to erase. Use A when the live project can still be read, and B when it is lost. If both exist, use both and join the lists:

* Source A, compare ids with the live project (before anything is overwritten):
  * Right before the restore, if the live project still answers, run in its SQL editor `select id from auth.users order by id` and save the result as `live-ids.txt` next to the backup. Export it as plain text, one uuid per line, with no header line and no quotes
  * After the restore, run the same query in the restored project and save `restored-ids.txt` the same way
  * The accounts to erase are the ids in `restored-ids.txt` that are not in `live-ids.txt`. Compare with `comm -13 <(sort live-ids.txt) <(sort restored-ids.txt)`
  * Accounts created after the backup are in `live-ids.txt` only. They are lost by the restore and are not erased, the people must sign up again
  * If the live project is down or was already replaced, this source does not exist
* Source B, the erasure log, kept outside the database and outside the repository:
  * A text file `erasures.log` in the same folder as the backups (see "Where the files live"), with the lines described above
  * It is written by the export (see "Keep the erasure log outside the database"), run on the live project after every backup. It holds every erasure up to the last export. It is the only source when the live project is lost
  * Erasures made after the last export and before the live project was lost are not in it. That risk stays, so export right after every backup
  * Erasures made before migration 0048, or before the first export, are in it only if the owner noted them by hand. After an erasure of that kind the id is gone from the database, the screen `/{locale}/account-deleted` shows no id, and `erase_my_account()` deletes the rows of the person in `auth.audit_log_entries` (step 4b)
  * Reading the id of a deleted account from the Auth logs of the dashboard is unverified. Do not count on it until the rehearsal proves it
* Source A stays valid and is worth running every time the live project still answers: it needs no export and catches any account the file missed. Join both lists

Procedure, after step 5 of the restore and before pointing the app to the restored project:

1. Keep the restored project closed: do not point the app to it, and do not let anyone sign in
2. Build the list of ids to erase from source A, source B, or both. Save it outside the repository
3. Check each line is a valid uuid (36 characters, `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`) before pasting it into SQL, and discard anything else. Then check each id exists in the restored project: `select id from auth.users where id = '<uuid>'`. An id that does not exist is already gone, skip it
4. Erase each account in the SQL editor, with one transaction per account. Paste and run `begin` to `commit` as one batch, so that `set_config(..., true)` stays local to that transaction. This does the same as `erase_my_account()`, without the password and the recent sign in check, which the owner cannot give for someone else:
   * `begin;`
   * If the restored project has the table (`select to_regclass('public.erasure_tombstones');` returns a name), also run `insert into public.erasure_tombstones (user_id) values ('<uuid>') on conflict (user_id) do update set erased_at = now();` here, so the log of the restored project stays complete. A restore of a backup made before migration 0048 has no table, skip the line
   * `select set_config('app.erasing_user', '<uuid>', true);`
   * `update public.role_audit set target_user_id = null where target_user_id = '<uuid>';`
   * `update public.role_audit set actor_user_id = null where actor_user_id = '<uuid>';`
   * `select set_config('app.erasing_user', '', true);`
   * `delete from auth.users where id = '<uuid>';`
   * `commit;`
   * The foreign keys give the same cascades and set nulls as the function, for example `programs.created_by` becomes null by design
   * The trigger `on_auth_user_deleted` (step 5 of the restore) clears the workout logs first, then the foreign keys cascade to everything of the person
   * The best effort cleanup of `auth.audit_log_entries` and `auth.flow_state` is skipped here. The restore does not bring those tables, so there is nothing to clean
   * If the erased account was the last admin, this procedure does not stop you, unlike the function. Make sure another admin exists first
5. Check that nothing is left, for each id:
   * Run this query in the SQL editor, replacing the uuid. It walks every `uuid` column of every table of `public` and lists the ones that still hold the id. It must return no rows:
     * `select * from (select c.table_name, c.column_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I where %I = %L', c.table_schema, c.table_name, c.column_name, '<uuid>'), false, true, '')))[1]::text::int as n from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE' where c.table_schema = 'public' and c.data_type = 'uuid') x where n > 0;`
   * Run it as `postgres` in the SQL editor, so row level security does not hide rows
   * `select (select count(*) from auth.users where id = '<uuid>') + (select count(*) from auth.identities where user_id = '<uuid>');` must return 0
   * Two exceptions are by design: `programs.created_by` becomes null for programs a coach made for a client, so those rows do not match, and `erasure_tombstones` holds the id and the date of the erasure (only if you ran the insert above). No other row may match
   * The query only finds `uuid` columns. An id kept in a text or json column would not show up, and none exists today
6. After the whole loop, run `select count(*) from public.profiles where role = 'admin';`. It must be at least 1. If it is 0, promote an admin before going on
7. Only now point the app to the restored project
8. Write in the Notion log the date, the number of accounts erased again and the sha256 of the backup used. Never write the ids there
9. When step 5 is verified for every id, delete `live-ids.txt` and `restored-ids.txt`. Keep only `erasures.log`

Also remember:

* The older backups still hold those accounts. Any later restore from them needs this procedure again, with the same log
* How long a line, a row and a backup live is the retention rule below. Do not apply any other period
* The privacy notice (version 2026-12-26) says that an account erased after a backup could reappear, and that we keep an opaque id and the date of the erasure for about 180 days, by hand, to erase it again. The wording is pending the legal review (issue 21)
* An opaque id is not anonymous. It stays personal data while any backup holds that person, and arguably after. LEGAL: for the legal review
* Nobody may use the table or the file for anything else, for example to block a new sign up with the same email. This is a rule only, the database does not enforce it

### Retention rule of the erasure log

This is the only place where the periods are written. Other documents link here.

* R1. A row of `erasure_tombstones`, a line of `erasures.log` and the same line in every copy of the file (`erasures.log.bak` and the encrypted copy on the offline disk) are removed when they are 180 days old, counted from the erasure date. It is done by hand, so the real age can be a little longer
* R2. A backup file is deleted when it is 150 days old, which leaves a margin of 30 days under R1. `pnpm db:backup:prune` keeps the newest three with no age limit, so it does not enforce R2 and must be followed by hand. The export prints a warning with the number of backup files older than 150 days (it reads names only and deletes nothing)
* R3. A backup older than 180 days is not restored by the normal procedure. The accounts erased after it may already have lost their lines. If it must be used, do not run `--expire` or the purge until the restore is finished, and use Source A. Say it in the Notion log
* 180 days is the owner interpretation: the oldest backup we keep, about 4 months (see [ransomware.md](ransomware.md)), plus a margin. It is not a legal period. LEGAL: the lawyer decides the period and may ask for a shorter one
* The disk of the machine must be encrypted (BitLocker or the system equivalent), because `erasures.log` is plain text. The copy that leaves the machine is encrypted with gpg

Owner step, with a date: on the first Monday of every month, and after every restore:

1. Make the backup and run `pnpm db:erasures:export:dev`
2. Run `pnpm db:erasures:export:dev -- --dry-run --expire`, read the count, then run it again without `--dry-run`. It removes the lines older than 180 days from `erasures.log`
3. Delete `erasures.log.bak`, which still holds the old lines
4. Purge the table (see "Purge the table")
5. Delete the backup files older than 150 days
6. Make the encrypted offline copy again from the new `erasures.log`: `gpg --symmetric --cipher-algo AES256 erasures.log`. Then delete the old encrypted copy and any plain text copy on the offline disk
7. Note in the Notion log the date and the counts. Never the ids

When a person asks to remove their row:

* The cost is that if a backup that holds the account is restored, that account comes back and nobody is told. Tell the person. LEGAL: the lawyer decides what to answer
* Delete the row: `delete from public.erasure_tombstones where user_id = '<uuid>';` as `postgres` in the SQL editor
* Delete the line from `erasures.log` and delete `erasures.log.bak`
* The offline copy is encrypted: decrypt it to a temporary folder, remove the line, encrypt it again, then delete the old encrypted file and the plain text one
* Backups of the database, and the Supabase side backups if the plan has them, also hold the row. They are not edited. The row leaves them when they expire

Owner step, once: tell the five people directly that the notice changed and what the change is (version 2026-12-26). Log in Notion only the date and that it was done, never the content of the conversation. A change of the notice is not a consent. Whether the consent must be asked again is open for the lawyer (ADR 0012, ADR 0042).

Open for the legal review, besides the period: whether the record of processing (GDPR article 30) must list this log, and whether a data protection impact assessment is needed (article 35), since the data is health data. LEGAL: not decided here.

### Keep the erasure log outside the database

* After every backup, on the live project, from `packages/db`: `pnpm db:erasures:export:dev` (or `:qae`). It needs the same `DATABASE_URL` file as `db:backup:dev`, owned by the owner, and the owner role of the project
* It reads `public.erasure_tombstones` in a read only transaction and merges the rows into `erasures.log` in the backup folder. It only adds and refreshes lines, and removes some only with `--expire` (R1). Same line format as above
* `--out <folder>` changes the folder (default `%USERPROFILE%/Backups/gym`, the same as the backups). The folder may not be in any git repository
* `--dry-run` reads and counts and writes nothing. Run it first the first time
* The file is written with mode 600 on POSIX systems (the profile ACL applies on Windows), through a temporary file created exclusively and renamed, so a failure never leaves half a log. A link in place of `erasures.log`, its copy or its temporary file is refused
* Before every write the old file is copied to `erasures.log.bak` (mode 600), so one bad run can be undone
* A line of the old file that is not `<uuid> <date>` stops the export before anything is written, and the message gives the line number and no content. Fix it by hand, or add `--keep-invalid` to copy such lines unchanged at the end of the file. An upper case id is read as lower case
* The output has counts only: rows in the database, lines already in the file, lines added, lines now. Never an id, never the URL or the password
* It stops with a clear message when the role of the URL neither owns the table nor bypasses row level security (the read would look empty), when the table does not exist (migration 0048 is not applied) or when the folder is in a repository
* Copy `erasures.log` with the backups to the offline disk, encrypted with gpg: `gpg --symmetric --cipher-algo AES256 erasures.log`. Then delete any plain text copy on the offline disk. Never copy the plain file there

### Purge the table

* An admin calls `rpc("purge_erasure_tombstones")` with a signed in admin session (an optional `p_older_than_days`, 180 or more). It deletes the rows at least that many days old and returns how many. It refuses less than 180 days and never takes an id. It cannot be called from the SQL editor, where nobody is signed in (`auth.uid()` is empty)
* The owner in the SQL editor, as `postgres`, can do the same by hand: `delete from public.erasure_tombstones where erased_at < now() - interval '180 days';`
* When to run it is the owner step of the retention rule (R1), after the export. Note only the count in the Notion log
* Do not purge before the export. A purged row that was never exported is lost for a restore

Rehearsal on gym-QAE. Pending for the owner, because it needs the QAE admin `DATABASE_URL`, which only the owner has. Do not put it in the repository:

* [ ] Make a backup of gym-QAE: `pnpm db:backup:qae`
* [ ] Apply migration 0048 to gym-QAE (`pnpm db:migrate:qae`) with the audits of its header. Check that the owner of `erase_my_account` is the owner of the table (audit 3b of the migration header)
* [ ] Create a throwaway account in gym-QAE
* [ ] Erase that account in the app (or with `erase_my_account()`) and confirm that it is gone from `auth.users` and that `erasure_tombstones` has one row with its id
* [ ] Make a backup of gym-QAE BEFORE the erasure above, so the restore brings the account back (if the backup was made after, repeat with a second throwaway account)
* [ ] Run `pnpm db:erasures:export:qae --dry-run`, then without the flag. Check the file mode, the line format and that the output has no id
* [ ] Restore the backup into an empty test project, with the steps of this document, so the account is back
* [ ] Run Source A and Source B (the exported file). Confirm that both lists name the throwaway account
* [ ] Check, through the API with throwaway accounts, that an ordinary account reads no row of `erasure_tombstones`, cannot insert, update or delete, that an admin reads it, that anon is refused, and that `purge_erasure_tombstones()` is refused to a non admin
* [ ] Run step 4 for that id. Confirm in step 5 that no row is left in `public`, `auth.users` or `auth.identities`
* [ ] Confirm that `role_audit` rows about that id have a null person and are kept
* [ ] Note what failed or surprised you in this document and in the Notion log
* [ ] Delete the test project and the throwaway files

## Rehearsal status

Done locally:

* The whole procedure was rehearsed on a local, disposable PostgreSQL 17 with a gym-QAE backup made by these scripts
* The rehearsal emulated the Supabase roles `anon`, `authenticated`, `service_role` (with BYPASSRLS) and `supabase_auth_admin`
* It also emulated a `postgres` role that is not a superuser, the default privileges of `public` and the structure of `auth`
* Result: row counts, RLS, policies, grants, functions and triggers identical to the source. A user sees only their own data and `anon` cannot read tables

Still needs a rehearsal in an empty Supabase project. It can only be proven there. Check these once before relying on the backup:

* That restoring the data of `auth.users` and `auth.identities` works with the real `postgres` role and the GoTrue version of that project (new or generated columns)
* That the `SECURITY DEFINER` functions end up owned by `postgres` with `--no-owner` and keep working for a normal user
* That the policies give the same result with real `BYPASSRLS`. The Supabase `postgres` role has it, and so does the table owner, so test with a normal user and not with the dashboard
* That step 4 restores the original default privileges of the project (compare `pg_default_acl` before and after)
* That `gpg` asks for the passphrase in the Git Bash terminal with `--pinentry-mode loopback` when its output goes to a pipe
* The local rehearsal used a throwaway passphrase file, not the interactive prompt

## Limits

* The Free plan has no point in time recovery. The backup is a snapshot of the moment it was taken, and everything after it is lost
* It is manual. If nobody runs it, it does not exist
* Without the passphrase there is no way to open it, and there is no recovery
* The backup holds health data (encrypted). Treat it as such and never send it by email or chat
