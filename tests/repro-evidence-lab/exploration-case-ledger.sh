#!/usr/bin/env bash
# Source only in the disposable WU21 exploration step. Preserve actual case exits.
record_case() {
  local name="$1" status="$2" rc="$3" line
  [[ "$name" =~ ^[a-z][a-z0-9-]*$ ]] || { echo 'Invalid exploration case name' >&2; exit 1; }
  case "$status" in
    EXECUTED_SUCCESS) [[ "$rc" == 0 ]] ;;
    EXECUTED_NONZERO) [[ "$rc" =~ ^[1-9][0-9]*$ ]] && (( rc <= 255 )) ;;
    NOT_RUN_*) [[ "$rc" == '-' ]] ;;
    *) false ;;
  esac || { echo "Invalid exploration case outcome: $name/$status" >&2; exit 1; }
  printf -v line '%s\t%s\t%s' "$name" "$status" "$rc"
  printf '%s\n' "$line" >> "$outcomes" || { echo 'Exploration outcome write failed' >&2; exit 1; }
  [[ "$(tail -n1 -- "$outcomes")" == "$line" ]] || { echo 'Exploration outcome readback mismatch' >&2; exit 1; }
}
run_case() {
  local name="$1" rc
  shift
  if "$@"; then rc=0; else rc=$?; fi
  if (( rc == 0 )); then
    record_case "$name" EXECUTED_SUCCESS "$rc"
  else
    record_case "$name" EXECUTED_NONZERO "$rc"
    failed=1
  fi
  return "$rc"
}
validate_case_outcomes() {
  # The exact expected case set is owned by this exploration path, not by the TSV.
  awk -F '\t' '
    BEGIN {split("generic-no-code locale bilingual-admin backend-variant frontend-inbox native-inbox-readiness native-inbox-core manual-refresh live-refresh inbox-v2", names, " "); for(i in names) expected[names[i]]=1}
    NR==1 {if($0!="case\tstatus\texit_code") bad=1; next}
    {if(NF!=3 || !($1 in expected) || seen[$1]++) bad=1;
     if($2=="EXECUTED_SUCCESS") {if($3!="0") bad=1}
     else if($2=="EXECUTED_NONZERO") {if($3!~/^[1-9][0-9]*$/ || $3+0>255) bad=1}
     else if($2~/^NOT_RUN_[A-Z_]+$/) {if($3!="-") bad=1}
     else bad=1}
    END {for(k in expected) if(!seen[k]) bad=1; exit bad?1:0}
  ' "$outcomes"
}
