# ADR 0042: Erasure log for restores, what we keep after an erasure

Español: [0042-erasure-log-for-restores.es.md](0042-erasure-log-for-restores.es.md)

* Status: proposed. Waits for the owner to accept it. Every point marked LEGAL waits for the legal reviewer (issues 21 and 70). Nothing here is a legal conclusion
* Date: 2026-12-26
* Issue: 84. Related: ADR 0011, ADR 0012, ADR 0031, PR 82, issue 69

## Context

* A backup is a snapshot (ADR 0031). A person who erased their account after the date of a backup comes back when that backup is restored
* The restored project must not be used before those accounts are erased again. The procedure is in [backups.md](../backups.md)
* `erase_my_account()` leaves no row behind, by design (ADR 0011). After the erasure the id is gone from the database, from the screen and from the best effort log cleanup. So the list of ids to erase again was a text file that the owner had to write by hand, before the erasure. That misses erasures
* The notice says that an account erased after a copy was made could reappear and that we were still defining how to erase it again (ADR 0012, text of `Privacy.backups3`)
* The pilot has five people. The data is health data. The owner is one person on one machine. There is no service key in the app (ADR 0011)

## What a kept id is, honestly

* A random uuid says nothing alone. Joined with a backup that still holds the account, it points to a person: the email, the profile and the health data are in that file
* So while such a backup exists, the id and the date are pseudonymous personal data. LEGAL: the GDPR (recital 26) treats data that can be linked to a person with extra information as personal data. We do not claim that it stops being personal data after the last backup is gone
* It is the only thing we keep after an erasure, apart from the anonymised role log of ADR 0011. The anonymised role log holds no id of the person, this one holds exactly the id

## Options

* A. Keep nothing. The owner notes ids by hand (today). Cheap, fits the erasure right best, and fails in practice: an id noted late or never is an erased person who comes back to life in a restore and stays there
* B. A table in the database only. Automatic, but the row is not in a backup made before the erasure, which is exactly the backup we restore. It does not solve the problem alone
* C. A table in the database, plus an export of it to a text file next to the backups, outside the database and outside the repository. Automatic in the database, survives a restore through the file. Chosen
* D. Like C, but the exported file is encrypted with gpg every time. Stronger, and one more passphrase step before every restore, in a stressful moment. The file holds opaque ids and dates only. Chosen for the copies that leave the machine (the offline disk), not for the working file. Revisit if the legal review asks for it
* E. Keep a salted hash of the id instead of the id. The owner could still find the account in a restored project (hash every restored id with the same secret, compare). It hides the id from a person who reads only the table, and costs a secret to keep and a slower, more error prone restore. Not chosen. If the review calls the plain uuid too much, this is the next step
* F. Keep the id in a log of the hosting (Supabase auth logs). Rejected: not verified, not under our control, and it holds more than the id

## Decision

### What the log keeps

* The table `public.erasure_tombstones`, with two columns only: `user_id` (uuid, primary key) and `erased_at` (timestamptz, default now())
* No email, no name, no reason, no role, no counter, no foreign key to `auth.users` or `profiles`. A new column needs a new ADR
* It is written by `erase_my_account()` and nothing else, in the same transaction as the erasure. The id is `auth.uid()`, never a parameter. If the erasure fails, no row is left
* If the same id is erased again (a restore brought it back), the row gets the new date. It is never duplicated
* Erasures made before the migration are not in the table. The procedure in [backups.md](../backups.md) still covers them with Source A and the owner log

### Why we think it is acceptable, and what is open

* Purpose limitation: the only use is to erase the account again after a restore. It is not used to count people, to block a new sign up, to study behaviour or to prove who was a customer. LEGAL: the review should confirm that this purpose is compatible and written in the notice
* Legal basis: candidates are a legitimate interest of the controller in honouring the erasure of the person across restores, and a legal obligation to honour the erasure. LEGAL: the review chooses the basis for the GDPR and for the Mexican LFPDPPP. We do not pick one here, and we have not done a balancing test
* Right to erasure, article 17: the person asked for erasure, and we keep an id after it. LEGAL: whether this fits the right, and whether any exception of article 17(3) applies, is for the review. We do not rely on an exception. The honest position is that it is the smallest thing that makes the erasure hold after a restore, and that the notice says so
* Minimisation: two columns, one of them a date. Nothing that says who the person was
* Storage limitation: 180 days after the erasure, then the row is purged. The window is the age of the oldest backup we keep, about 4 months (3 monthly offline copies plus the newest one, see [ransomware.md](../ransomware.md)), plus a margin. LEGAL: the review may want a shorter or a fixed period for the backups too, since backups are deleted by hand today and have no fixed period
* Who reads it: admins only, through row level security in the database (a policy for `app.is_admin()`, nothing for anon or for ordinary people, coaches included). Nobody can write it through the API: no insert, update or delete grant. The owner of the database can, as for every table
* Transparency: the notice says what is kept, why and for how long. The wording is below and is pending the review (issue 21)
* A person who asks to remove the row: the owner can delete it by hand. The cost is that a restore of an older backup would bring that account back unnoticed. Say so to the person. LEGAL: the review decides the answer to give

### The copy outside the database

* A table inside the database does not survive a restore of a backup made before the erasure. The row is not in that file
* So `pnpm db:erasures:export:dev` (and `:qae`) reads the table of the live project, read only, and merges it into `erasures.log` in the backup folder, one line per account: `<uuid> <ISO date time>`. It only adds and refreshes lines, never removes one. Owner only file mode, no credentials in the output, `--dry-run` writes nothing
* The owner runs it right after every backup (or before). The file is the Source B of the restore procedure, and Source A (comparing ids with the live project) stays valid when the live project is still there
* A line leaves the file by hand when the last backup older than its date is deleted, by the same 180 day rule. The copy on the offline disk is encrypted with gpg
* It does not run by itself. If nobody runs it, the log outside the database is as old as the last run. The table in the database is the safety net while the live project is up
* Erasures after the last export and before the live project is lost are not in the file. That risk stays. The export before each backup keeps the window short

### The purge

* `public.purge_erasure_tombstones(p_older_than_days integer default 180)`: admin only, deletes by age and returns the number of rows. It refuses less than 180 days. It takes no id, so it cannot pick a person
* The owner runs it by hand, for example once a month, and notes the count in the Notion log. There is no schedule yet
* No audit table. The project has an audit pattern for roles only (`role_audit`). An audit of purges would be another table with ids in it

### What the privacy notice says (wording pending the review, issue 21)

* Version `2026-12-26`. Raising it asks nobody again: the gate of ADR 0021 looks only for a missing consent, and the owner decided in ADR 0012 to tell the five people directly. Nothing else is built for this change
* The sentence "we are defining how to erase those accounts again" is replaced: when you erase your account we keep only an opaque identifier and the date of the erasure, only to erase the account again after a restore, readable only by the controller, deleted after 180 days, with a copy of the list outside the database next to the copies. The account page says the same in one line
* The change adds a new thing kept after an erasure, so it is more than a clarification. The owner tells the five people directly, as in the addendum of 2026-12-24. LEGAL: whether the consent must be asked again is open, as before

### What this ADR does not decide

* The legal basis, the length of the period, the answer to a request to remove the row and the wording of the notice. They are marked LEGAL
* Encryption of the working file. Option D is for copies that leave the machine
* A schedule for the export or the purge

## Consequences

* Easier: the list of ids to erase again exists by itself, and the restore procedure no longer depends on the owner noting an id before an erasure
* Easier to prove: a test shows that erasing writes one row, who can read it, and that nobody can write an arbitrary id
* Harder: one more thing kept after an erasure, one more privacy text, one more file to protect, one more step after each backup, and a purge to run by hand
* Harder: the migration is a change to row level security on a health data path. It follows the owner flow of [migrations.md](../migrations.md): rehearsal on gym-QAE, audit by the owner, apply to gym-dev before the PR is merged
* The role that runs `erase_my_account()` must bypass row level security, because the table is forced. On Supabase that is `postgres`. The audit before applying checks it. If it did not, erasures would fail, so the check is a blocker
* The breach plan ([breach-response.md](../breach-response.md)) treats the log like a backup: ids and dates only, low impact alone, serious next to a backup
* What would make us reverse it: the legal review says a kept id is not acceptable. Then: stop writing the row (replace the function by the version of 0022, the rollback is in the header of migration 0048), purge the table, and go back to option A or to option E

## Notes

* The migration is `packages/db/drizzle/0048_erasure_tombstones.sql`. Tests: `packages/db/src/erasure-tombstones.test.ts` and `packages/db/src/erasure-log.test.ts`
* Open work for the owner: rehearsal on gym-QAE (checklist in [backups.md](../backups.md)), the legal review, the entry in the Notion log
