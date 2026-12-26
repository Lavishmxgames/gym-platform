Español: [passwords.es.md](passwords.es.md)

# Passwords

* One shared policy for new passwords is enforced on the server in sign up, change and reset (issue 44)
* Messages say why a password is refused and never reveal whether an account exists
* A failed sign in has a time floor, and sign in accepts older short passwords
* The Supabase panel settings are owner steps, listed below
* Related: [auth.md](auth.md), [security.md](security.md), [session-security.md](session-security.md), [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md)

## The policy

* One place: `packages/shared/src/password-policy.ts`. Sign up, password change and reset use it, on the server, and the screens show the same numbers
* Follows NIST SP 800-63B (revision 4): length over composition rules, a check against common and context specific passwords, no periodic change, no truncation
* Minimum: 15 characters (Unicode code points). NIST asks 15 for a password that is the only factor, and 8 when it is part of multi factor. The second factor for coach and admin is TOTP, see ADR 0041 and [mfa.md](mfa.md)
* Maximum: 72 bytes of UTF-8. bcrypt, which Supabase uses, stops reading after 72 bytes and the rest would be ignored. NIST asks to accept at least 64 characters, which fits for ASCII. Accented letters take 2 bytes and emoji 4, so the limit in characters is lower for them
* Nothing is trimmed, cut or normalized. Spaces and any Unicode text are allowed. A phrase of several words is the advice we give
* No rules about digits, capitals or symbols, and no forced change over time
* Refused, with a message that says why:
  * `too_short` and `too_long`
  * `repetitive`: one to three different characters, a short unit repeated, or a run such as `123456789012345` or `abcdefghijklmnop`
  * `common`: a short list of well known passwords and phrases, and words such as `password`, `contrasena`, `qwerty` with little else around them, also with usual swaps such as `p@ssw0rd`. The list is small and reviewed by hand in `password-policy.ts`, there is no dependency
  * `context`: the part of the email before the `@`, each word of the display name (4 characters or more) and the name of the app
* The context check needs the person. Sign up knows the email. The account screen also reads the own display name, with row level security, and a failed read only skips the name
* The current password is not checked against the policy (`currentPasswordSchema`, `signInSchema`): an account made before the policy may have a shorter one and must be able to sign in and change it

## What was reviewed

| Place | Finding | Change |
| --- | --- | --- |
| Sign up | Only a length check of 10, a refusal from Supabase became a generic "could not create the account" | Policy on the server before anything is sent, the reason is shown, a refusal of the panel setting is shown as a weak password |
| Sign in | Used the new password rule, so an older short password got "check the password" and could never sign in | Own schema, only present and at most 72 bytes |
| Password change | Same length rule, no context | Policy plus email and display name, checked before the current password is tried so a weak new password does not use up an attempt |
| Reset by email | Same form and action as the change | Same policy, a recovery session is not exempt from it |
| Reset request | Same answer for any email, already padded to a time floor | No change |
| Messages | Text with a fixed `10` | The numbers come from the policy, one message per reason, in es and en |
| Min length constants | `PASSWORD_MIN_LENGTH` in `auth.ts` | Moved to `password-policy.ts`, still exported from `@gym/shared` |
| Docs for the pilot | "at least 10 characters" | 15 |

## No account enumeration

* Sign up: the policy is checked before Supabase is called, so a weak password gets the same answer for any email. With sign ups closed, Supabase answers the closed state before it looks at the email. For an open project Supabase answers the same for an address that exists. The weak password answer of the panel setting has no email in it
* Sign in: one message for an unknown email and a wrong password. A failed sign in now waits for the same floor as the reset request (`MIN_RESPONSE_MS`, 2 seconds), so the time does not tell them apart. A sign in that works is not slowed down. Whether Supabase answers an unknown email faster is not verified, the floor makes it irrelevant as long as Supabase answers in under 2 seconds
* Reset request and email change: unchanged, the same answer and the same floor
* Not covered: the time of a sign up for an address that has an account, see Known limits in [auth.md](auth.md)

## Supabase panel checklist for the owner

* Do these in each project (gym-dev, gym-QAE and production), then write the value you see in the Notion log. Nothing here is assumed to be set today
* Where: Authentication, Sign In / Providers, Email, then the password settings. The names of the fields can change, they are written as of the last check of the docs and are not verified in the panel
  * Minimum password length: set 15, the same as the app. A value above 15 would refuse passwords the app accepts, with a generic message. A lower value does no harm, because the app checks too
  * Password requirements (digits, lowercase, uppercase, symbols): keep none. A required character type refuses good phrases and goes against NIST
  * Prevent use of leaked passwords (HaveIBeenPwned): turn on if the plan has it. The Supabase docs say it is available on the Pro Plan and above, checked on 2026-12-25. If the project is on the Free plan the field is not available: leave it off and write that in the log. The app does not call HaveIBeenPwned itself
  * Secure password change and Require current password: keep off, the app asks for the current password itself (see auth.md)
* After changing them, try on gym-QAE: a 14 character password is refused, a phrase of 15 or more is accepted, `Password123456789` is refused
* Result to log: the three values and the plan, with the date

## Open points

* Leaked password check against HaveIBeenPwned in the app: not built. It would send the first 5 characters of a SHA-1 hash (k-anonymity), needs a rule for when the service is down (fail open), and a line in the privacy notice. It is worth it only if the plan has no panel setting
* Second factor: built for coach and admin in issue 130, [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md) and [mfa.md](mfa.md). Optional for athletes
* The common password list has to be kept by hand. A bigger list can come with the HaveIBeenPwned check
* Accounts created before this change keep their password until they change it. The policy is not applied at sign in
* The time of a sign up for an existing address is not padded
* The password is not Unicode normalized (NFC or NFKC). Supabase hashes the bytes it receives, so another keyboard or device may send an accent in decomposed form (NFD) and fail to match. Fixing it needs normalization at sign in and a plan for older accounts
* The repeat check only looks at the whole text being one short unit repeated, not at a repeat inside a longer text, by design
* The HTML `minLength` and `maxLength` of the forms count UTF-16 units. The server is authoritative
