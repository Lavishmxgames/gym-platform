# ADR 0036: Program status and dates change only through functions

Español: [0036-program-status-only-through-functions.es.md](0036-program-status-only-through-functions.es.md)

* Status: accepted on 2026-11-30 (PR #340), approved by the owner
* Date: 2026-11-29
* Amends: [ADR 0015](0015-one-active-program-per-person.md) and [ADR 0034](0034-program-start-window-follows-weeks.md), only how the rules are enforced

## Context

* Issue 318. `authenticated` could update `status`, `starts_on` and `ends_on` of `programs`, and insert any value of them
* A direct API call skipped the window of the start date, the rule that a finished program stays finished, and the end date of the program that was active
* Since ADR 0035 the oldest day of a workout log depends on `starts_on`
* Menus closed the same gap in migration 0040

## Options

* A. Revoke the columns and make `activate_program` and `finish_program` `SECURITY DEFINER`, as menus do
* B. A trigger that repeats the rules on every write: two copies of the rules, and it cannot tell a function from a direct call without a flag that any caller can set
* C. Leave it: a person can only damage their own programs, and a coach those they made for a client

## Decision

* Option A (migration 0045). The rules, error codes and messages of the two functions do not change
* `status`, `starts_on` and `ends_on` have no update grant. `name` and `goal` keep it
* A restrictive insert policy accepts only a draft with no start and no end date
* The functions keep an empty search path, take no owner argument and are closed to anon and PUBLIC
* Every statement on `programs` filters by `auth.uid()`. The weeks are counted by program only after that owner check, with the row locked

## Consequences

* The database enforces the rules on every path of the API
* The functions now bypass row level security, so each new statement inside them must filter by the person. Tests cover the program of another person
* A coach can write and rename the draft programs the coach made, and can no longer change their status or dates. No screen did that
* Rows already stored are not checked again
* The database owner and the service role are not bound by the grant
* Reverse this: run the rollback in the header of migration 0045
