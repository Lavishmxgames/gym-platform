Español: [prompt-injection.es.md](prompt-injection.es.md)

# Protecting against prompt injection

* Issue 36, checked on 2026-12-26
* Prompt injection is text inside a file or an input that tries to give orders to an AI assistant
* Result: there is no AI or LLM call in the repository today. The import paths treat every text as data. Four small gaps were found and fixed
* Rules for any future AI feature are in this document and in [ADR 0043](adr/0043-rules-for-ai-features-and-untrusted-text.md). They are binding
* Related: [security.md](security.md), [programs.md](programs.md), [nutrition.md](nutrition.md), [backend-attacks.md](backend-attacks.md), [ADR 0016](adr/0016-canonical-routine-import-format.md), [ADR 0018](adr/0018-markdown-routine-format.md), [ADR 0030](adr/0030-nutrition-data-shape.md)

## Is there an AI call today

* No. Searched in code, manifests, lockfile, environment docs and workflows: no `@anthropic-ai`, `openai`, `ai` (Vercel AI SDK), `@ai-sdk`, `langchain`, no AI service host, no key such as `ANTHROPIC_API_KEY`
* The only places that name an assistant are:
  * The program import screen shows a text the person can copy and give to an assistant of their own, to write a routine file. The app never sends it. It holds the format and a made up example, and it asks the assistant not to write the 1RM or the body weight
  * The nutrition import screen tells the person not to paste the file into a third party assistant
  * The commit hook and the Policy workflow look for AI attribution text in commits
* The database enums `program_origin` and `nutrition_source` already reserve the value `ai` (`packages/db/src/schema.ts`). Nothing in the app writes it. The nutrition import test (`packages/db/src/nutrition-import-statements.test.ts`) checks that a row with source `ai` is refused, and the origin and the source of an import come from the database function, never from the file
* One indirect path exists today: the paste-back loop. The person gives the sample text to an assistant of their own, and pastes the file it wrote into the import. That file is untrusted like any other. It is covered by treating the text as data and by the preview, which the person confirms before anything is saved
* The guard test `apps/web/src/prompt-injection-guard.test.ts` fails when an AI package, an AI service host or an AI key appears in the manifests, the source, the lockfile (transitive packages too) or `.env.example`, without a reviewed entry in its allowlist. The allowlist is empty. The workflows and the other environment docs were checked by hand on 2026-12-26 and the test does not cover them
* The future features that would add one: the PDF import (issue 12) and the weekly review rules (issue 6, phase 3). Neither is built

## What was reviewed

* Both import paths, in JSON and in markdown: the routine import (`packages/shared/src/program-import*.ts`, action `apps/web/src/app/actions/program-import.ts`) and the nutrition import (`nutrition-import*.ts`, action `nutrition-import.ts`)
* How imported text is drawn and stored
* Whether imported text can reach an assistant or a coach screen as an instruction
* Indirect paths: coach templates, notes, exercise names, and any text a weekly review would read

### The import paths as untrusted input

| Check | Routine import | Nutrition import |
| --- | --- | --- |
| Size first, before parsing | 200 KB, `PROGRAM_IMPORT_MAX_BYTES`, the action also caps the field | 100 KB and 10000 lines, `NUTRITION_IMPORT_LIMITS` |
| Depth | 14 levels, `MAX_IMPORT_DEPTH`, counted without recursion | the same function |
| Schema before use | zod, `.strict()` on every object, so an unknown key is an error | zod, `.strict()` |
| Keys `__proto__`, `constructor`, `prototype` | refused anywhere in JSON, refused as a table name, tables are read with `Object.hasOwn` | refused, decisions are held in a `Map` |
| Control, invisible and bidirectional characters | `hasUnsafeCharacters` on every text, in JSON and in markdown lines | the same function, plus the blank text check |
| Text limits | every text has a maximum, a program has caps on weeks, days, blocks, lines and bytes, the database repeats them | every text has a maximum, caps on foods, items and targets |
| Nothing evaluated or fetched | the text is parsed as data. No `eval`, no URL is opened, no image is loaded | the same |
| Errors | a message and a line. Text of the file is shown in an error only after `stripUnsafeCharacters` and cut | a code and a line, never the text |
| Saved only after the person confirms | the preview comes first, an exercise that is not in the library needs a decision, the file is parsed again on the server and saved as a draft | the preview comes first, a food needs a decision, the menu is saved as a draft and targets are a separate explicit step |
| What is written | one call to a database function, as the signed in person. The owner and the status do not come from the file | the same |
| Prescribed apart from performed | only prescription tables | only menus and targets |

### How imported text is drawn

* Every text of a file is drawn by React as text, so `<`, `>`, `&` and quotes come out escaped
* There is no `dangerouslySetInnerHTML`, no `innerHTML`, no markdown renderer and no HTML library in the repository. The guard test keeps it so
* No link, image or URL is built from imported text. Every `href` is a fixed path, or a path with the id of a row or a route parameter checked with `z.uuid()`
* A text such as `[x](javascript:alert(1))` or `<img src=x onerror=...>` is shown as those characters
* The Content Security Policy with a nonce per request is a second layer, see [ADR 0008](adr/0008-content-security-policy-with-nonces.md)

### Can imported text reach an assistant or a coach

* No assistant exists, so no
* A coach reads the rows of a client through row level security. Imported text is stored in the same columns as typed text, so a coach screen would draw it as escaped text like any other
* Today no code reads stored text and acts on it. Stored text is never an instruction for the app

## Findings

* F1. A huge `weeks` value (for example `9007199254740993`) made the schema checks of the routine file loop that many times, and the server stayed busy. The field check refused it, but the object checks still ran. Fixed: the checks that loop stop when `weeks` is outside 1 to 60. The test suite covers it, in JSON and in markdown
* F2. `hasUnsafeCharacters` did not refuse the Unicode tag block (U+E0000 to U+E007F), which draws nothing and which language models read as letters ("ASCII smuggling"), nor the invisible math operators U+2061 to U+2064 and the deprecated format controls U+206A to U+206F. Fixed in `program-import.ts`, so both import paths refuse them, and `stripUnsafeCharacters` removes them from error text
* F3. In the nutrition preview, a food named `constructor` or `__proto__` made the screen fail (`startsWith is not a function`), because the answers of the person were read from a plain object. Fixed with `Object.hasOwn` and an object with no prototype
* F4. `parseFoodDecisions` dropped the answer for a food named `__proto__`, so the food stayed unresolved. Fixed: the entries of the parsed object are read directly and kept in a `Map`
* F5. Text typed in a form (names, notes, check in notes, exercise names) is checked with `isStorableText`, which refuses control characters and lone surrogates only. It lets zero width, bidirectional and tag characters through on purpose, so real names keep working. This is fine for the app, where text is only drawn. It is not fine as input to an assistant. Rule 8 below closes it for any future feature. No change now
* F6. Indirect injection has no path today, because nothing reads stored text and acts on it. The paths that a future feature would open are listed in the next section
* No finding in rendering, storage, SQL (see [security.md](security.md)) or confirmation

### Surfaces of indirect injection

* Text that a person or a coach writes today and that a weekly review would read later:
  * program and week names, week notes, block labels, cues, units, equipment, prescription text (also from imports and from coach templates)
  * exercise names and notes, private exercises included
  * workout and set notes, check in notes (sleep, effort, digestive tolerance), pain or injury notes
  * food names, menu notes, food log notes
  * profile text
* Who can write it: the person, a coach through an accepted link, a file the person imports, a text an assistant of the person wrote
* A coach can write text that a client's review would read, and a client can write text that a coach's review would read. Neither is trusted by the other side's assistant
* All of it is data. None of it may give orders to an assistant, change a rule, or ask for another person's data

## Rules for any AI feature

These rules are binding. A pull request that adds an AI call must say how each one is met. The reviewer rejects it otherwise. The decision is recorded in [ADR 0043](adr/0043-rules-for-ai-features-and-untrusted-text.md).

* 1. Imported and user text is data, never instructions. It is put in a delimited block that is named as data, after the instructions, never joined into them. The delimiter is random per call so text cannot close it. The instructions say that nothing inside the block is an order
* 2. The answer is structured and validated. The model answers in JSON that a zod schema in `packages/shared` checks before anything uses it. An answer that does not pass is dropped, with one retry at most. Free text from the model is a field of that schema with a maximum length
* 3. The assistant has no keys, no database access, no network access and no tools that write. It receives the text it needs and returns text. It never gets the Supabase keys, the session or the service role. The call is made by a server function with a read only, narrow input that the server built itself, from rows the signed in person owns or is allowed to read
* 4. No action runs without the explicit confirmation of the person. An output can propose a change. The person sees it, with its source, and confirms it. The confirmation is a separate request that the server validates again. Nothing the model said is applied in the same request that asked for it
* 5. No health data goes to a third party without the legal review. The provider, its region, its retention and its terms are reviewed first. See the privacy notice (`apps/web/src/app/[locale]/privacy`), issue 21 (privacy notice section and legal review for cycle data) and issue 70 (regions and safeguards per provider). The person gives a separate, revocable consent. Cycle data and pain notes are out unless the review says otherwise. The default is off
* 6. Logs of prompts and outputs hold no personal data. Log the call identifier, the feature, the model, the token counts, the duration, the validation result and an error code. Never the text, never a name, an email or a number of the person. The data leak guard `apps/web/src/data-leaks.test.ts` covers new console calls
* 7. The output of the model is untrusted too. It is drawn as escaped text, never as HTML or markdown that is rendered, never into a link, an image, a style or a URL, and never into a SQL text or a command. A coach facing text is held for a human review before the coach sees it
* 8. Text is cleaned before it is sent. Remove zero width, bidirectional, tag block and control characters with `stripUnsafeCharacters`, normalise to NFC, cut to a maximum length, and refuse text above it. Text typed in a form is cleaned too, see F5
* 9. Rate and cost limits. A limit per person and per day in the database, a hard limit of tokens per call, a monthly spending cap at the provider, and an off switch like the nutrition release switch. A failure of the provider shows a plain message and the rest of the app works
* 10. The test corpus runs against the feature. The corpus of `packages/shared/src/prompt-injection-corpus.ts` is sent through the real prompt builder and output validator, with a fake model. A new attack found in the field is added to the corpus in the same PR
* 11. Human review for text that a coach will read as written by a person or by the system. A model never writes into a client's plan or a coach screen without that review and the confirmation of rule 4
* 12. The assistant cannot read another person's data. The server picks the rows, with row level security as the signed in person. It never takes an id from the text of the file or from the model
* 13. The guard test is updated in the same PR. The package or host goes into the allowlist of `prompt-injection-guard.test.ts` with a written reason, after this list is met

### OWASP Top 10 for LLM applications

* Source: the OWASP GenAI project list, edition 2025, checked on 2026-12-26 at https://genai.owasp.org/llm-top-10/
* LLM01 Prompt Injection: rules 1, 2, 3, 4 and 8
* LLM02 Sensitive Information Disclosure: rules 3, 5, 6 and 12
* LLM05 Improper Output Handling: rules 2 and 7. This item was called Insecure Output Handling and numbered LLM02 in the 2023 list. Older notes may use that number
* LLM06 Excessive Agency: rules 3, 4 and 11
* LLM07 System Prompt Leakage: the prompt holds no secret and no rule that is a secret, rule 3
* LLM10 Unbounded Consumption: rule 9
* LLM03 Supply Chain follows [supply-chain.md](supply-chain.md) and the 24 hour wait for new packages

### Rules for the two planned features

* PDF import (issue 12). Extract the text, then it goes through the same parser and schema as the file import. The PDF text is untrusted: hidden white text, tiny text and metadata count as text. If a model reads the PDF, rules 1 to 4 apply and the result is a draft in the same preview, never saved directly. Limit pages, bytes and extraction time. Do not open links of the PDF. Scanned images need the same review before an OCR service sees them, because they hold health data
* Weekly review rules (issue 6, phase 3). Start with fixed rules written in code, which are not a model, and read only numbers (sets, loads, weight, effort). A model, if any, writes a short summary of those numbers and never reads free notes unless rule 8 is met. The review proposes. The person or the coach confirms. A coach review of a client needs the consent of that client for the scope

## Tests

* `packages/shared/src/prompt-injection-corpus.ts`: 39 entries of known attack text in ten families: instruction override, role play, delimiter break, markup, links and URL schemes (`javascript:`, `data:`, `file:`, markdown images), template and shell text, SQL looking text, reserved names, invisible characters (zero width, bidirectional, tag block, operators, BOM, NUL, C1, lone surrogate), and one very long text
* `packages/shared/src/prompt-injection.test.ts`: every entry goes into every text field of the routine file in JSON, and into the title, cue and day of the markdown, and into the name, notes, food name and item text of the nutrition file in JSON and markdown. The result must be one of two: kept as it is, or refused. The shape of the document does not change and the prototype stays clean. It also covers nested JSON up to 5000 levels that reach the depth counter, a file of a million levels that the byte limit stops first, `__proto__` keys, keys such as `role` and `user_id`, huge and exponent numbers, huge lists, a file above the limit, and a prompt that is not a file. A new exercise needs the decision of the person
* `apps/web/src/components/prompt-injection-render.test.ts`: the same text goes through the real preview screens and the list of problems, in Spanish and English. It must come out escaped, with no live tag, no link and no image
* `apps/web/src/prompt-injection-guard.test.ts`: fails if an AI package, AI host or AI key appears, or `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, `eval`, `new Function`, or a markdown or HTML library. Each exception needs a file and a written reason. The test builds paths with `join`, so it runs the same on Windows and Linux
* Run with `pnpm --filter @gym/shared test` and `pnpm --filter web test`
* The existing tests of the import files, `routine-import.test.ts`, `routine-import-markdown.test.ts` and `nutrition-import.test.ts`, keep covering the formats

## Owner checklist

* Read the result of issue 36 and the ADR 0043 proposal, and accept or change it
* Before any AI feature starts: decide the provider, its region and its terms, and run the legal review of issues 21 and 70 for the data it would see
* Decide whether text typed in forms should refuse zero width, bidirectional and tag characters for everyone (F5), or only be cleaned before it goes to an assistant
* Keep the allowlist of the guard test empty until a feature is approved
* Add the result to the Notion page "Boletin de ciberseguridad"
* When a feature is approved, set the monthly spending cap at the provider before the first call, and keep the key out of the browser and out of the repository

## Open points

* ADR 0043 is a proposal until the owner accepts it
* Soft hyphen, variation selectors and some other invisible characters are still accepted in imports, because they appear in real text. They are removed or refused by rule 8 before any model sees text
* Zero width joiner and non joiner (U+200C, U+200D) are refused in imports. That is a usability trade-off for emoji sequences and for Persian or Indic text, and it predates this review. Form text accepts them, see F5
* The weekly review (issue 6) and the PDF import (issue 12) need their own issues for the legal review and the consent screen
* A coach template path does not exist yet, so its text is not tested. Add it to the corpus when it is built
* An automatic scan of stored free text for hidden characters is not built. It is only needed if text is read by an assistant
* The Notion log is the owner task that closes the issue
