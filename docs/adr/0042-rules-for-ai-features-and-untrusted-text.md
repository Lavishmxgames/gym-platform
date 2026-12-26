# ADR 0042: Rules for AI features and for untrusted text, proposal

Español: [0042-rules-for-ai-features-and-untrusted-text.es.md](0042-rules-for-ai-features-and-untrusted-text.es.md)

* Status: proposed
* Date: 2026-12-26

## Context

* Issue 36 asks to protect against prompt injection: text inside a file or an input that tries to give orders to an AI assistant
* Today there is no AI or LLM call in the repository. The routine import (ADR 0016, 0018) and the nutrition import (ADR 0030) treat the file as data, validate it with zod, and save only after the person confirms a preview
* Two features are planned that would add a model: the PDF import (issue 12) and the weekly review rules (issue 6, phase 3). Both read text that comes from outside or from other people: a PDF, a file, notes of a client written by a coach, notes of an athlete read by a coach
* The data is health data. Sending it to a third party needs the legal review of issues 21 and 70
* OWASP lists the risks of language model applications. In the 2025 edition (checked on 2026-12-26): LLM01 Prompt Injection, LLM02 Sensitive Information Disclosure, LLM05 Improper Output Handling, LLM06 Excessive Agency, LLM10 Unbounded Consumption. Insecure output handling was LLM02 in the 2023 list
* The review found no gap in how imported text is drawn or saved, and four small gaps in the import code that were fixed, see [prompt-injection.md](../prompt-injection.md)

## Options

* A. Decide nothing now and write the rules when the first AI feature is designed
  * No cost today. The first feature is then designed under time pressure and without a checklist, and the guard of what is already built does not exist
* B. Write binding rules now, add a guard test that keeps the repository free of AI calls and markup sinks until a feature is reviewed
  * Small cost: one document, one ADR, tests. The rules are ready before the design starts
* C. Forbid AI features in the product
  * Safe, but it blocks the phase 3 plan and the owner has not decided that

## Decision

* Proposed: Option B
* Text that comes from a file, a person, a coach or a model is data. It is never an instruction for the app or for an assistant
* A feature that calls a model follows the 13 rules of [prompt-injection.md](../prompt-injection.md), in short:
  * the text is delimited and named as data, the answer is structured and checked with a zod schema, the assistant gets no keys, no database, no network and no tools that write
  * nothing runs without the explicit confirmation of the person, in a separate request that the server validates again
  * no health data goes to a third party before the legal review and a separate, revocable consent, and the default is off
  * prompts and outputs are logged without personal data, the output is untrusted and drawn as escaped text, text is cleaned of hidden characters before it is sent
  * rate, token and spending limits, an off switch, the attack corpus runs against the feature, and text for a coach is reviewed by a human
* The guard test `apps/web/src/prompt-injection-guard.test.ts` fails when an AI package, an AI service host, an AI key, a markup sink or a markdown or HTML library appears. An exception is an entry with a written reason, approved by the owner in the pull request
* The PDF import and the weekly review get their own issues and their own ADR when they are designed. They follow these rules and add their own

## Consequences

* A future AI feature costs more to start: a review, a consent screen, limits, a corpus run, a human review step. That is the intended price for health data
* The first version of the weekly review is made of fixed rules in code, which are not a model and read only numbers
* The guard test may need an update when a legitimate package matches a pattern. It fails loudly, and the fix is a line with a reason
* Text typed in forms keeps accepting zero width and bidirectional characters, so real names work. It is cleaned before it goes to a model, never after
* If the owner rejects the proposal, the guard test and the import fixes stay, because they do not depend on it
