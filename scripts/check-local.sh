#!/usr/bin/env bash
# Runs on your machine what CI covers, so a PR can be checked while GitHub Actions is blocked.
# Usage, from the repository root: scripts/check-local.sh
# Every step runs even if one fails. The exit code is 1 when any step fails.
# A missing gitleaks counts as a failure, unless ALLOW_SKIP_GITLEAKS=1 is set.
# One package at a time, and few test workers, so an uncached run does not exhaust the memory of a laptop (issue 330).
# CHECK_TEST_WORKERS sets the number of workers, 2 when unset.
set -u
cd "$(dirname "$0")/.." || exit 1

names=()
results=()

run() {
  local name="$1"
  shift
  echo
  echo "== $name"
  if "$@"; then
    results+=("ok")
  else
    results+=("FAILED")
  fi
  names+=("$name")
}

skip() {
  echo
  echo "== $1"
  echo "$2"
  names+=("$1")
  results+=("SKIPPED")
}

workers="${CHECK_TEST_WORKERS:-2}"

run "lint" pnpm lint --concurrency=1
run "typecheck" pnpm typecheck --concurrency=1
run "script tests" node --test scripts/*.test.mjs
run "test" pnpm test --concurrency=1 -- --maxWorkers="$workers"
run "build" pnpm build --concurrency=1
run "docs pairs" node scripts/check-docs-pairs.mjs
run "audit" pnpm audit --audit-level high
run "audit signatures" pnpm audit signatures

if command -v gitleaks >/dev/null 2>&1; then
  run "gitleaks" gitleaks git --no-banner
else
  if [ "${ALLOW_SKIP_GITLEAKS:-}" = "1" ]; then
    skip "gitleaks" "gitleaks is not installed. The secrets scan was NOT done, allowed by ALLOW_SKIP_GITLEAKS=1."
  else
    echo
    echo "== gitleaks"
    echo "gitleaks is not installed, see docs/setup.md. Install it, or set ALLOW_SKIP_GITLEAKS=1 to skip it."
    names+=("gitleaks")
    results+=("FAILED")
  fi
fi

echo
echo "== Summary"
failed=0
for i in "${!names[@]}"; do
  printf '%-12s %s\n' "${names[$i]}" "${results[$i]}"
  [ "${results[$i]}" = "FAILED" ] && failed=1
done
exit "$failed"
