# ADR 0050: Long aerobic sets, distance and time

Español: [0050-long-aerobic-sets.es.md](0050-long-aerobic-sets.es.md)

* Status: proposed
* Date: 2026-12-27

## Context

* Issue 193. A set took at most 3600 seconds or 2000 meters, so a 5 km run or a long bike ride could not be logged
* A run has a distance and a time at once. A set held one amount only, named by its measure
* The effort of a set (`rpe`) already exists. Heart rate, GPS and watches are out of scope

## Options

* A. Keep the measure and add the time of a distance: `set_logs.duration_seconds`, only for sets in meters
  * Small change, reads and history keep working, one new optional column
* B. A new measure that holds both values
  * Every place that reads a measure must learn a new case
* C. A separate table for aerobic work, or reuse of `run_logs`
  * A second way to log, a second history and more access rules to keep right

## Decision

* Option A
* For a set in meters, `reps` is the distance and `duration_seconds` is the optional time. Pace is calculated when it is shown, it is not stored
* Performed ceilings, against typing mistakes only: 200 reps, 86400 seconds, 500000 meters. `set_logs.reps` becomes `integer`
* Prescribed ceilings: 200 reps, 28800 seconds, 30000 meters. Those columns stay `smallint`, so the functions that create programs do not change
* No policy, grant or function changes. A test checks that another person cannot write the time
* No comparison, record or judgement is made from pace

## Consequences

* A performed set now takes the new ceilings in the log form. A plan still stops at 3600 seconds and 2000 meters in the app until the importer changes (part 3 of issue 193)
* The type change rewrites `set_logs` under a short exclusive lock
* A plan cannot prescribe more than 30 km in one line. Raising it needs wider columns and new function code
* Rollback is in the header of migration `0052_long_aerobic_sets`, and it is safe only before longer values are logged
