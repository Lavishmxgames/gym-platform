#!/bin/sh
# Creates labels and milestones. Safe to rerun.
REPO="Lavishmxgames/gimnasio-rutina-alimentacion"

label() { gh label create "$1" --color "$2" --description "$3" --repo "$REPO" --force; }

label "type: feature" "1d76db" "New functionality"
label "type: bug" "d73a4a" "Something is broken"
label "type: chore" "cfd3d7" "Maintenance and tooling"
label "type: docs" "0075ca" "Documentation"
label "type: security" "b60205" "Security related"
label "area: web" "5319e7" "Web app"
label "area: mobile" "5319e7" "Mobile app"
label "area: db" "5319e7" "Database and migrations"
label "area: ai" "5319e7" "AI features"
label "area: infra" "5319e7" "CI, hosting and tooling"
label "area: i18n" "5319e7" "Translations"
label "priority: high" "e11d21" "Do first"
label "priority: medium" "fbca04" "Normal"
label "priority: low" "0e8a16" "When possible"
label "phase: 0" "bfdadc" "Definition"
label "phase: 1" "bfdadc" "Training core"
label "phase: 2" "bfdadc" "Nutrition"
label "phase: 3" "bfdadc" "Adaptive AI"
label "phase: 4" "bfdadc" "Coach role"
label "phase: 5" "bfdadc" "Mobile"
label "phase: 6" "bfdadc" "Product"

milestone() { gh api "repos/$REPO/milestones" -f title="$1" -f description="$2" >/dev/null 2>&1 || true; }

milestone "Phase 0 Definition" "Data model, monorepo, CI, docs"
milestone "Phase 1 Training core" "Routines, animated exercises, set logging"
milestone "Phase 2 Nutrition" "Food search, diary, calories and macros"
milestone "Phase 3 Adaptive AI" "Monthly plan generation and adjustment"
milestone "Phase 4 Coach role" "Clients, templates, tracking"
milestone "Phase 5 Mobile" "Expo app, Apple Health, Health Connect"
milestone "Phase 6 Product" "Payments, landing, more languages"
