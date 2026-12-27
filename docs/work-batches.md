Español: [work-batches.es.md](work-batches.es.md)

# Work in batches

* We finish issues in batches, called tandas, and not all at once
* Membership of a batch lives in the label `tanda: NAME` of each issue, so one query lists it: `gh issue list --label "tanda: piloto-seguro"`
* The calendar and the reasons live in the Notion page of the project log, not here

## The batches

* `tanda: piloto-seguro`: be safe to invite the five pilot people. Backups, CAPTCHA, invite only, close open sign ups, the consent loop
* `tanda: dependencias`: dependency bumps with a date and small clean ups that agents can finish alone, such as documents
* `tanda: nutricion`: turn nutrition on for the pilot. It needs a health reviewer and the owner's design approval
* `tanda: entrenamiento`: close the training leftovers
* `tanda: seguridad-datos`: security of data. Row level security, leaks, public storage buckets, SQL injection and backdoors
* `tanda: seguridad-sesion`: security of sessions. Cookies, session hijacking, strong passwords, admin access, impersonation, phishing and bots
* `tanda: seguridad-infra`: security of keys, supply chain, transport, DDoS, ransomware, zero days, backend attacks and prompt injection
* `tanda: agentes`: agent definitions, shared agent rules and the project process
* `tanda: ciclo`: optional menstrual cycle tracking, off behind `CYCLE_ENABLED`. It needs a health and a legal reviewer before it opens
* `tanda: evidencia`: open datasets and evidence for training and nutrition. The evidence is reference and gives no personal recommendation
* `tanda: backlog`: ideas and designs that wait for approval. Nothing here starts without it
* The batch wins over the priority: an issue with `priority: high` in `tanda: backlog` waits for its approval, whatever its priority says

## Order and exit criteria

| Order | Batch | Exit criteria |
|---|---|---|
| 1 | `tanda: piloto-seguro` | The five pilot people can be invited: CAPTCHA and invite only are on, recovery emails are short lived and the privacy notice states the backups and the data region |
| 1 | `tanda: seguridad-datos` | Row level security is audited and tested for every table and role, and leaks, storage buckets and SQL injection are checked and documented |
| 2 | `tanda: seguridad-sesion` | Cookies, sessions, passwords, admin access, impersonation, phishing and bots are checked and documented |
| 2 | `tanda: seguridad-infra` | Keys, supply chain, transport, traffic floods, backups against ransomware and the triage process are checked and documented |
| 3 | `tanda: agentes` | The shared rules exist first, then the QA agent, the gaps of the other agents and the daily advisory agent |
| 3 | `tanda: nutricion` | The nutrition pilot gate is passed with a health reviewer and the owner's design approval |
| Not set | `tanda: ciclo` | The pilot gate is passed with a health and a legal reviewer before `CYCLE_ENABLED` is turned on |
| Not set | `tanda: evidencia` | Sources and licences are decided, the evidence packs are written and a health professional reviewed them |
| Weekly | `tanda: dependencias` | Dependabot pull requests are handled in one slot, on Tuesday |
| Last | `tanda: entrenamiento` | The training leftovers are closed |
| Last | `tanda: backlog` | Starts only with the owner's approval |

* The order is a proposal of the owner and it can change. Decision: [ADR 0038](adr/0038-phases-batches-and-lanes.md)
* A security batch does not wait for the owner's approval like `tanda: backlog`. It follows the rules in the security section below

## Lanes

* Owner: one task at a time, from the issues with `status: needs owner`
* Agents: the issues without `status: needs owner`, with the limits of the work in progress section
* Computers: every issue and pull request that a computer takes carries `pc1` or `pc2`, so anyone can see which computer works on what. Both use the same GitHub account, so the state lives in the labels, the assignee and the milestone and not in the memory of a session

## Work in progress

* Agents: at most 3 issues in flight, and at most 2 pull requests waiting for the reviewer at once
* Owner: one task at a time, taken from the issues with `status: needs owner`
* A batch is closed before its exit criteria mix with the next one. The dependency slot runs by date and is the exception
* The agent lane is what the agents can do alone today: an issue is in the lane only when it has no `status: needs owner`

## Definition of ready

* An issue is ready only when all of this is true:
  * it has the labels `type:`, `area:`, `phase:` and `priority:`, and a milestone
  * it has acceptance criteria, with a test for new behavior
  * its blocker is named in one line: none, owner credentials, design approval, health or legal reviewer, or waits for an issue or a date
  * its size is S (under half a day, one pull request), M (one to two days) or L. An L issue is split before it is ready
  * a design issue links the approved canvas before any code
* Add `risk: health data` only by the rules in [CONTRIBUTING.md](../CONTRIBUTING.md)

## New issues

* A new issue is labeled within one working day and placed in a batch
* It enters the current batch only when the work in progress limit allows it. Otherwise it waits at the top of the next batch
* Without a blocker line it is not ready, and it stays in `tanda: backlog`
* `status: needs owner` marks what waits for the owner: credentials, the Supabase panel, a decision or a design approval
* `status: needs owner` is for an action of the owner, and `status: blocked` is for any other dependency. An issue may carry both

## Security and dependencies

* An issue with `type: security` and `priority: high` goes ahead of everything and may go over the limit of 3
* It applies only to a security issue that the agents can do alone. One with `status: needs owner` goes to the top of the owner queue instead
* It is small by rule, and it becomes the only item of the agent lane when it touches pilot data, a live secret or an exploited advisory
* The daily security review creates its issue the same day. Lower severity does not change the order of the batches
* Dependency pull requests are handled in one weekly slot, on Tuesday
* Merge the ones whose wait has ended and check the dated ones, see [ADR 0033](adr/0033-dependency-policy.md)
* An advisory on a dependency is a security item and does not wait for the weekly slot
* Major raises and engine raises, such as PGlite, are not merged by default. They get an issue with a note

## Merging while CI is blocked

* The owner decides when a pull request is merged. The owner can delegate that to the tech lead and the reviewer agents for a period, and the delegation is written in the Notion log
* Until GitHub Actions has minutes again, each merge follows all the conditions of the billing section of [CONTRIBUTING.md](../CONTRIBUTING.md)
* The main ones: `scripts/check-local.sh` green on the exact head and an approval of the independent reviewer
* Also a scan of the added lines and a log entry in Notion
* That is heavier per merge, which is one more reason to keep the work in progress at 3
