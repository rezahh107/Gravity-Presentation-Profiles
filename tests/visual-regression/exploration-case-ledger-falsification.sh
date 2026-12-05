#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$root/tests/repro-evidence-lab/exploration-case-ledger.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
outcomes="$tmp/outcomes.tsv"; failed=0
printf 'case\tstatus\texit_code\n' > "$outcomes"
run_case generic-no-code bash -c 'exit 0'
if run_case locale bash -c 'exit 7'; then exit 1; else [[ "$?" == 7 ]]; fi
record_case bilingual-admin NOT_RUN_LOCALE -
record_case backend-variant NOT_RUN_LOCALE -
run_case frontend-inbox bash -c 'exit 0'
if run_case native-inbox-readiness bash -c 'exit 23'; then exit 1; else [[ "$?" == 23 ]]; fi
for name in native-inbox-core manual-refresh live-refresh inbox-v2; do record_case "$name" NOT_RUN_READINESS_FAILURE -; done
[[ "$failed" == 1 ]]; validate_case_outcomes
[[ "$(awk -F '\t' '$1=="locale"{print $3}' "$outcomes")" == 7 ]]
[[ "$(awk -F '\t' '$1=="native-inbox-readiness"{print $3}' "$outcomes")" == 23 ]]
cp "$outcomes" "$tmp/good.tsv"
for mutation in blank duplicate missing; do
  case "$mutation" in
    blank) sed $'s/EXECUTED_NONZERO\t23$/EXECUTED_NONZERO\t/' "$tmp/good.tsv" > "$outcomes" ;;
    duplicate) cat "$tmp/good.tsv" > "$outcomes"; tail -n1 "$tmp/good.tsv" >> "$outcomes" ;;
    missing) head -n-1 "$tmp/good.tsv" > "$outcomes" ;;
  esac
  if validate_case_outcomes; then echo "Accepted bad $mutation" >&2; exit 1; fi
  echo "PASS reject $mutation"
done
if (record_case locale EXECUTED_NONZERO ''); then exit 1; fi
if (outcomes="$tmp"; record_case locale EXECUTED_SUCCESS 0); then exit 1; fi
if (outcomes=/dev/null; record_case locale EXECUTED_SUCCESS 0); then exit 1; fi
echo 'PASS actual exit/readback, invalid empty code, failed write and readback failure'
