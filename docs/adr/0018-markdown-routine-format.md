# ADR 0018: Markdown format to import a routine, read into the same canonical model

Español: [0018-markdown-routine-format.es.md](0018-markdown-routine-format.es.md)

* Status: accepted, merged on 2026-11-09 (PR #151)
* Date: 2026-11-09
* Number: 0017 is taken by the open PR 150, so this one is 0018

## Resumen

* Una rutina tambien se puede escribir en markdown. Es la parte B del issue 140. Se convierte al mismo objeto que el JSON de la parte A (ADR 0016) y `programImportSchema` sigue siendo el unico juez de lo que es valido
* `parseRoutineText` acepta JSON o markdown segun el contenido: si el texto empieza con `{` (o `[`) es JSON, cualquier otro texto se lee como markdown
* El formato usa solo markdown corriente: titulos, lineas `clave: valor`, listas con `*` y tablas con `|`. Se lee bien como documento y es facil de escribir a mano o de pedir a un asistente
* Una linea que no es un titulo, una clave, un ejercicio o una fila de tabla es un error con su numero de linea. La prosa nunca se interpreta ni se adivina
* Los errores salen en es y en en, con la linea del markdown, el lugar legible ("Monday: Legs / Strength / Back squat") y el mismo limite de 30 problemas
* Mismos limites que la parte A: 200 KB en bytes, conteos del esquema, sin caracteres de control, invisibles ni bidireccionales. Solo texto: no se evalua nada, no se muestra HTML y no se sigue ningun enlace
* Las superseries (grupos de ejercicios seguidos, issue 146) quedaron reservadas aqui y ahora funcionan, ver el ADR 0022. Una linea `* group: A | rounds: 3 | rest: 90 s` declara el grupo y cada ejercicio lleva `group: A`
* No hay migracion, ni cambios en la base de datos ni en `create_program`

## Context

* Issue 140, decision of the owner: JSON is the canonical format and markdown is the comfortable way to write it, converted to the same model before the preview. Part A shipped the JSON path (ADR 0016), this is part B
* The format has to be comfortable by hand and easy for an assistant such as Claude to produce, and it has to map one to one onto `programImportSchema`: name and goal, weeks with label, note, phase, run kilometers and core level, days with a title and a kind, blocks with a kind and optional minutes and weeks, exercise lines (slug or name, sets x reps or a range, percent of the 1RM, fixed kilograms, bodyweight or RPE, per side, unit text, cue, equipment, bar weight, free text) and progression tables with one row per week
* A file that only describes a routine in prose must give clear errors, not a guess
* The real routine of the first user is personal data and stays out of the repository. The fixture is fictional

## Options

* A. A free text parser that understands sentences such as "squat 5 x 5 at 70 percent on Mondays". Friendly, but it guesses, and a wrong guess about a load in a health app is worse than a refusal
* B. Markdown with a fixed structure, read line by line, converted to the JSON object and validated by the same schema
* C. YAML front matter plus a body. YAML needs a parser with a long history of unsafe features and a new dependency, and it is not markdown

## Decision

* Option B, with no new dependency. A markdown library would render or interpret things (HTML, links, images) that this format must never do, so the reader is a small function of a few hundred lines that splits the text into lines and recognizes only the five line shapes below
* The reader builds the same plain object that `JSON.parse` would give, plus a map from each place of the object to its markdown line. The schema validates it and its problems are put back on the markdown lines. Because there is one schema, a JSON file and a markdown file cannot disagree about what is valid, and a test proves that the fictional markdown and the fictional JSON read to equal models and expand to equal plans
* Entry point: `parseRoutineText(source, locale)`. Size in bytes first, byte order mark, empty check, then by the first character: `{` or `[` goes to the JSON path of part A unchanged, anything else to `readRoutineMarkdown`

### The format

```
# Name of the routine

goal: Optional sentence
weeks: 13

## Phases

| phase | kind | weeks |
| --- | --- | --- |
| Foundation | strength | 1-3 |
| Deload | deload | 4 |

## Weeks

| week | label | run km | core | note |
| --- | --- | --- | --- | --- |
| 1 | Jan 6-12 | 18 | 1 | Easy first week |
| 4 | Jan 27-Feb 2 | 14 | 1 | |

## Monday: Legs

kind: gym
weeks: 1-3, 5-8

### Warm up, 10 min

kind: warmup
minutes: 10

* Easy bike | text: 10 min | cue: Nose breathing only

### Strength

kind: strength

* `back-squat` | table squat | equipment: Barbell | bar: 20 | cue: Hips below the knees
* Split squat | 3 x 6-8 @ RPE 8 | per side | unit: per leg
* Pull-up | 3 x 5-8 + 5 kg

## Progressions

### squat

| week | sets | reps | % | rest |
| --- | --- | --- | --- | --- |
| 1 | 5 | 5 | 70 | 180 |
| 2 | 5 | 5 | 72.5 | 180 |
```

| Where | Line | Maps to |
| --- | --- | --- |
| first line | `# Name` | `name` |
| right after the title | `goal: ...`, `weeks: N`, `version: 1` | `goal`, `weeks`, `version` |
| `## Phases` | table `phase`, `kind`, `weeks` (`1-3` or `4`) | `phases[]` with `firstWeek` and `lastWeek` |
| `## Weeks` | table `week` and any of `label`, `run km`, `core`, `note` | `weekLabels`, `weekRunKm`, `coreLevels`, `weekNotes`, one entry per week, null where there is no row or the cell is empty |
| `## Monday: Title` | weekday name, colon, title. Keys `kind:` and `weeks:` (`1-3, 5, 7-9`) | `sessions[]` with `weekday` 1 to 7, `title`, `kind`, `weeks` |
| `### Block label` | keys `kind:`, `minutes:`, `weeks:` | `sections[]` with `label`, `kind`, `durationMinutes`, `weeks` |
| `* exercise line` | parts split by `\|` | `exercises[]`, see below |
| `## Progressions` + `### name` | table `week` and any of `sets`, `reps`, `%`, `kg`, `rpe`, `rest` (seconds), `text` | `progressions[name]`, one step per week, null for a week with no row or an empty row |

* Spanish names are accepted next to the English ones for the section titles (`Fases`, `Semanas`, `Progresiones`), the weekdays (`lunes` to `domingo`), the keys (`objetivo`, `semanas`, `tipo`, `minutos`, `unidad`, `indicacion`, `equipo`, `barra`, `texto`, `descanso`) and the column titles. Values such as kinds stay in English because they are the values of the enums
* The first part of an exercise line is the name as written, or the slug of the library between backticks (`` `back-squat` ``), which maps to `name` or `exercise`. Then, in any order after the name:
  * Prescription, once: `3 x 8` (the `x` may be `×`), `3 x 6-8`, `3 x 30 s` (seconds), `3 x 25 m` (meters), `3 x 8 reps`. It may end with `@ 70%` (percent of the 1RM), `@ 50 kg` (fixed load), `@ RPE 8`, `@ bodyweight`, or `+ 5 kg` (a load added to the body, bodyweight). Or `table name` to take one step per week from a progression table. Or `text: 10 min` for what is not sets and reps; `text:` can also go next to sets and reps
  * `per side`, a flag
  * Keys: `unit:`, `cue:`, `equipment:`, `bar:` (kg of the bar), `rest:` (`90`, `90 s` or `3 min`, only on a line without a table), `rule:` (`total`, `per dumbbell`, `combined`, `added to bodyweight`, `sled`), `load:` (`percent`, `kg`, `rpe`, `bodyweight`), `measure:` (`reps`, `seconds`, `meters`)
* The kind of load. With `@` or `+` it follows from the value. With `table name` it follows from the columns of the table that have values: `%` is `percent_1rm`, `kg` is `fixed_kg`, `rpe` is `rpe`, none is `bodyweight`. If the table has more than one kind and the line does not say `load:`, that is an error, not a guess. `load:` always wins over the inference, and a line that says two different loads is an error. This is how a table with a `kg` column can still be bodyweight (dips with an added load): `load: bodyweight`
* A `|` inside a cue or a cell is written `\|`. The first colon splits `key: value`, so a cue may contain colons
* Blank lines are free. Every other line is one of: a heading (`#`, `##`, `###`), a `key: value`, a list item (`*`, `-` or `+`), a table row (starts with `|`). Anything else is an error: prose, a block quote, HTML, a code fence, a nested or indented list, a heading deeper than `###`

### Supersets (issue 146): reserved here, implemented in ADR 0022

* This part reserved the key `group:` on an exercise line and refused it with the error "Supersets (group:) are not supported yet, see issue 146", so nobody wrote it and lost the meaning silently
* ADR 0022 implements it as the design left room for: `* group: A | rounds: 3 | rest: 90 s` declares a group in a block and the exercises of the group carry `group: A`. The error above no longer exists, and the prompt of the screen explains the syntax
* Every file that was valid under this ADR is still valid: the new fields are optional

### Errors

* Two stages. Stage one, the reader, finds structure problems: every one has its markdown line (and the place in words). Stage two, only when stage one found nothing, is the schema: its problems are located through the map of lines. A problem in a progression table points to the row, a problem in an exercise to its line, a problem in `weeks:` to that key
* The markdown reader has its own messages (`program-import-markdown-messages.ts`), and the schema messages that name JSON fields (`percent1rm`, `firstWeek`, `fixedKg`) are worded for the markdown format. A test checks that both languages have the same keys and the same placeholders, and that no markdown message names a JSON field
* At most 30 problems are shown, the reader stops collecting after 200, and the count of the rest is told
* The content of an unknown `##` section is not read, so one mistake is one error and not a cascade

### Hard limits and hostile input

* Same as part A. The 200 KB limit in bytes is checked first, before any other work. Counts come from the schema (60 weeks, 60 phases, 14 days, 12 blocks per day, 30 lines per block, 3000 lines per program once expanded, 200 new exercises). The reader adds: a line of at most 4000 characters, at most 60 rows per table, weeks lists limited to 1 to 60 so `1-99999999999` is refused before it is expanded, headings up to `###` and no nested lists, which keeps the depth fixed at three levels
* Every line is checked for control characters, NUL, lone surrogates, zero width and invisible characters, line and paragraph separators and bidirectional controls, before anything else reads it. Lone carriage returns count as line breaks, so no text hides after a `\r`
* Nothing is evaluated, executed, rendered or fetched. The reader does not use `eval`, `Function`, dynamic `RegExp` from the file, a markdown or YAML library, or a URL. HTML, links and images are just characters inside a value; the screen shows every value as escaped text through React, and a test checks that `<script>`, `javascript:` links and image links stay text
* Table names are refused when they are `__proto__`, `constructor` or `prototype`, the progression record is built from a `Map`, and tests check that the prototype is untouched
* The patterns are linear: the line length is capped and every pattern is anchored with bounded quantifiers. A test feeds the reader lines made to make a pattern slow and checks it answers fast

### Screen

* The file picker accepts `.json`, `.md` and `.markdown`. The paste box says that markdown or JSON are both fine. The file is read in the browser as text, as before
* The example prompt for an assistant now explains the markdown format with a small valid example (`ROUTINE_FORMAT_EXAMPLE_MARKDOWN`). A test parses it and checks it equals its JSON twin (`ROUTINE_FORMAT_EXAMPLE`). The prompt also says that a JSON file is accepted
* The server action re-reads the text with the same `parseRoutineText`, so a markdown file takes the same single path to `create_program` as a JSON file. No migration, no new server code
* `docs/examples/routine-import.example.md` is the fictional 13 week block, equal to `routine-import.example.json`. No data of a real person is in the repository

## Consequences

* Easier: the first user can write or ask for the routine in a form that reads like a document, and the preview, the matching with the library, the draft and the database path are exactly those of part A
* Easier: one schema means one set of rules. A change to the model is made once and both formats follow
* Harder: a second reader to maintain. The test that reads the long fixture in both formats and compares them is the guard
* Harder: the exercise line has its own small grammar (`3 x 6-8 @ RPE 8`). The errors say what is accepted, and the prompt carries the grammar
* Risk, accepted: an assistant may write prose around the markdown. The error says which line and why, and the prompt asks for only the markdown with no code fences. A fence around the whole file is refused with its own message instead of being stripped, so nothing is guessed
* Not covered by tests: the browser file picker with a real `.md` file and the clipboard, which need a real browser
* Would make us reverse: if assistants keep producing markdown that is almost right, a lenient mode could be considered. It would need a preview of what was understood, not a silent fix

## Open questions

* The phase of a week is given by the `Phases` table (as in the JSON), not by a column in `Weeks`. A `phase` column in `Weeks` could be added if writing both feels repetitive
* Supersets, issue 146: done in ADR 0022 (data layer and importer), the screens are still open
* A block of kind conditioning is still not in the enum, see ADR 0016

## Rollback

* Remove `readRoutineMarkdown` and the branch for non `{` texts in `parseRoutineText`. Files in JSON keep working. No data or schema change to undo
