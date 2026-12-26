Español: [email-authentication.es.md](email-authentication.es.md)

# Email authentication and fake email defense

* Issue 33, reviewed on 2026-12-26. Result: no flaw found in the repository. SPF, DKIM, DMARC and the link lifetime live in the DNS, Brevo and Supabase panels, so they are owner checks
* Related: [auth.md](auth.md), [pilot-invitations.md](pilot-invitations.md), [secrets-inventory.md](secrets-inventory.md), [vulnerability-triage.md](vulnerability-triage.md), issue 19 (slow recovery emails and short link life)
* Never write a real domain, address, DNS value or key in the repository, an issue or a PR. This page uses `<sending-domain>` and `<app-domain>`

## What each check is for

* SPF: a DNS record that lists who may send email for `<sending-domain>`. A receiver can refuse a sender that is not listed
* DKIM: the sender signs each email and publishes the public key in the DNS. It proves the email was not changed and came from a holder of the key
* DMARC: a DNS record that says what to do when SPF and DKIM do not match the visible From domain, and where to send reports
* Together they make it hard to send a fake email that looks like it comes from the app, and they help real emails avoid spam folders (the slow delivery of issue 19)

## How emails are sent

* Supabase Auth sends confirmation, recovery and email change emails through a custom SMTP at Brevo, see [environments.md](environments.md)
* Today the sender is one verified single sender, without an own domain. Emails sent in the name of an address at a free provider (Gmail, Outlook) can land in spam or be refused, because that provider's SPF, DKIM and DMARC do not authorize Brevo, see [pilot-invitations.md](pilot-invitations.md)
* The lasting fix is an own `<sending-domain>`. Buying or choosing it is a decision of the owner

## Owner checklist: configure

* [ ] Brevo, Senders, Domains and IPs: add `<sending-domain>` and copy the records Brevo shows. Brevo shows the exact values, copy them from there and nowhere else
* [ ] DNS of `<sending-domain>`: add the Brevo code record, the DKIM record or records, and the SPF record. A domain has only one SPF record, so merge Brevo into it if one exists
* [ ] Brevo: press the authenticate button and wait until it shows the domain as authenticated
* [ ] DNS: add a DMARC record at `_dmarc.<sending-domain>`, first in the stage `none` with a reports mailbox the owner reads (see the proposal below)
* [ ] Supabase, Authentication, Emails, SMTP Settings: set the sender address on `<sending-domain>` and a sender name that people recognize. Send a test email
* [ ] Supabase, Authentication, URL Configuration: Site URL and Redirect URLs use `https://<app-domain>`, see [auth.md](auth.md)
* [ ] Rotate nothing now. If the SMTP key was shown to anyone else, follow [secrets-inventory.md](secrets-inventory.md)

## Owner checklist: verify

* [ ] Brevo shows the domain as authenticated (DKIM and the code record)
* [ ] From a terminal, with placeholders replaced by the owner. Expected result in brackets
  * `dig +short TXT <sending-domain>` [one line starting with `v=spf1` that includes the Brevo include shown in the panel, and ends in `~all` or `-all`]
  * `dig +short TXT <dkim-selector>._domainkey.<sending-domain>` or `dig +short CNAME <dkim-selector>._domainkey.<sending-domain>` [the key or the Brevo target shown in the panel. The selector name is in the panel]
  * `dig +short TXT _dmarc.<sending-domain>` [one line starting with `v=DMARC1` and the chosen `p=`]
* [ ] Send a real recovery email to a mailbox the owner controls. Open "show original" or "view source" in the mail app. Expected: `spf=pass`, `dkim=pass`, `dmarc=pass`, and at least one of SPF or DKIM passes with a domain that matches (or is a subdomain of) the From domain. That is what DMARC calls alignment
* [ ] Repeat with an Outlook or Hotmail mailbox, the hardest case for the pilot, and note the delivery time
* [ ] A public checker for SPF, DKIM and DMARC may be used instead of `dig`. Type only the domain, never a private address
* [ ] Write the result in the cybersecurity bulletin (Notion) and, if a decision was taken, in an ADR. The date and the stage of DMARC go there

## DMARC stages (proposal for the owner, not a decision)

* Stage 1, `p=none`: collect reports for about two to four weeks and fix any real sender that fails. No email is blocked
* Stage 2, `p=quarantine`, optionally with `pct` raised in steps: failing emails go to spam. Only when stage 1 shows every real sender passes
* Stage 3, `p=reject`: failing emails are refused. Only after a quiet period in stage 2
* Go back one stage if a real email stops arriving. The owner decides each move and logs the date
* If the owner decides this as a rule, it becomes an ADR. Until then it is only a proposal

## Provider documentation

* Supabase, custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp, checked on 2026-12-26. It tells to set up DKIM, DMARC and SPF with the email service, and warns that a default sender is only for testing
* Supabase, email templates: https://supabase.com/docs/guides/auth/auth-email-templates, checked on 2026-12-26. It lists the template variables and warns that some mail scanners open the link and use it up
* Brevo, authenticate a domain: not fetched. The Brevo help pages refused an automated request on 2026-12-26. Check in the dashboard (Senders, Domains and IPs), which shows the records to publish
* The exact default and the maximum of the email OTP expiration: not verified. Check in the dashboard

## What the emails say and the link rules

* The repository has no email templates. Supabase sends its default templates, or the ones the owner edited in the dashboard (Authentication, Emails, Templates). A search of the repository on 2026-12-26 found no template files and no email text that asks for a password
* What the app sends in each case
  * Invitation: there is no invitation email. The owner creates the accounts with Auto Confirm and hands over a temporary password through another channel, see [pilot-invitations.md](pilot-invitations.md)
  * Confirmation, recovery and email change: Supabase sends a link built with the `redirectTo` of the app. The app builds it from the verified origin of the request, `trustedOrigin()` in `apps/web/src/lib/origin.ts`, which only accepts `https` (plain `http` only for the local machine)
  * The callback `src/app/auth/callback/route.ts` exchanges the one time code and only follows paths of this site
* The default Supabase templates have, in general terms, a link or button and no field to type a password. Owner check: open each template in the dashboard once and confirm that it still has no request for a password, and that its links use `{{ .ConfirmationURL }}`
* The password is typed only in the app, in the pages of `<app-domain>`. A recovery link opens My account, which does not ask for the current password only in a verified recovery session, see [auth.md](auth.md)

## Link expiry and single use: owner checks

* Single use: the link carries a one time code. After the first use, or after a mail scanner opens it, it fails with `otp_expired`, and the app tells the person calmly, see [auth.md](auth.md)
* Expiry: Supabase, Authentication, Sign In / Providers, Email, "Email OTP Expiration" (name may differ). Record the current value in [pilot-invitations.md](pilot-invitations.md), which is acceptance criterion 1 of issue 19
* Balance: a short life limits a stolen link, a long life helps slow delivery. Issue 19 decides whether to lengthen it. This page does not repeat that decision
* Owner checks
  * [ ] The expiration is set to the value decided in issue 19, and it is not above the maximum Supabase allows. Check in the dashboard
  * [ ] A used link does not work a second time (try it once with a test account)
  * [ ] The recovery session lasts at most one hour in the app (`RECOVERY_WINDOW_SECONDS`)

## Automated check

* `apps/web/src/email-authentication.test.ts` guards two things
  * The repository has no email template files (any `.html` or `.htm` under a `supabase/` folder, or a folder named like email templates) and no Supabase `config.toml` with email template or SMTP sections. So nobody adds a template that asks for a password without a review
  * Every source file that gives Supabase a link for an email builds it from `trustedOrigin()`. The test only reads that text. The rule that only `https` addresses pass, outside the local machine, is covered by `apps/web/src/lib/origin.test.ts`
* It cannot see the dashboard. SPF, DKIM, DMARC, the templates in the dashboard and the expiry stay manual

## Not verified

* SPF, DKIM, DMARC, the Brevo domain state and the real expiry value, because they are in panels the agent cannot see
* The Brevo documentation, see above
