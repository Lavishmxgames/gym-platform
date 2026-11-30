Español: [nutrition-reviewer-brief.es.md](nutrition-reviewer-brief.es.md)

# Brief for the health reviewer

* This page is the short entry point for the person who reviews the nutrition text before the pilot
* The rule was that nothing of nutrition reaches the five pilot people until this review is signed off, see [release-switch.md](release-switch.md) and issue 221
* The owner approved the design on 2026-11-27. That approval does not replace this review
* The owner reported on 2026-11-27 that the reviewer approved the first option of each row of the table below. Those are the decisions now, see [nutrition-design-note.md](nutrition-design-note.md)
* On 2026-11-30 the owner reported that the reviewer approved every text, and nutrition was turned on in Production. The owner reported having the approval in writing, kept in private and not in the repository, and its date is still to be recorded. The manual accessibility pass is not done, issue 221

## Who and how long

* A person with health knowledge, for example a registered dietitian or a psychologist who knows eating disorders
* The first read is the notice and the open questions below, a short sitting
* The full list of strings is about 480 rows and takes longer. It can be done in parts

## What the app is

* A private space to note what a person eats, with optional manual targets as a reference
* It gives no advice, no judgment, no progress bars and no colours of praise or warning
* Calories and macros can be hidden. A person turns nutrition on by choice and can turn it off at any time
* The reviewer needs no access to the app and sees no real health data. Everything is in the documents below

## What to read, in this order

* 1. `Nutrition.professionalNotice`, the notice about professional help. It is in [nutrition-copy-review.md](nutrition-copy-review.md), search for the key
* 2. The section "Open questions for the reviewer" in the same file
* 3. The rules of language in [ADR 0029](adr/0029-nutrition-safety-and-language-rules.md), the section Decision and the addendum of 2026-11-15. The ADR long text is in English only
* 4. The table of strings in [nutrition-copy-review.md](nutrition-copy-review.md), in Spanish and English. Spanish is the main language of the pilot
* 5. The design as built: [nutrition-design-note.md](nutrition-design-note.md)

## What the reviewer answers

* For each string: approve, change the text, or remove it
* For each open question: one of the options in the table below. Where one option is safer, it comes first. Otherwise today's behaviour comes first. The order is only a proposal

| Question | Options, safest first where there is a difference |
| --- | --- |
| Note for a very low kcal target, also for the import preview | Keep it off and show only the professional notice. Or set a threshold and a neutral text, never block or adjust anything |
| Hide water with its own flag | Add the flag, visible by default. Or keep water always visible |
| Macros hidden by default | Calories and macros both hidden until the person chooses to see each one. Or keep today's rule |
| Import rows whose numbers are all hidden | Require the row to be shown before it can be used. Or allow it with a notice. Or allow it |
| Menu with a future date | Add one sentence that the previous menu ends at once. Or leave it |
| Menu of the day when calories and macros are hidden | Hide it entirely. Or show names and amounts as today |
| Note that turning nutrition off keeps what was saved | Approve the text. Or change it |
| Saved data page with nutrition off | Keep the list of names and dates. Or show it another way |

## How the answer is recorded

* The reviewer sends the answers to the owner in any form: a marked copy of the document, a message or a short call
* The owner logs the review in the project log in Notion and in the pull request that applies the changes
* The agents apply the text changes and the decisions in a pull request, with tests
* Only after that does the owner decide about the release switch, see [release-switch.md](release-switch.md) and issue 221

## Limits

* The tests look for forbidden words and require every string to be listed here. They help and do not replace this review
* Accessibility with a screen reader, keyboard and contrast has not been checked by hand yet. It is a separate task of the owner
