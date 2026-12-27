Español: [README.es.md](README.es.md)

# Documentation index

* Every document is written in English, in `NAME.md`
* Its Spanish counterpart is `NAME.es.md`, next to it. The rules are in [CONTRIBUTING.md](../CONTRIBUTING.md)
* ADRs have a short Spanish counterpart with the status, a summary and the decision
* Check the pairs with `node scripts/check-docs-pairs.mjs`

## Pair status

* Done: the Spanish counterpart exists
* In progress: the Spanish counterpart is not written yet
* Exempt: data or template, no counterpart needed

## Guides

* [architecture.md](architecture.md): Architecture overview. Spanish counterpart: Done
* [setup.md](setup.md): Setup guide. Spanish counterpart: Done
* [environments.md](environments.md): Environments and variables. Spanish counterpart: Done
* [migrations.md](migrations.md): Procedure for migrations. Spanish counterpart: Done
* [runbooks.md](runbooks.md): Operational runbooks. Spanish counterpart: Done
* [security.md](security.md): Security baseline. Spanish counterpart: Done
* [image-credits.md](image-credits.md): Origin and license notes of the photos on the home page. Spanish counterpart: Done
* [providers.md](providers.md): Providers, regions and safeguards, work file for the legal review. Spanish counterpart: Done
* [emotes.md](emotes.md): Brief, license checklist and usage rules for the emote set. Spanish counterpart: Done
* [cookie-theft.md](cookie-theft.md): Cookie theft review, third party origins and CSP readiness. Spanish counterpart: Done
* [backend-attacks.md](backend-attacks.md): Inventory of server actions and routes, direct attacks. Spanish counterpart: Done
* [bots-abuse.md](bots-abuse.md): Abuse by bots, limits of attempts, CAPTCHA review, owner checklist. Spanish counterpart: Done
* [write-limits.md](write-limits.md): Rate limit of writes in the database, buckets and limits, owner checklist. Spanish counterpart: Done
* [session-security.md](session-security.md): Session cookies, lifetime, sign out scopes, password and email changes. Spanish counterpart: Done
* [auth.md](auth.md): Authentication. Spanish counterpart: Done
* [mfa.md](mfa.md): Second factor (TOTP) for coach and admin, what the database enforces, runbook for a lost factor. Spanish counterpart: Done
* [passwords.md](passwords.md): Password policy, review and Supabase panel checklist. Spanish counterpart: Done
* [admin-access.md](admin-access.md): Admin access, the only path to assign a role, default password guard and dashboard inventory. Spanish counterpart: Done
* [email-authentication.md](email-authentication.md): Email authentication (SPF, DKIM, DMARC), link rules and fake email defense. Spanish counterpart: Done
* [threat-notes.md](threat-notes.md): Threat notes. Spanish counterpart: Done
* [SECURITY.md](../SECURITY.md): How to report a vulnerability. Spanish counterpart: Done
* [vulnerability-triage.md](vulnerability-triage.md): Vulnerability triage, target times and notice template. Spanish counterpart: Done
* [secrets-inventory.md](secrets-inventory.md): Secrets inventory, rotation and exposure response. Spanish counterpart: Done
* [traffic-floods.md](traffic-floods.md): Plan for traffic floods, provider limits, alerts and response. Spanish counterpart: Done
* [supply-chain-and-installers.md](supply-chain-and-installers.md): Files the app receives, scripts and installers, integrity measures. Spanish counterpart: Done
* [supply-chain.md](supply-chain.md): Supply chain controls of ADR 0033, how each is tested, allowed actions, dependencies to watch, owner checklist. Spanish counterpart: Done
* [backdoors.md](backdoors.md): Audit for backdoors, privileged roles and functions with owner and reason, debug and hidden access, owner checklist. Spanish counterpart: Done
* [catalog-audit.md](catalog-audit.md): Read only audit of the real catalog, how the owner runs it and reports. Spanish counterpart: Done
* [zero-day-response.md](zero-day-response.md): Zero day response, kill switches, smallest surface and the Node floor. Spanish counterpart: Done
* [backups.md](backups.md): Encrypted local backups. Spanish counterpart: Done
* [breach-response.md](breach-response.md): Breach response, who decides, who is told and when. Spanish counterpart: Done
* [ransomware.md](ransomware.md): Ransomware readiness, copies 3 2 1, accounts checklist, recovery plan and drill. Spanish counterpart: Done
* [prompt-injection.md](prompt-injection.md): Prompt injection review, findings, binding rules for any AI feature, test corpus and owner checklist. Spanish counterpart: Done
* [e2e.md](e2e.md): End to end tests. Spanish counterpart: Done
* [agents-and-review.md](agents-and-review.md): Agents, roles and independent review. Spanish counterpart: Done
* [work-batches.md](work-batches.md): Work in batches and the rule for new issues. Spanish counterpart: Done
* [accessibility.md](accessibility.md): Accessibility. Spanish counterpart: Done
* [pwa.md](pwa.md): Installable app (PWA). Spanish counterpart: Done
* [design-tokens.md](design-tokens.md): Design tokens. Spanish counterpart: Done
* [i18n.md](i18n.md): Internationalization. Spanish counterpart: Done
* [glossary.md](glossary.md): Glossary. Spanish counterpart: Done

## Features

* [data-model.md](data-model.md): Data model and row level security. Spanish counterpart: Done
* [account-export-erasure.md](account-export-erasure.md): Account export, erasure and role audit. Spanish counterpart: Done
* [pilot-invitations.md](pilot-invitations.md): Pilot invitations and CAPTCHA. Spanish counterpart: Done
* [check-in.md](check-in.md): Daily check-in. Spanish counterpart: Done
* [exercise-catalog.md](exercise-catalog.md): Exercise catalog. Spanish counterpart: Done
* [exercise-catalog-gaps.md](exercise-catalog-gaps.md): Exercise catalog gaps. Spanish counterpart: Done
* [exercise-library.md](exercise-library.md): Exercise library. Spanish counterpart: Done
* [exercise-history.md](exercise-history.md): Exercise history and progress charts. Spanish counterpart: Done
* [one-rep-max.md](one-rep-max.md): One rep max and percent loads. Spanish counterpart: Done
* [programs.md](programs.md): Training programs. Spanish counterpart: Done
* [workout-log.md](workout-log.md): Workout log. Spanish counterpart: Done
* [nutrition.md](nutrition.md): Nutrition. Spanish counterpart: Done
* [evidence-photo-food-estimate.md](evidence-photo-food-estimate.md): Evidence for estimating food from a photo. Spanish counterpart: Done
* [training-evidence.md](training-evidence.md): Evidence for strength and aerobic training. Spanish counterpart: Done
* [nutrition-evidence.md](nutrition-evidence.md): Evidence for nutrition around training. Spanish counterpart: Done
* [nutrition-copy-review.md](nutrition-copy-review.md): Nutrition copy review for the health reviewer. Spanish counterpart: Done
* [nutrition-design-note.md](nutrition-design-note.md): Nutrition design note and criteria audit of issues 209 and 210. Spanish counterpart: Done
* [nutrition-reviewer-brief.md](nutrition-reviewer-brief.md): Short brief for the health reviewer of nutrition. Spanish counterpart: Done
* [release-switch.md](release-switch.md): Release switch for nutrition. Spanish counterpart: Done

## Decisions

* [adr/README.md](adr/README.md): Index of the ADRs 0001 to 0032. Spanish counterpart: In progress
* adr/0001 to adr/0032: One decision per file, listed in the ADR index. Spanish counterpart: In progress
* [adr/0000-template.md](adr/0000-template.md): Template for new ADRs. Spanish counterpart: Exempt

## Examples

* [examples/README.md](examples/README.md): Import examples for routines, programs and nutrition. Spanish counterpart: Exempt
* `examples/*.json`, `examples/*.md`: The sample files themselves. Spanish counterpart: Exempt
