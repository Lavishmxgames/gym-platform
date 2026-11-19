# ADR 0031: Local encrypted pg_dump backups instead of the Supabase Pro plan

Español: [0031-local-encrypted-backups-instead-of-pro-plan.es.md](0031-local-encrypted-backups-instead-of-pro-plan.es.md)

* Status: accepted, merged on 2026-11-16 (PR #228)
* Date: 2026-11-16
* Issue: 227. The procedure is in `docs/backups.md`

## Context

* gym-dev holds real, sensitive health data of five people and no copy exists outside Supabase
* The Free plan has no downloadable daily backups and no point in time recovery (PITR). Pro costs money the project does not have
* The database connection string is an administrator credential and is not given to GitHub (ADR 0027), so a scheduled CI backup is not an option
* `pg_dump` and `pg_restore` 17 and `gpg` are already on the owner's machine

## Options

* A. Pay for Pro. Rejected for now: there is no budget
* B. Do not back up. Rejected: a migration error or an accidental delete would lose health data with no remedy
* C. A backup in CI with a credential in GitHub. Rejected by ADR 0027: an administrator secret in Actions
* D. A local `pg_dump` encrypted with `gpg`. Chosen
* E. Keep the dump unencrypted and trust the disk encryption. Rejected: a loose file gets copied, synced or uploaded by mistake

## Decision

* Scripts in `packages/db/scripts`: `backup.mjs` and `verify.mjs`, with the commands `db:backup:dev`, `db:backup:qae` and `db:backup:verify`
* Project guard: the URL must contain the project reference of the target (dev or qae), otherwise the script aborts, like `qae-only.mjs`
* Encryption: `gpg --symmetric --cipher-algo AES256`, with a passphrase of at least 12 characters typed twice
* No Pro plan for now. A local `pg_dump` in custom format, encrypted with `gpg` (AES256, passphrase), restorable with `pg_restore` into a new Supabase project
* Nothing readable touches the disk: `pg_dump` writes to a pipe and `gpg` writes only the encrypted file. The passphrase is typed by hand with no echo and reaches `gpg` through its stdin, never through arguments, environment variables or files
* The file never lives inside the repository (the script refuses) or in a shared cloud folder
* Schemas saved: `app`, `public`, `auth` and `drizzle`. Not saved: `storage`, `realtime`, `vault`, `graphql`, extensions and roles
* No `--no-privileges`: the grants and revokes of our migrations are part of the security model
* The database password reaches `pg_dump` only through the `PG*` variables of that child process, not through arguments or a file
* The `.partial` file is renamed only when both tools ended well and is deleted on any failure
* `BACKUP_TEST_PASSPHRASE_FILE` exists ONLY for the rehearsal against gym-QAE (disposable data) and is refused for dev
* Extra defenses: port 6543 (transaction pooler, unusable for `pg_dump`) is refused, child processes get a whitelist of environment variables and `gpg` uses `--no-symkey-cache`
* Frequency: before every migration to gym-dev and at least weekly during the pilot, with a copy on a second device
* A backup never tested is not a backup: `db:backup:verify` opens the file and lists its contents, and the restore into an empty project is rehearsed before relying on it
* The dump command is `pg_dump -Fc --no-owner`, on the schemas `app`, `public`, `auth` and `drizzle`

## Consequences

* Losing the passphrase means losing the backup, there is no recovery. The owner keeps it apart from the file
* The backup is manual: if nobody runs it, it does not exist. The weekly routine is noted in the Notion log
* It does not cover Storage files (none are stored today), project settings (Auth providers, SMTP, CAPTCHA, keys) or anything after the snapshot
* Restoring into another project needs manual steps (`auth` users first) and is rehearsed in an empty project
* If Pro is bought later, this ADR is superseded or complemented by the PITR one
