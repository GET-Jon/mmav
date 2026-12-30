#!/usr/bin/env bash
# Offline domain/replay validation. Pass private, locally stored engine-review
# snapshots explicitly. Never copy snapshots into this repository.
set -uo pipefail
if (( $# == 0 )); then
  echo "Usage: bash scripts/run-lot-logic-release-validation.sh /absolute/path/to/private/*.json" >&2
  exit 2
fi
snapshots=()
for file in "$@"; do
  if [[ ! -f "$file" ]]; then
    echo "Missing snapshot: $file" >&2
    exit 2
  fi
  snapshots+=("$(realpath "$file")")
done
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2
runner=(npx --yes tsx@4.20.6)
# Some constrained execution environments prohibit the tsx CLI IPC listener.
# An already-installed official tsx loader performs the same TS transforms.
if [[ -n "${LOT_LOGIC_TSX_LOADER:-}" ]]; then
  runner=(node --import "$LOT_LOGIC_TSX_LOADER")
fi
failures=()
run_check() {
  local name=$1
  shift
  printf '\n=== %s ===\n' "$name"
  if "${runner[@]}" "scripts/run-$name-regressions.ts" "$@"; then
    printf 'PASS: %s\n' "$name"
  else
    failures+=("$name")
    printf 'NOT PASSED: %s\n' "$name" >&2
  fi
}
for name in comp decision-engine-v2 market-evidence market-v2 identity-evidence verdict-evidence evaluator-persistence market-search-response billing-period initial-checkout post-cancel subscription-event; do
  run_check "$name"
done
for name in dealer-fit-review search-coverage recommendation-v2 launch-readiness engine-review; do
  run_check "$name" "${snapshots[@]}"
done
printf '\n=== completion-sql ===\n'
if node scripts/run-completion-sql-regressions.mjs; then
  printf 'PASS: completion-sql\n'
else
  failures+=(completion-sql)
  printf 'NOT PASSED: completion-sql\n' >&2
fi
if (( ${#failures[@]} > 0 )); then
  printf '\nRelease validation incomplete: %s\n' "${failures[*]}" >&2
  exit 1
fi
printf '\nAll offline release checks passed for %s supplied snapshots.\n' "${#snapshots[@]}"
