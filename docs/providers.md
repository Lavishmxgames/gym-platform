Español: [providers.es.md](providers.es.md)

# Providers, regions and safeguards

* Issue 70. First research pass read on 2026-12-26
* Nothing here is signed off by a lawyer. Every item marked LEGAL waits for a lawyer
* Nothing here is legal advice. It is a work file to prepare the legal review
* Vercel, Supabase and Cloudflare were read through a web reader that returns summaries. That is a tool summary, not a literal quote. Brevo was read from the official page text
* EUR-Lex could not be opened. The dashboards, the contracts and the real plans were not reviewed
* How to read it: a claim is a fact read in the named source, unless the line says Interpretation. The sources for Vercel, Supabase and Cloudflare are tool summaries
* GDPR article numbers are to be confirmed by the legal reviewer, because EUR-Lex was not opened
* Related: [security.md](security.md), [breach-response.md](breach-response.md), [environments.md](environments.md)

## Vercel

* Entity: Vercel Inc., Delaware corporation, Covina, California
* Processing: functions run in `fra1` (Frankfurt), pinned in `apps/web/vercel.json`. The CDN has 126 points of presence in 51 countries
* In a regional outage, traffic is rerouted to the next closest region of a list that includes other regions (`fra1` goes to `bru1`, `cdg1`, `lhr1` and on, down to `iad1`). Automatic function failover is Enterprise only
* DPA (fact, tool summary): Vercel Data Processing Addendum, declared last update 2026-03-17. It is part of the Terms by reference (section 11.1) and is accepted by accepting the agreement. It is not signed separately
* Fact, tool summary: the DPA says it applies to Enterprise and Pro customers and does not mention Hobby. The Terms limit Hobby to personal or non commercial use (section 4). The team plan is not recorded in the repo ([traffic-floods.md](traffic-floods.md))
* Interpretation, LEGAL: severity is high if the plan is Hobby
* Transfer tool (fact, tool summary): standard contractual clauses (SCCs) 2021/914, modules 1, 2 or 3 by role, Irish law, plus the UK addendum. The DPA does not mention the EU-US Data Privacy Framework (DPF). The trust center lists the DPF, the Swiss-US DPF and the UK Extension as compliance. Certification was not read
* Subprocessors: list at the trust center. Names read: Honeycomb, Datadog, Microsoft, Google, AWS. No locations read
* How to be notified: write to privacy@vercel.com to subscribe. The notice period to object is 5 calendar days and the only remedy is to terminate the contract
* Breach notice (DPA 8.3): without undue delay after the incident is confirmed. No hour limit
* Sources, read on 2026-12-26:
  * https://vercel.com/legal/dpa
  * https://vercel.com/legal/terms
  * https://vercel.com/docs/regions
  * https://security.vercel.com/

## Supabase

* Entity: by default Supabase Pte. Ltd., Singapore. Through AWS Marketplace, Supabase, Inc. (Delaware). Governing law California, ICC arbitration
* LEGAL: no EU adequacy decision for Singapore was verified
* Processing: the DPA says the main database and its backups are stored in the region the customer chooses (6.1). Logs, telemetry and support records may be processed elsewhere
* Region: Frankfurt, declared by the owner on 2026-12-24 ([environments.md](environments.md))
* DPA (fact, tool summary): accepted by accepting the agreement, no separate signing. Acceptance has the same effect as signing the SCCs
* The plan is Free ([environments.md](environments.md)). It is not verified that the DPA applies to every plan. LEGAL, and the owner checks the dashboard
* Context: the DPA text read had no plan limit, only feature conditions. That does not prove the Free plan is covered
* Transfer tool (fact, tool summary): SCCs 2021/914 module 2 and module 3, Irish law and courts, plus UK and Swiss addenda. The DPF is not mentioned
* Subprocessors: public list with an email subscription form. 30 days notice, 5 days to object. The names are in a PDF that could not be read
* Breach notice (DPA 10.1): without undue delay and where feasible within 48 hours after the incident is confirmed. Privacy contact in the DPA: privacy@supabase.io
* Sources, read on 2026-12-26:
  * https://supabase.com/terms
  * https://supabase.com/legal/customer-resources/data-processing-addendum
  * https://supabase.com/legal/customer-resources/subprocessor-list

## Cloudflare (Turnstile)

* Entity: Cloudflare, Inc., San Francisco, US
* Processing: no region is published for Turnstile. Not verified
* Roles: processor when it protects the customer site, controller when it improves bot detection, on legitimate interest. Signals: IP, TLS fingerprint, User-Agent, sitekey, origin. No retention period and no transfers are stated. The page shows no version or date
* DPA (fact, tool summary): customer DPA v6.4, effective 2026-04-03 as read. Accepted with the main agreement. It is not verified that it covers free Turnstile use. LEGAL
* Transfer tool (fact, tool summary): SCCs (modules 2 and 3, plus UK and Swiss addenda) for restricted transfers. DPF transfers are not restricted, and if the certification lapses the SCCs apply. Certified in the Global CBPR/PRP system
* Subprocessors: public page. The DPA requires adding them 30 days ahead, with 10 days to object. No subscription method was found
* Breach notice: without undue delay. No hour limit
* Sources, read on 2026-12-26:
  * https://www.cloudflare.com/cloudflare-customer-dpa/
  * https://www.cloudflare.com/turnstile-privacy-policy/
  * https://www.cloudflare.com/gdpr/subprocessors/

## Brevo (email)

* Entity: French SAS, Paris trade register 498 019 298, rue Salneuve 75017 Paris (Terms, clause 1.1)
* The signing entity depends on the country of the account. US, Canada and Mexico sign with Brevo Inc. (Delaware, Austin office). Germany, Switzerland and Austria sign with Brevo GmbH (Berlin). Stated in the research, not re-verified (the page needs JavaScript)
* LEGAL: if the owner account is in Mexico, the contract may be with Brevo Inc. Confirm in the billing and legal details of the account
* Processing (DPA Annex 2): OVH (France, servers in France) and Google Cloud (France, servers in Belgium). Cloudflare as CDN and WAF (US and EU). Zendesk support (US and EU). Affiliates with support access: Brevo Inc. (US), Brevo CRM Solutions Limited (India), Yodel GmbH (Austria)
* There is no region selector and no published list of sending IPs with countries. Where transactional emails physically leave from: not verified. Check the dashboard and ask support
* DPA: Appendix 3 of the Terms, accepted online with the Terms, not signed separately. No separate PDF was found. Brevo is the processor and we are the controller. The owner keeps a dated copy
* Transfer tool (DPA clause 9 and Annex 2): SCCs and supplementary measures. It may rely on the DPF while valid. The privacy policy (https://www.brevo.com/legal/privacypolicy/) says Brevo Inc. is DPF certified. No signable SCC annex or module detail was found
* LEGAL: is this enough as an article 46 GDPR safeguard (article number to be confirmed by the legal reviewer)
* Subprocessors: list in DPA Annex 2, no separate page. Before a new one is authorised, Brevo gives notice by email or in the account. There are 30 days to object and terminate (DPA 7.3). No RSS was seen
* Breach notice (DPA 5.7): without undue delay, to the email on file or in the account, with the minimum content of article 33(3) (to be confirmed by the legal reviewer). No hour limit
* DPA 4.4: the customer undertakes not to upload lists with article 9 sensitive data (to be confirmed by the legal reviewer)
* Our Supabase Auth emails carry an address and a link, no health data ([security.md](security.md), [auth.md](auth.md)). The templates live in the Supabase dashboard, not in the repo. Not verified in the dashboard
* LEGAL: an email address tied to a health app could be a sensitive inference. Does this conflict with 4.4
* Brevo also acts as controller for its own purposes, per its privacy policy (https://www.brevo.com/legal/privacypolicy/). Anonymous click tracking is already in the notice (`share3`)
* Sources, read on 2026-12-26:
  * https://www.brevo.com/legal/termsofuse/ (terms version 1 Oct 2025)
  * https://www.brevo.com/legal/privacypolicy/

## EU-US Data Privacy Framework

* Commission adequacy decision of 10 July 2023, Implementing Decision (EU) 2023/1795
* Source, read on 2026-12-26: https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en. The decision itself on EUR-Lex was not opened
* Search summary only: the General Court dismissed Latombe (T-553/23) on 3 September 2025
* Search summary only: an appeal to the Court of Justice, C-703/25 P, was published in OJ C/2025/6610 on 22 December 2025. No judgment was found. Confirm at curia.europa.eu

## Data flow per provider

* Based only on what the repository documents already say. Not checked in the dashboards

| Provider | What it handles |
| --- | --- |
| Supabase | Stores all app data, including health data, and handles sign in |
| Vercel | Processes requests in transit, in the functions and the CDN |
| Brevo | Only the email address and the link of the Supabase Auth emails, no health data |
| Cloudflare Turnstile | Technical signals: IP address, browser and system data, connection data, site address |

## What the notice says today

* `share1`: lists the providers that make the service run: Vercel for hosting, Supabase for database and sign in, the email provider (a placeholder, Brevo today) and Cloudflare for the check against automated programs
* `share2`: providers handle data on our behalf, except for Cloudflare. Database in Frankfurt, Germany, and Vercel functions in Frankfurt, Germany
* `share3`: the email provider records link clicks and may record opens, with its anonymous tracking option
* `share4` and `share5`: Cloudflare Turnstile receives technical data. It uses it on our behalf and also on its own account to improve the check
* `outside2` and `outside4`: emails already sent stay with the email provider under its retention. Cloudflare keeps what it receives under its own rules
* `mx6`: transfers only to the named providers, which act on our behalf, except for Cloudflare
* `eu7`: Vercel, Supabase and Cloudflare are based outside the European Union. Database and functions are in Germany. The CDN may answer from other countries. The email provider region and the safeguards of each provider are under legal review

## Wording gaps in the notice

* The notice text (`eu7` and the others) and `PRIVACY_NOTICE_VERSION` are not changed by this document. The wording is LEGAL and a version bump has re-consent consequences
* These are proposed changes that wait for the lawyer. Issue 70 stays open
* Keys involved: `eu7`, `share1` to `share5`, `outside2`, `outside4`, `mx6`. Notice version in code: 2026-12-26 (`packages/shared/src/privacy.ts`)

Proposed changes:

* `eu7` leaves the email provider out of the list of companies outside the European Union. Brevo SAS is French, but its subprocessors and affiliates include the US and India. The email region could be described as infrastructure in France and Belgium, with transfers to the US and India for support and sub services. LEGAL, and the owner confirms in the dashboard
* `eu7` says the safeguards are under review. They can be named: SCCs at all four providers, plus the DPF for Brevo and Cloudflare. The Vercel and Supabase DPAs do not mention the DPF. The final wording is LEGAL
* Frankfurt nuance: `share2` says the functions run in Frankfurt, Germany, and `eu7` says Germany. `eu7` already says the CDN may answer from other countries. It does not say that in a regional outage traffic may go to another region
* `share2` and `mx6` say providers handle data on our behalf, with Cloudflare as the exception. If the Vercel plan is Hobby, no DPA applies per its text. If the Supabase DPA does not cover Free, the same. Interpretation: severity high until the owner checks the plans
* The notice does not say that Brevo also acts as controller for its own purposes. Cloudflare is covered (`share4` and `share5`). Brevo is covered only for anonymous click tracking (`share3`)
* `eu7` names Vercel, Supabase and Cloudflare as based outside the European Union and does not name the email provider
* If `eu7` changes, `PRIVACY_NOTICE_VERSION` must go up and the lawyer decides whether the five pilot people confirm again. It is unknown whether they were informed of the current version

## Owner steps per dashboard

Brevo:

* [ ] See the contracting entity and the country of the account
* [ ] Save a dated copy of the Terms and of the DPA (Appendix 3)
* [ ] Subscribe to subprocessor notices if offered
* [ ] Find the security contact ([breach-response.md](breach-response.md))
* [ ] Check the sending logs to see where emails leave from

Vercel:

* [ ] Record the team plan (Hobby, Pro or Enterprise)
* [ ] Save a dated copy of the DPA
* [ ] Write to privacy@vercel.com to subscribe to subprocessors
* [ ] Confirm `fra1` in the project
* [ ] Note whether failover applies

Supabase:

* [ ] Accept or download the DPA from the dashboard if offered
* [ ] Save a dated copy
* [ ] Subscribe to the subprocessor list
* [ ] Confirm that the Free plan is covered
* [ ] Confirm region `eu-central-1` (declared on 2026-12-24)

Cloudflare:

* [ ] Confirm which contract covers Turnstile (plan and terms)
* [ ] Save dated copies of DPA v6.4 and of the Turnstile policy
* [ ] Subscribe to subprocessors

## Questions for the lawyer, by risk

* Are Vercel Hobby and Supabase Free covered by a valid article 28 GDPR DPA (article number to be confirmed by the legal reviewer) for this app, and does the Hobby non commercial rule apply
* Does online acceptance of the terms count as a DPA and as signed SCCs, or must something be signed or attached
* Do we rely on the DPF for Brevo and Cloudflare. With C-703/25 P pending, should the notice say SCCs first and the DPF as support
* Brevo clause 4.4 on sensitive data: does it affect emails from a health app
* Which entity signs with Brevo by account country, and does it change if the owner is in Mexico
* Is a transfer impact assessment needed for Singapore, the US and India among subprocessors
* How to word `eu7`, the own controller role of Cloudflare and of Brevo. Do we ask for reconfirmation when the version goes up
* Do the provider breach terms (48 hours at Supabase, without undue delay at the other three) allow meeting the 72 hours of article 33 GDPR (to be confirmed by the legal reviewer) in our plan
* Mexico (LFPDPPP): which safeguards apply to transfers to processors and to the US. Not researched

## Not verified

* Provider dashboards and contracts, signed copies and the real plans
* Notion, RLS policies and AI code
* EUR-Lex and decision 2023/1795 in full
* The Court of Justice site
* The Turnstile location page
* The Supabase subprocessor PDF
* The official DPF list
* Whether the pilot people were informed of the current notice version
* The AI provider is out of scope of this document
* Retention and deletion at each provider, including backups and the end of the contract
* Evidence of acceptance: date and who accepted each DPA
* Remote access from Singapore as a possible transfer
* Article 35 DPIA and article 9 (numbers to be confirmed by the legal reviewer)
* Records of processing
* The Mexico LFPDPPP basis
* The Supabase Auth email templates in the dashboard
* Where Brevo transactional emails physically leave from

## Review log

* Nothing is signed off by a lawyer. The table stays empty until a review happens

| Reviewer | Date | Decision |
| --- | --- | --- |
|  |  |  |
