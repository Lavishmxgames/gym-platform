Español: [breach-response.es.md](breach-response.es.md)

# Breach response

* What to do when health data or personal data may have reached someone who should not have it
* Scope: the pilot (five close people), the web app, the Supabase projects, backups, email and the accounts of the owner
* Related: [security.md](security.md), [secrets-inventory.md](secrets-inventory.md), [backups.md](backups.md), [vulnerability-triage.md](vulnerability-triage.md), [account-export-erasure.md](account-export-erasure.md), [SECURITY.md](../SECURITY.md)
* This is a technical procedure. It is not legal advice. Every point marked **LEGAL** needs the legal reviewer before the pilot opens to people outside the close circle (issues #70 and #21)

## What counts as a breach

* Health data or an identifier of a person seen, copied, changed or lost by someone who has no right to it
* Examples:
  * a user reads rows of another user, or a coach reads data without consent
  * a database password, a secret key or a backup passphrase is exposed
  * a backup file is lost, copied to a shared folder or stolen
  * data shows up in a log, an email, an error page or an export that went to the wrong person
  * an account of the owner (GitHub, Vercel, Supabase, Brevo) is taken over
* When in doubt, treat it as a breach and start at step 1. Closing it as a false alarm is cheap

## Who decides and who notifies

| Role | Who | Does |
| --- | --- | --- |
| Incident lead and decision maker | The owner | Declares the incident, decides to notify, signs every notice |
| Technical contact | The owner, with a coding agent for analysis only | Contains the problem, rotates secrets, collects facts |
| Legal reviewer | A person with legal training, **not named yet. LEGAL** | Says if the law applies, which deadline runs and who must be told |
| Notices to people | The owner | Writes and sends, in plain Spanish and English |
| Notices to authorities | The owner, with the legal reviewer | Files the report, if the legal reviewer says it is required |

* An agent never decides to notify and never sends a notice. It prepares facts and drafts for the owner
* If the owner is not reachable, the first steps (containment) can be done by anyone with access. The notices wait for the owner

## First hours: contain

1. Write the time you learned about it. This starts every clock below
2. Stop the leak:
   * exposed secret: rotate it with [secrets-inventory.md](secrets-inventory.md). The database password and the Supabase keys come first
   * wrong access rule: turn the feature off (for example `NUTRITION_ENABLED=false` in Vercel) or revoke the grant, and keep the evidence
   * hijacked account: change the password, end all sessions, turn on two factor
   * leaked backup: the file is encrypted, check that the passphrase was never stored next to it. If it was, treat the data as exposed
3. Do not delete logs or rows that show what happened. Copy the facts first
4. Do not paste personal data into issues, chat, Notion or a model. Use opaque ids and counts only
5. Open a private note outside the repository with the record below

## Assess

* What data: health data (body metrics, nutrition, workouts, check ins, pain or injury notes), account data (email, name), or only technical data
* How many people, and which. In the pilot this is a small list: name them in the private note only
* How long it was open, and whether anyone actually accessed it
* Was the data encrypted or unreadable for the one who got it (for example an encrypted backup without the passphrase)
* Could the person be harmed: discrimination, embarrassment, money, safety. Health data is high risk by default
* Where the people live. This decides which law applies. **LEGAL**

## Time limits, as they apply

Only the facts we have checked are written as facts. Everything else is marked for the legal reviewer. Do not rely on this table without that review.

| Rule | What it says | Status |
| --- | --- | --- |
| GDPR art. 33 (EU and EEA) | The controller notifies the supervisory authority without undue delay and, where feasible, within 72 hours of becoming aware, unless the breach is unlikely to risk the people. A late report says why | Known rule. Whether it applies to us depends on where the people live and on who the controller is. **LEGAL** |
| GDPR art. 34 | Tell the affected people without undue delay when the breach is likely to be a high risk to them. Health data usually is | Known rule. **LEGAL** |
| GDPR art. 33(2) | The processor (Supabase, Vercel, Brevo) tells the controller without undue delay. Ask each provider for its notice process | Known rule. Provider terms to be checked, see issue #70. **LEGAL** |
| Mexico, LFPDPPP | Obligation to tell the holders when a breach seriously affects their property or moral rights. The text and its deadline changed with the law of 2025 and its regulation | We have not confirmed the current wording, the deadline or the authority to notify. Do not invent a number. **LEGAL** |
| USA, FTC Health Breach Notification Rule | May apply to health apps that are not covered by HIPAA, with its own notice times | Applies only if people in the USA use the app. **LEGAL** |

* Plan with the strictest clock: 72 hours from awareness, until the legal reviewer says otherwise
* The pilot has five close people who know the owner. Telling them directly and fast is the first duty, whatever the law says
* Which authority and which form: **LEGAL**. Nothing is filed before the owner and the legal reviewer agree

## Notify

Affected people:

* Send as soon as the facts are clear, do not wait for a perfect picture. Say it in Spanish first, then English
* Say: what happened, what data, when, what we did, what they can do, how to reach the owner
* Do not blame, do not minimize, do not promise what we cannot check
* Channel: a direct message from the owner or an email. Never include the data itself in the notice
* If the leaked data was health data, offer to erase the account or to export their data (see [account-export-erasure.md](account-export-erasure.md))

Authorities and providers:

* Authority: only after the legal reviewer says it is required. The owner files it
* Providers: report to Supabase, Vercel or Brevo through their security contact if the cause is on their side, and ask for their logs
* Researchers who reported it: answer with the template in [vulnerability-triage.md](vulnerability-triage.md)

## Record, without personal data

Keep this record outside the repository. In Notion, write only the lines that are safe.

* Incident id and short name
* Date and time of: start (if known), awareness, containment, notices sent
* What kind of data, the categories only (for example "body weight and check in notes")
* Number of people affected. Never names, emails or health values
* Opaque user ids, only in the private note, never in the repository, an issue or Notion
* Cause and the fix in one or two lines
* Who decided what, and when
* Who was told, which day, by which channel
* Open actions, each as an issue with `type: security`
* A lesson learned for [security.md](security.md) or the threat notes

## Contact templates

Fill the brackets. Keep it short. Review with the owner before sending. Never add the data itself.

### To affected people

```
ES
Hola [nombre]. Te escribo porque el [fecha] detectamos un problema de seguridad en la app: [qué pasó, en una frase].
* Qué datos pudieron verse: [categorías, por ejemplo peso y notas de chequeo]
* Qué hicimos: [medida, por ejemplo cambiamos las claves y cerramos el acceso]
* Qué puedes hacer: [por ejemplo cambiar tu contraseña, exportar o borrar tu cuenta]
* Si tienes dudas, escríbeme a [contacto]
Lamento lo ocurrido y te cuento cualquier novedad.

EN
Hi [name]. I am writing because on [date] we found a security problem in the app: [what happened, in one sentence].
* What data could have been seen: [categories, for example weight and check in notes]
* What we did: [action, for example we changed the keys and closed the access]
* What you can do: [for example change your password, export or delete your account]
* If you have questions, write to me at [contact]
I am sorry about this and I will tell you any news.
```

### To the supervisory authority (only if the legal reviewer says so)

```
EN
* Controller and contact: [owner, email]
* Nature of the breach and categories of data and people, with approximate numbers: [text]
* Likely consequences: [text]
* Measures taken or proposed: [text]
* Date and time of awareness and of this notice: [text]
* Reason for delay, if past 72 hours: [text]
```

The form and language depend on the authority. **LEGAL**

### To a provider

```
EN
We think an incident may involve your service in project [id or name]. Time window: [from, to]. Please confirm if you saw anything unusual, share the relevant logs, and tell us your breach process and contact. Do not send personal data by email.
```

## Drill checklist

Run once before the pilot opens to more people, then every 6 months. Use gym-QAE and fake data only.

* [ ] Pick a scenario, for example "a backup file was copied to a shared folder" or "the QAE database password appeared in a log"
* [ ] The owner declares the incident and writes the awareness time
* [ ] Contain: rotate the secret from [secrets-inventory.md](secrets-inventory.md) on gym-QAE and check the app still works
* [ ] Fill the record above with fake data, in a private note
* [ ] Draft the notice to people from the template and read it aloud, is it clear to a person who is not technical
* [ ] Find the security contact of Supabase, Vercel and Brevo and write where it is
* [ ] Measure the time from awareness to a draft notice. The target is under 24 hours, so there is room inside 72
* [ ] Ask the legal reviewer to confirm each **LEGAL** row and write the answer here
* [ ] Open an issue for every gap and note the drill in the Notion bulletin

## Backups: restore test checklist

The scripts and their guard tests exist. The real restore test needs the `DATABASE_URL` of gym-QAE, which only the owner has. **Pending for the owner.** Do not put the URL in the repository.

* [ ] `cd packages/db`, then `pnpm db:backup:qae` and type a passphrase of 12 characters or more
* [ ] `pnpm db:backup:verify -- "$HOME/Backups/gym/gym-qae-<date>.dump.gpg"` shows the tables of `public`
* [ ] `pnpm db:restore:check -- "$HOME/Backups/gym/gym-qae-<date>.dump.gpg" --compare` ends with `restore: OK` (needs Linux, `gpg` and the PostgreSQL 17 server tools)
* [ ] Restore into an empty Supabase project with the steps of [backups.md](backups.md), then sign in with a test account and check that one user cannot read another
* [ ] Check that the backup folder is outside the repository and outside a synced folder, and that only the owner can open it
* [ ] Check that the passphrase is not stored next to the file
* [ ] Do the same for gym-dev before the pilot grows, with the owner at the terminal
* [ ] Note the date and the sha256 in the Notion log. Never the passphrase

Already verified in the repository, by reading the scripts and by tests (`packages/db/src/backup-posture.test.ts`):

* Encryption with gpg symmetric AES256, the dump goes through a pipe and no readable file is written
* The passphrase goes through standard input, the database password through the environment of one child process
* The script refuses a folder inside a repository, and the folder and the file are set to the owner only on POSIX systems
* The output prints only the file name, the size and the sha256

## Pending for the legal reviewer

* Who the controller is and which law applies to each person of the pilot (issue #70, issue #21)
* The current Mexican wording and deadline (LFPDPPP and its regulation), and the authority to notify
* Whether GDPR or the FTC rule applies, and from which number of people
* Whether the privacy notice must name the breach procedure
* The breach terms of Supabase, Vercel and Brevo, and the region of Brevo (issue #70)
* The wording of the templates above
