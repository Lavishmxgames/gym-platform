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
* So while such a backup exists, the id and the date are pseudonymous personal data. An opaque id is not anonymous. LEGAL: the GDPR (recital 26) treats data that can be linked to a person with extra information as personal data. We do not claim that it stops being personal data after the last backup is gone, and it arguably does not. Backups on the Supabase side, if the plan has them, hold the row too and are not edited
* It is the only thing we keep after an erasure, apart from the anonymised role log of ADR 0011. The anonymised role log holds no id of the person, this one holds exactly the id

## Options

* A. Keep nothing. The owner notes ids by hand (today). Cheap, fits the erasure right best, and fails in practice: an id noted late or never is an erased person who comes back to life in a restore and stays there
* B. A table in the database only. Automatic, but the row is not in a backup made before the erasure, which is exactly the backup we restore. It does not solve the problem alone
* C. A table in the database, plus an export of it to a text file next to the backups, outside the database and outside the repository. Automatic in the database, survives a restore through the file. Chosen as the design
* D. Like C, but the exported file is encrypted with gpg every time. Stronger, and one more passphrase step before every restore, in a stressful moment. Chosen only for the copy that leaves the machine (the offline disk). The working file stays plain text, so the disk of the machine must be encrypted (BitLocker or the system equivalent). Revisit if the legal review asks for more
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
* Storage limitation: one retention rule, written once in [backups.md](../backups.md) ("Retention rule of the erasure log"). A row, a line and every copy of the file go away when they are 180 days old, by hand (R1). A backup file goes away at 150 days (R2). A backup older than 180 days is not restored by the normal procedure (R3). 180 days is the owner interpretation of the oldest backup we keep, about 4 months, plus a margin. It is not a legal period. The prune script keeps the newest three with no age limit, so R2 is followed by hand and the export warns about files over 150 days. LEGAL: the lawyer decides the period and may want a fixed one for the backups too
* Who reads it: administrators of the service only, through row level security in the database (a policy for `app.is_admin()`, nothing for anon or for ordinary people, coaches included). The owner of the database can too, as for every table. The exported file is readable by the owner only. Nobody can write it through the API: no insert, update or delete grant. The table is not forced to row level security, like every other table here, so `erase_my_account()` never depends on a policy
* Transparency: the notice says what is kept, why and for how long. The wording is below and is pending the review (issue 21)
* A person who asks to remove the row: the owner can delete it by hand. The cost is that a restore of an older backup would bring that account back unnoticed. Say so to the person. LEGAL: the review decides the answer to give

### The copy outside the database

* A table inside the database does not survive a restore of a backup made before the erasure. The row is not in that file
* So `pnpm db:erasures:export:dev` (and `:qae`) reads the table of the live project, read only, and merges it into `erasures.log` in the backup folder, one line per account: `<uuid> <ISO date time>`. It only adds and refreshes lines, never removes one. Owner only file mode, no credentials in the output, `--dry-run` writes nothing
* The owner runs it right after every backup (or before). The file is the Source B of the restore procedure, and Source A (comparing ids with the live project) stays valid when the live project is still there
* A line leaves the file by hand, at 180 days, with `--expire` (R1). The copy on the offline disk is encrypted with gpg, the plain text copy there is deleted, and the encrypted copy is made again after each expiry
* It does not run by itself. If nobody runs it, the log outside the database is as old as the last run. The table in the database is the safety net while the live project is up
* Erasures after the last export and before the live project is lost are not in the file. That risk stays. The export before each backup keeps the window short

### The purge

* `public.purge_erasure_tombstones(p_older_than_days integer default 180)`: admin only, deletes by age and returns the number of rows. It refuses less than 180 days. It takes no id, so it cannot pick a person
* The owner runs it by hand in the monthly step of the retention rule, and notes the count in the Notion log. There is no schedule. It is the only way to honour R1, so the notice says "about 180 days, by hand"
* No audit table. The project has an audit pattern for roles only (`role_audit`). An audit of purges would be another table with ids in it

### What the privacy notice says (wording pending the review, issue 21)

* Version `2026-12-26`. Raising it asks nobody again: the gate of ADR 0021 looks only for a missing consent, and the owner decided in ADR 0012 to tell the five people directly. Nothing else is built for this change. A change of the notice is not a consent
* The direct notification is an owner step with a date, in [backups.md](../backups.md): log the date and that it was done, never the content
* The sentence "we are defining how to erase those accounts again" is replaced: when you erase your account we keep an opaque identifier and the date of the erasure, which is still personal data while a copy holds your account, only to erase the account again after a restore. Administrators of the service can read the table and the exported file is owner only. We aim to delete both after about 180 days, by hand, so it can take longer. The list is also copied, encrypted, to the offline disk and deleted there at the same time. The account page says the same in one line
* The notice also gives one period for the backups, about 150 days, by hand, instead of "no fixed period" (R2). It does not name the legal basis. LEGAL: once the lawyer picks it (article 6(1)(c) or 6(1)(f), a balancing test is not done), the notice names it
* Nobody may use the table or the file for anything else, for example to block a new sign up. This is a rule only
* A person may ask to remove the row. The steps and the cost are in [backups.md](../backups.md)
* Open for the lawyer: the record of processing (article 30) and whether a data protection impact assessment is needed (article 35)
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
* The table is not forced to row level security, like role_audit and the other tables, so the owner of the table and of `erase_my_account()` (`postgres` on Supabase) is exempt and the insert never needs a policy. The audit after applying checks that the owner of the function is the owner of the table. The Supabase role `service_role` keeps its default access, the app uses no service key
* The breach plan ([breach-response.md](../breach-response.md)) treats the log like a backup: ids and dates only, low impact alone, serious next to a backup
* What would make us reverse it: the legal review says a kept id is not acceptable. Then: stop writing the row (replace the function by the version of 0022, the rollback is in the header of migration 0048), purge the table, and go back to option A or to option E

## Notes

* The migration is `packages/db/drizzle/0048_erasure_tombstones.sql`. Tests: `packages/db/src/erasure-tombstones.test.ts` and `packages/db/src/erasure-log.test.ts`
* Open work for the owner: rehearsal on gym-QAE (checklist in [backups.md](../backups.md)), the legal review, the entry in the Notion log
