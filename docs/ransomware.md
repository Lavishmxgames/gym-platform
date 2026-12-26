Español: [ransomware.es.md](ransomware.es.md)

# Ransomware readiness

* Issue 46, item 15 of the threat list. Software that encrypts data and asks for a ransom
* What protects us: healthy copies kept apart, accounts with few permissions, and a written plan
* Related: [backups.md](backups.md), [breach-response.md](breach-response.md), [security.md](security.md), [secrets-inventory.md](secrets-inventory.md), [runbooks.md](runbooks.md), [environments.md](environments.md), [supply-chain.md](supply-chain.md)
* Nothing here was verified in a dashboard. Every account value is marked **unverified** because no agent can see it. The owner checks and writes the date

## Review result

| Area | Today | Gap | Action |
| --- | --- | --- | --- |
| Encryption | `gpg` AES256, no readable file on disk, files owner only, guarded by tests | None | None |
| Place | `%USERPROFILE%/Backups/gym` on the work machine. A second device is advised, not required | A ransomware on the machine can encrypt or delete every copy | Keep an offline copy, see "3 2 1" below. Owner |
| Versions | Files are never overwritten (the name has a time stamp) | An attacker with the machine can still delete them | An offline copy that is unplugged, see below. Owner |
| Frequency | Before every migration and at least weekly | The weekly rhythm is by hand | The owner keeps it. A reminder is advised. Owner |
| Retention | Deleted by hand, keep at least three | Easy to delete the wrong one | Script `db:backup:prune`, dry run by default, keeps the newest 3 or more per target |
| Passphrase | Password manager or paper, never next to the file | The password manager account is a target too | A paper copy in a different place than the backup disk. Owner |
| Restore test | Scripts and guard tests exist. Local rehearsal done, see "Rehearsal status" in [backups.md](backups.md) | The real test on gym-QAE needs the owner `DATABASE_URL`. No dated result | Pending for the owner, table below |
| Supabase own backups | Free plan, none, see ADR 0031 | Unverified against the current Supabase pricing and docs | Owner checks, see below |
| Work machine | Holds `packages/db/.env.dev.local` with the real `DATABASE_URL` and logged in tools | One infection reaches the production database | See "What the machine can reach" |

## Where the copies live: 3 2 1 for five people

* 3 copies: the one on the work machine, one on an external disk, one more in a different place
* 2 kinds of media: the machine disk and an external disk or a second device
* 1 away from home or from the machine room: a second external disk kept at a trusted place, or a second computer in another location
* We do not add a new service for this. If the owner already uses a storage account with file version history and a second factor, a copy of the encrypted file may go there. This is the owner decision. Note it in ADR 0031 if chosen
* The files are encrypted, so a lost disk is not a data leak. It is still health data, so treat each disk as sensitive
* An attacker with the machine must not overwrite or delete the safe copy. So the external disk stays unplugged except while copying. A disk that is always plugged is as exposed as the machine
* Copy with the date in the name. Never copy over an older file. Compare the sha256 printed by the backup, see [backups.md](backups.md)
* A detached copy is the append only rule we can keep today. Real write once storage is not used

Frequency, retention and the recovery point:

* Backup before every migration to gym-dev and at least once a week
* Recovery point objective, RPO: 7 days with the machine intact, up to about 30 days if the machine is lost (the offline copy is the one left). Data entered after the last backup is lost, and the people enter it again
* The offline copy is refreshed whenever the disk is plugged, at least once a month. Its worst age is then about 30 days. A newer copy on the machine does not count if the machine is the problem
* Keep the newest 3 files of each target on the machine, and the last copy of each month on the offline disk for 3 months
* Run the prune script only on the machine folder. On the offline disk, delete by hand: the newest 3 rule would remove the monthly copies
* Listing and cleaning: `pnpm db:backup:prune -- <folder>` shows what it would delete and deletes nothing. Add `--apply` to delete. It keeps the newest 3 or more per target, touches only files named like a backup, ignores names with a future time stamp, and never a `.partial` file. It counts names, not validity: run `db:backup:verify` on the newest file before `--apply`
* After a restore, keep the log of erased accounts as long as the oldest backup, see [backups.md](backups.md). The age limit of the backup files is 150 days, see the retention rule in [backups.md](backups.md): the rule of keeping the newest 3 does not override it. Run `pnpm db:erasures:export:dev` after each backup so the log `erasures.log` travels with the copies, and copy it to the offline disk encrypted with gpg

Passphrase:

* Stored apart from the backup: in the password manager and on paper in another place than the disk
* Never in the repository, a chat, an email or the same folder as the file. The scripts take it only from a terminal prompt
* If it is lost the backup cannot be opened. Test the paper copy once a year by opening a backup with `db:backup:verify`
* The password manager account has a second factor and offline recovery codes, see the checklist below

What Supabase gives, **unverified**:

* Our records say the Free plan has no downloadable backups and no point in time recovery. We did not check the current Supabase pricing page for this PR
* From general knowledge, paid plans offer daily backups with a short retention and point in time recovery as an add on. Check the current terms before relying on them
* Even then, a paid backup lives in the same account. If an attacker holds the Supabase account, our own offline copy is the one that survives

## What the machine can reach

Think of an infection on the owner work machine. It runs as the owner and can read what the owner can read.

| Item | Risk | Reduce |
| --- | --- | --- |
| `packages/db/.env.dev.local` | Real database password for gym-dev, admin level | Keep it only while a migration or backup runs. Or read it from the password manager into the shell for one command. Rotate every 6 months, see [secrets-inventory.md](secrets-inventory.md) |
| `packages/db/.env.qae.local`, `apps/web/.env.e2e.local` | Test data only | Low risk. Keep the QAE and dev files apart |
| `gh auth` token | Stored by the GitHub CLI. Can push, read private code and change settings by its scopes. **unverified**: check with `gh auth status` | `gh auth logout` after use, or a fine grained token with a short expiry and only this repository |
| Vercel CLI and Supabase CLI | A login token in the user folder. **unverified** whether they are installed or logged in | Do not log in. Use the panels. If logged in, log out |
| npm token | A token in `.npmrc` would let someone publish. We install only | Do not create one. Check `~/.npmrc` is empty of tokens |
| SSH keys | A key without a passphrase works for anyone who copies it | A passphrase and an agent with a timeout, or HTTPS with the credential manager. A key that pushes only to this repository, as a deploy key if possible |
| Browser sessions | A logged in session of GitHub, Supabase, Vercel or email is a login | A separate browser profile for admin panels, no saved passwords there, sign out when done, hardware key or passkey as second factor |
| Local copy of backups | Encrypted, but a ransomware can delete or lock it | The offline copy |

* No production credentials on the work machine when it can be avoided. The app itself needs none: Vercel holds the public values and Supabase holds its own secrets, see [secrets-inventory.md](secrets-inventory.md)
* Secrets live in the provider panels and the password manager, not in files
* A separate low privilege operating system user is worth trying: one user for development and another that owns the backup folder and the credentials. Malware that runs in the development user cannot read the other one. A daily account without admin rights also limits installs. It is a larger change, so it is a suggestion and not a rule
* Short lived access only. A token that is forgotten expires by itself

## Account checklist for the owner

Every row is **unverified**. Write the date and who checked.

| Account | Second factor | Recovery codes offline | Tokens | Checked |
| --- | --- | --- | --- | --- |
| GitHub | [ ] authenticator app or hardware key, not only SMS | [ ] printed or on an offline disk | [ ] no classic personal access tokens. Fine grained only, short expiry, one repository | |
| Supabase | [ ] on | [ ] stored | [ ] no personal access token left over, no service role key, see [secrets-inventory.md](secrets-inventory.md) | |
| Vercel | [ ] on | [ ] stored | [ ] no long lived access token. Preview protection on | |
| Email of those accounts (and Brevo) | [ ] on | [ ] stored | Not applicable | |
| Password manager | [ ] on | [ ] stored | Not applicable | |

Repository and provider settings to confirm:

* [ ] The `main` ruleset requires pull requests, no force push, and only the owner merges (stated in [CONTRIBUTING.md](../CONTRIBUTING.md), confirm it)
* [ ] GitHub: list authorized OAuth apps and SSH keys, remove those not used. List fine grained tokens and their expiry
* [ ] Vercel: list tokens and team members, remove those not used
* [ ] Supabase: list members and access tokens, remove those not used
* [ ] Passkeys or hardware keys, if used, are registered on two devices

## Recovery plan

Who decides:

* The owner decides everything. The owner declares the incident, chooses the order and decides what to tell people
* A delegation counts only if the owner wrote it in the Notion log, with a date and a scope, as in [work-batches.md](work-batches.md). Without it, nobody else restores, pays, deletes or notifies
* An agent prepares facts and drafts. It never pays, never talks to an attacker and never decides to notify, see [breach-response.md](breach-response.md)
* Containment steps can be done by anyone with access, if the owner is not reachable. The rest waits

Do not pay:

* Do not pay and do not answer the attacker. Payment does not promise the data back, and it funds more attacks
* Keep the ransom note as a photo taken with another device. Do not copy files from the infected machine
* Tell, in this order: the owner, then the providers whose account may be touched (Supabase, Vercel, GitHub), then the pilot people if their data may be affected, see [breach-response.md](breach-response.md)
* Reporting to the police or a cybercrime unit: the owner decides, and the legal reviewer says if a report to an authority is required. **LEGAL**, not named yet

Decision tree:

1. Is only the work machine infected, and are the cloud accounts untouched?
   * Yes: disconnect the machine, go to step A. The database is intact, so no restore is needed
   * Unknown: treat the accounts as touched and go to step B
2. Did data disappear, change or get locked in Supabase, or did someone sign in to an account?
   * Yes: step B and step C
3. Is a ransom demanded for a copy of the data (extortion)?
   * Yes: do not pay. Follow [breach-response.md](breach-response.md) from "First hours", because data may have left

Order of work, always from a clean device (a phone is not enough for all steps, use a clean computer):

* A. Contain
  * Disconnect the infected machine from the network. Do not turn it off if you want evidence, do not clean it yet
  * Change the password and the second factor of the email account first, then GitHub, Supabase, Vercel and the password manager. Sign out all sessions
  * Revoke every token and SSH key, see [secrets-inventory.md](secrets-inventory.md)
* B. Database
  * If the database is intact, take a fresh backup from the clean device and stop
  * If not, restore the newest healthy copy into a new, empty Supabase project, see [backups.md](backups.md). Then erase again the accounts erased after the backup
  * Turn the release switch on while this runs, see [release-switch.md](release-switch.md)
* C. Auth settings
  * Configure again the providers, SMTP, CAPTCHA, redirect URLs, the password rules and the token lifetime, see [passwords.md](passwords.md). A backup does not hold them
* D. App deploy
  * Point the Vercel variables to the new project. Deploy from a clean clone of `main`, never from the infected machine. Check the last commits and the Actions pins
* E. DNS
  * Only if a custom domain is used (not confirmed): check that the records are unchanged, and turn on the registrar second factor
* F. Rotate secrets. Note: do this early, right after A and before D is announced, even though it is listed last
  * Rotate every secret in [secrets-inventory.md](secrets-inventory.md), also those of the new project. Do it before step D is announced
* G. Check
  * Sign in with a test account, check that one user cannot see another and `anon` reads no table
  * Write the date, the sha256 of the backup used and the number of accounts erased again in the Notion log. Never write ids

Targets, for five people, one owner, no on call:

* Recovery time objective, RTO: 48 hours to a working app in a new project. The restore itself takes hours, the rest is accounts, settings and checks
* Recovery point objective, RPO: 7 days (machine intact), up to about 30 days (machine lost), see above
* These are goals, not promises. The drill below measures them

Telling the pilot people (the owner sends it, in Spanish and English):

* While the app is down: "The app is paused for maintenance. Your data is safe in an encrypted copy. We will write again when it is back"
* After a restore: "We restored the app from a copy. Entries after DATE may be missing. Please enter them again. Please sign in again"
* If data may have left: use the templates in [breach-response.md](breach-response.md). Say "change your password" only when it is true

## Restore test and drill

The real restore test on gym-QAE needs the QAE `DATABASE_URL`, which only the owner has. **Pending for the owner.** Do not put it in the repository. Follow the checklist in [breach-response.md](breach-response.md).

Drill, once before the pilot grows and then every 6 months:

* [ ] Pretend the work machine is lost. Use only the offline disk, the paper passphrase and a clean device
* [ ] Open the newest offline copy with `db:backup:verify` and note the sha256
* [ ] Restore it into an empty test project and sign in with a test account
* [ ] Write the time from start to a working sign in. The target is under 48 hours
* [ ] Check that the account recovery codes are where the checklist says
* [ ] Open an issue for each gap and note the drill in the Notion bulletin

| Date | What was done | Backup age | Time taken | Result | By |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Open points for the owner

* The place of the offline and the away copies, and whether an existing storage service is used
* The dated restore test on gym-QAE, then on gym-dev
* Every row of the account checklist
* Supabase backups on the current plan: check the pricing page and write the answer here
* The separate operating system user, yes or no
* The legal reviewer for the report to authorities
* A decision recorded in an ADR only if the owner changes where backups live, as an update of ADR 0031. No new decision was taken in this PR
