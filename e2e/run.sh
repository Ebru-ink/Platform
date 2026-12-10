#!/usr/bin/env bash
# one end-to-end run on enzonic ci, started with an input suite: pilot, full, api, ui, load or cleanup (a push runs
# nothing). prepare the test accounts, test every feature through the api, test the app on browserstack's computers
# and phones, and always clean up, whatever failed. devices, api_specs and ui_specs narrow a rerun to what did not pass.
set -uo pipefail
cd "$(dirname "$0")"
mkdir -p results

for name in EBRU_E2E_KEY KALEMSIM_KEY BROWSERSTACK_USERNAME BROWSERSTACK_ACCESS_KEY; do
  if [ -n "${!name:-}" ]; then echo "$name: set"; else echo "$name: missing"; fi
done
if [ -z "${EBRU_SUITE:-}" ]; then
  echo "not a test run (no suite given): nothing to do" | tee results/skipped.txt
  exit 0
fi
case "$EBRU_SUITE" in
  pilot | full | api | ui | load | cleanup) ;;
  *) echo "unknown suite $EBRU_SUITE: pilot, full, api, ui, load or cleanup" >&2; exit 1 ;;
esac
for name in EBRU_E2E_KEY KALEMSIM_KEY BROWSERSTACK_USERNAME BROWSERSTACK_ACCESS_KEY; do
  if [ -z "${!name:-}" ]; then echo "$name is missing from the pipeline's secrets" >&2; exit 1; fi
done
export EBRU_RUN="${EBRU_RUN:-$(date -u +%m%d%H%M)}"
echo "run $EBRU_RUN, suite $EBRU_SUITE, devices ${EBRU_DEVICES:-default}"

npm ci --ignore-scripts --no-audit --no-fund || exit 1
status=0

# every step's output passes through lib/redact.ts, so no key, token or cookie reaches the log
quiet() {
  "$@" 2>&1 | node lib/redact.ts
  return "${PIPESTATUS[0]}"
}

# what the page looked like when a test failed (its accessibility snapshot), so a failure can be read from the log
show_failures() {
  find results -name error-context.md 2>/dev/null | sort | head -n 12 | while read -r file; do
    echo "---- ${file}"
    head -n 80 "$file"
  done
}

# the results are kept as the run's artifact; they are cleaned the same way first
finish() {
  node lib/redact.ts results
  exit "$status"
}

case "$EBRU_SUITE" in
  cleanup)
    quiet node lib/cleanup.ts || status=1
    finish
    ;;
  load)
    quiet node lib/load.ts || status=1
    quiet node lib/cleanup.ts || status=1
    finish
    ;;
esac

if ! quiet node lib/prepare.ts; then
  quiet node lib/cleanup.ts
  status=1
  finish
fi

if [ "$EBRU_SUITE" != "ui" ]; then
  api_specs="${EBRU_API_SPECS:-}"
  if [ -z "$api_specs" ] && [ "$EBRU_SUITE" = "pilot" ]; then
    api_specs="tests/api/health.spec.ts tests/api/auth.spec.ts tests/api/projects.spec.ts"
  fi
  # shellcheck disable=SC2086
  quiet node_modules/.bin/playwright test $api_specs || status=1
fi

if [ "$EBRU_SUITE" != "api" ]; then
  quiet node lib/browsers.ts || status=1
fi

[ "$status" -ne 0 ] && show_failures | node lib/redact.ts
quiet node lib/cleanup.ts || status=1
finish
