#!/bin/sh
# Creates labels and milestones. Safe to rerun.
# Creates the project labels. The GitHub default labels (bug, duplicate, question and so on) are not used. Delete them by hand, this script does not.
# Dependabot pull requests get type: chore and area: infra, see .github/dependabot.yml
# Names, colors and descriptions match: gh label list
REPO="Lavishmxgames/gimnasio-rutina-alimentacion"

label() { gh label create "$1" --color "$2" --description "$3" --repo "$REPO" --force; }

label "type: feature" "1d76db" "New functionality"
label "type: bug" "d73a4a" "Something is broken"
label "type: chore" "8b949e" "Maintenance and tooling"
label "type: docs" "0e8a9a" "Documentation"
label "type: security" "8e1519" "Security related"
label "accessibility" "f0abfc" "Barrier affecting people with disabilities"
label "area: web" "a371f7" "Web app"
label "area: mobile" "ff7b72" "Mobile app"
label "area: db" "3fb8af" "Database and migrations"
label "area: ai" "ff9f1c" "AI features"
label "area: infra" "6e7781" "CI, hosting and tooling"
label "area: i18n" "56d364" "Translations"
label "area: auth" "f778ba" "Sign in, sessions and roles"
label "area: docs" "79c0ff" "Documentation and ADRs"
label "area: design" "e879f9" "Brand, design system and UI polish"
label "area: nutrition" "a7f3d0" "Food diary, targets and menus"
label "area: coach" "fdba74" "Coach role, clients and templates"
label "priority: high" "d93f0b" "Do first"
label "priority: medium" "fbca04" "Normal"
label "priority: low" "2da44e" "When possible"
label "phase: 0" "dbeafe" "Definition"
label "phase: 1" "bfdbfe" "Training core"
label "phase: 2" "93c5fd" "Nutrition"
label "phase: 3" "60a5fa" "Adaptive AI"
label "phase: 4" "3b82f6" "Coach role"
label "phase: 5" "2563eb" "Mobile"
label "phase: 6" "1e40af" "Product"
label "status: needs review" "fef08a" "Waiting for a review"
label "status: blocked" "24292f" "Cannot move until something else is done"
label "status: needs owner" "c2e0c6" "Waits for the owner: credentials, panel, decision or design approval"
label "tanda: piloto-seguro" "7057ff" "Batch: be safe to invite the five pilot people"
label "tanda: dependencias" "7057ff" "Batch: dependency bumps and small clean ups"
label "tanda: nutricion" "7057ff" "Batch: turn nutrition on for the pilot"
label "tanda: entrenamiento" "7057ff" "Batch: close the training leftovers"
label "tanda: backlog" "7057ff" "Batch: ideas and designs that wait for approval"
label "risk: health data" "7a1f5c" "Touches sensitive health data, needs an independent security review"

milestone() { gh api "repos/$REPO/milestones" -f title="$1" -f description="$2" >/dev/null 2>&1 || true; }

milestone "Phase 0 Definition" "Data model, monorepo, CI, docs"
milestone "Phase 1 Training core" "Routines, animated exercises, set logging"
milestone "Phase 2 Nutrition" "Food search, diary, calories and macros"
milestone "Phase 3 Adaptive AI" "Monthly plan generation and adjustment"
milestone "Phase 4 Coach role" "Clients, templates, tracking"
milestone "Phase 5 Mobile" "Expo app, Apple Health, Health Connect"
milestone "Phase 6 Product" "Payments, landing, more languages"
