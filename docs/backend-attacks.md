Español: [backend-attacks.es.md](backend-attacks.es.md)

# Direct attacks on the backend

* Issue 38, checked on 2026-12-25. Result: no real gap found, no code of the app changed
* A server action is a public HTTP endpoint and so is a route handler. Anything the screen hides can be sent by hand
* The inventory lives in code: `apps/web/src/security-inventory.ts`. A test fails when an action or a route exists that is not listed there
* Related: [security.md](security.md), [data-model.md](data-model.md), [auth.md](auth.md)

## Rules every action follows

* Session: `supabase.auth.getUser()`, which asks Supabase and does not trust only the token. No session redirects to `/login` and stops
* Consent: write actions start with `assertConsent()` or `requireConsentForAction()` (ADR 0021). Nutrition actions also check the release switch and the preferences
* Role: no action needs coach or admin. Every action works only on the rows of the signed in person, so there is no role to elevate to. Coach and admin rights live in policies of the database
* Ownership: the owner is the session, never a form field. The action adds an owner filter, and row level security or a function with `auth.uid()` inside decides again in the database
* Input: every id is parsed with `z.uuid()` before it is used. Other fields use the schemas of `packages/shared`
* Errors: fixed codes that the screen turns into text. Nothing from the database or from Supabase Auth is returned

## Server actions

* All actions require a session unless the table says public
* Where not stated, ownership is enforced by the action filter and by row level security of the table

| Area | Actions | Ids | Ownership in the database | Abuse protection |
| --- | --- | --- | --- | --- |
| Sign in and out (`auth.ts`) | signIn, signUp, requestPasswordReset, signOut (public) | none | none, they create or close the session of the caller | attempt limits per account and per address in the database (0049), Supabase rate limits, CAPTCHA when on, same answer for any email, invite only pilot |
| Account (`account.ts`) | updatePassword, changeEmail, eraseAccount | none | Supabase Auth acts on the session user, `erase_my_account` uses `auth.uid()` | current password proof, attempt counter in the database, CAPTCHA when on |
| Account (`sign-out-everywhere.ts`, `consent.ts`, `profile.ts`) | signOutEverywhere, recordConsent, saveProfile | none | session only, `record_privacy_consent` uses `auth.uid()`, no column grant for role or consent | caps and size limits |
| Check in (`check-in.ts`) | saveCheckIn, saveWeeklyWeight, deleteCheckIn | checkInId | `save_check_in` uses `auth.uid()`, RLS | day window of 14 days, caps |
| Exercises (`exercises.ts`) | create, update, delete, merge | exerciseId, targetId | RLS lets a person write only a private row of their own, `delete_own_exercise` and `merge_own_exercise` are invoker functions | confirmation field, caps |
| Maxes (`maxes.ts`) | add, saveEstimate, correct, delete | exerciseId, barId, correctsId, maxId | RLS, `user_id` filter | caps |
| Programs (`programs.ts`, `program-import.ts`) | create, delete, activate, finish, import | programId | `create_program`, `activate_program`, `finish_program` use `auth.uid()`, status columns have no grant | text size limit, caps, one active program |
| Workouts (`workouts.ts`) | start, startPlanned, addSet, deleteSet, finish, discard | workoutId, programId, workoutLogId, setId, exerciseId, barId, workoutExerciseId | RLS: sets only in the own workout, `finish_workout` uses `auth.uid()` | an open workout is resumed, caps |
| Foods (`nutrition-foods.ts`) | create, update, delete | foodId | `created_by` is the session, `update_food_with_portions` | caps |
| Food log and water (`nutrition-log.ts`) | save, update, delete entry, add and delete water | entryId, foodId, portionId, waterId | RLS, `user_id` filter, food and portion must be the own ones | caps |
| Menus (`nutrition-menus.ts`, `nutrition-import.ts`) | activate, finish, remove, copy line, preview, save menu | planId, lineId | `activate_meal_plan` and `finish_meal_plan` use `auth.uid()`, `remove_meal_plan` is invoker, `create_meal_plan` | one active menu, caps, text size |
| Targets and preferences (`nutrition-targets.ts`, `nutrition.ts`, import targets) | save, update, delete target, activate, save preferences | targetId | RLS, `user_id` filter | caps |

* Nutrition actions also refuse when `NUTRITION_ENABLED` is not exactly `true`, before any database call

## Route handlers

| Route | Methods | Access | Skips the proxy | Protection |
| --- | --- | --- | --- | --- |
| `/api/csp-report` | POST | public by design | yes | reads and keeps no data, body cut at 8 KB, only known fields are logged, 30 log lines per minute |
| `/auth/callback` | GET | public | yes | one time code bound to the verifier cookie of the browser, `next` must stay on this site, `Cache-Control: no-store` |
| `/{locale}/app/account/export` | POST | session | no | Origin must match the host, form content type only, 4 KB body, `getUser()`, current password proof, 3 exports per hour in the database, the file must hold the user id of the caller |
| `/{locale}/manifest.webmanifest` and `/manifest.webmanifest` | GET | public | yes | static public text, no session, no cookies |

* Other methods are answered with 405 by Next.js, because only the listed handlers are exported
* Open redirect: `safeRedirectPath` refuses `//host`, a scheme, a backslash and control characters. The callback builds the address from its own origin
* CSRF: server actions are POST only and Next.js compares Origin and Host. The export route checks Origin by itself. The session cookie is `SameSite=Lax`
* The proxy is only the first screen. It refreshes the session and sets headers, it never decides access. Every private page, action and route checks the session again, and the database decides last

## Service role key

* No code of the app or of the packages reads a service role key. `apps/web` uses the anon key with the session of the person, and a test (`secrets-exposure.test.ts`) fails on a secret key in client code
* The exports and the erasure work without it, see [account-export-erasure.md](account-export-erasure.md)

## Tests

* `apps/web/src/backend-attacks.test.ts`
  * The guard: every exported action and every route handler is in the inventory with its file, methods and reasons, and the exclusions of the proxy match
  * Every action that needs a session, called with no session and with a redirect that does not throw, makes no read, no write and no auth call
  * Every id field of every action, filled with hostile text, never reaches the database or Supabase Auth
  * A form with a forged owner, role, status or consent date never puts it in a write
  * The export route refuses another origin and no session with fixed codes. The callback never leaves the site
* `packages/db/src/backend-attacks.test.ts` (PGlite, real roles and policies)
  * Bob reads nothing of Alice in the tables the app uses, and cannot update, delete or plant a row by id
  * Bob calls every function the app calls with the ids of Alice. Nothing changes and the answer is the same as for an id that does not exist
  * Anonymous callers cannot read, write or run any of those functions
* A new action must be added to the inventory. The guard fails otherwise

## Open points

* Rate limit of writes (issue 100): done in the database with triggers per person and bucket, 10 minute windows, see [write-limits.md](write-limits.md) and ADR 0045. Deletes, role and consent changes and reads are not counted. `/api/csp-report` has a budget per instance, in memory
* The guard reads the source with patterns. An action exported in a way those patterns do not see needs a reviewer
* The result goes to the cybersecurity bulletin. No ADR: no decision changed
