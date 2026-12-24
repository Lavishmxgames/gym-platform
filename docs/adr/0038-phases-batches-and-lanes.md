# ADR 0038: Phases, batches and lanes

Español: [0038-phases-batches-and-lanes.es.md](0038-phases-batches-and-lanes.es.md)

* Status: accepted
* Date: 2026-12-24

## Context

* The milestones had no colon in their names, phase 0 had no issues and was still open, and phase 7 held 26 open issues, all in `tanda: backlog`, which means "waits for approval"
* The rule for security issues says a `type: security` issue with `priority: high` goes ahead of everything, so the two rules collided
* Agent and process issues had no phase, and phase 1 mixed pilot safety with them
* The black belt repository already solved the same problem with `Phase N: Name` milestones, an order with exit criteria and lanes

## Options

* Keep the phases as they were and only rename the milestones. It is cheap, but the collision of phase 7 and `tanda: backlog` stays
* Put the agent and process issues inside phase 1. It adds no milestone, but pilot safety and tooling mix in one phase
* Split phase 7 into three security batches, add phase 8 for agents and process, and document the order. It changes more labels and the docs

## Decision

* Milestones are named `Phase N: Name`. Phase 0 is closed because its work is done. Phase 5 stays open and empty until mobile starts
* Phase 7 keeps its name and splits into the batches `tanda: seguridad-datos`, `tanda: seguridad-sesion` and `tanda: seguridad-infra`. They are not approval gated like `tanda: backlog`
* A new Phase 8, `Team and agents`, holds the agent definitions, the shared agent rules and the project process, with `area: agent` and `tanda: agentes`
* `docs/work-batches.md` holds the order, the exit criteria and the lanes. `scripts/setup-github.sh` creates the milestones and the labels with the new names
* Dependabot pull requests get the label `tanda: dependencias` and the milestone of phase 7

## Consequences

* Easier: security work can start without a separate approval, and the order of the batches is written in one place
* Harder: a milestone rename needs the label script and the docs to change together, and Dependabot refers to the milestone by number
* Reverse a rule only with a new ADR that names the rule and the reason
