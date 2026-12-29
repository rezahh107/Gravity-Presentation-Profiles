#!/usr/bin/env bash
set -euo pipefail

GPP_SHARED_STAGING_DEPENDENCIES=(
  '.github/actions/stage-host-packages/action.yml'
  'scripts/ci/stage-host-packages.mjs'
  'scripts/release/release-lib.sh'
  'release/compatibility.json'
  'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
  'tests/repro-evidence-lab/complete-host-installation.php'
  'tests/fixtures/wu21-packages/manifest.json'
)

GPP_BASELINE_INSTALLER_CONSUMERS=(
  '.github/workflows/blocksy-free-inbox-smoke.yml'
  '.github/workflows/p1c-atomic-qualification.yml'
  '.github/workflows/print-utility-ux.yml'
  '.github/workflows/srwf-journey-host-qualification.yml'
  '.github/workflows/srwf-registration-runtime.yml'
  '.github/workflows/srwf-terminal-management-qualification.yml'
  '.github/workflows/wu10-entry-constrained-geometry.yml'
  '.github/workflows/wu18-entry-detail-runtime.yml'
  '.github/workflows/wu19-a4-print-runtime.yml'
  '.github/workflows/wu21-repro-evidence-lab.yml'
  'scripts/release/smoke-zip.sh'
)

GPP_BASELINE_ACTION_WORKFLOWS=(
  '.github/workflows/release.yml:2'
  '.github/workflows/release-recovery.yml:1'
)

gpp_reject_known_invalid_package_sources() {
  local root="${1:-.}"
  local matches
  matches="$(
    grep -RInE \
      --include='*.yml' --include='*.yaml' --include='*.sh' --include='*.php' --include='*.mjs' --include='*.js' \
      '10pDROZVyqELKzSzIiJrOyEWKjxS8r22Q|1Y90nvrxEEfVZqpmxXkQvwJfw4pvKCoPf|1wtlWBiJy4BjCKPoX18Ta5S06Tt3BZmEK' \
      "$root/.github" "$root/scripts" 2>/dev/null \
      | grep -vF "$root/scripts/validate-ci-package-sources.sh:" \
      || true
  )"
  if [[ -n "$matches" ]]; then
    echo "Known invalid historical package source reference remains in CI/runtime-owned sources:" >&2
    echo "$matches" >&2
    return 1
  fi
}

gpp_reject_package_network_fallback_file() {
  local file="$1"
  local matches
  matches="$(grep -En "(curl|wget|gh[[:space:]]+release[[:space:]]+download).*(GF_ZIP|FLOW_ZIP|gravityforms[^[:space:]\"']*\\.zip|gravityflow[^[:space:]\"']*\\.zip)" "$file" || true)"
  if [[ -n "$matches" ]]; then
    echo "Network package fallback/acquisition is forbidden in $file:" >&2
    echo "$matches" >&2
    return 1
  fi
}

# Strips comment lines and unquoted heredoc bodies from shell scripts so passive
# comments or generated files cannot spoof consumer checks.
gpp_strip_shell_comments_and_heredocs() {
  local file="$1"
  awk '
    function strip_shell_comment(s,    i, n, c, in_sq, in_dq) {
      n = length(s); in_sq = 0; in_dq = 0
      for (i = 1; i <= n; i++) {
        c = substr(s, i, 1)
        if (in_sq) {
          if (c == "\047") in_sq = 0
        } else if (in_dq) {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\"") in_dq = 0
        } else {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\047") { in_sq = 1; continue }
          if (c == "\"") { in_dq = 1; continue }
          if (c == "#" && (i == 1 || substr(s, i - 1, 1) ~ /[ \t;|<>()&]/)) {
            return substr(s, 1, i - 1)
          }
        }
      }
      return s
    }
    function find_unquoted_heredoc_delim(s,    i, n, c, in_sq, in_dq, arith, q, dc, delim) {
      n = length(s); in_sq = 0; in_dq = 0; arith = 0
      for (i = 1; i <= n; i++) {
        c = substr(s, i, 1)
        if (in_sq) {
          if (c == "\047") in_sq = 0
        } else if (in_dq) {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\"") in_dq = 0
        } else {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\047") { in_sq = 1; continue }
          if (c == "\"") { in_dq = 1; continue }
          if (substr(s, i, 2) == "((") { arith++; i++; continue }
          if (arith > 0 && substr(s, i, 2) == "))") { arith--; i++; continue }
          if (arith == 0 && substr(s, i, 2) == "<<") {
            if (substr(s, i, 3) == "<<<") { i += 2; continue }
            i += (substr(s, i, 3) == "<<-" ? 3 : 2)
            while (i <= n && substr(s, i, 1) ~ /[ \t]/) i++
            q = ""; delim = ""
            while (i <= n) {
              dc = substr(s, i, 1)
              if (q == "") {
                if (dc ~ /[ \t;&|<>()]/) break
                if (dc == "\047" || dc == "\"") { q = dc; i++; continue }
                if (dc == "\\" && i < n) { delim = delim substr(s, i + 1, 1); i += 2; continue }
                delim = delim dc; i++
              } else if (q == "\047") {
                if (dc == "\047") q = ""; else delim = delim dc
                i++
              } else {
                if (dc == "\\" && i < n && (substr(s, i + 1, 1) == "\"" || substr(s, i + 1, 1) == "\\")) {
                  delim = delim substr(s, i + 1, 1); i += 2; continue
                }
                if (dc == "\"") q = ""; else delim = delim dc
                i++
              }
            }
            if (delim != "") return delim
          }
        }
      }
      return ""
    }
    heredoc_end != "" {
      trimmed = $0
      sub(/^[ \t]+/, "", trimmed)
      sub(/[ \t]+$/, "", trimmed)
      if (trimmed == heredoc_end) heredoc_end = ""
      next
    }
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    {
      line_clean = strip_shell_comment($0)
      print line_clean
      delim = find_unquoted_heredoc_delim(line_clean)
      if (delim != "") heredoc_end = delim
    }
  ' "$file"
}

# Private storage is an approved source, but only through the one shared action:
# it admits by recorded identity and keeps the credential out of every consumer.
gpp_require_shared_staging() {
  local root="$1" rel="$2" expected="$3" file="$1/$2" count
  if grep -Eq '^jobs:[[:space:]]*$' "$file"; then
    count="$(gpp_audit_workflow_jobs "$file" | awk -F'\t' '{ s += $3 } END { print s + 0 }')"
  else
    count="$(grep -Ec '^[[:space:]]*(-[[:space:]]+)?uses:[[:space:]]*\./\.github/actions/stage-host-packages([[:space:]]+#.*|[[:space:]]*)$' "$file" || true)"
  fi
  if [[ "$expected" == 'at-least-1' ]]; then
    (( count >= 1 )) || { echo "$rel must stage host packages through the shared action at least once, found $count." >&2; return 1; }
  else
    [[ "$count" == "$expected" ]] || { echo "$rel must stage host packages through the shared action $expected time(s), found $count." >&2; return 1; }
  fi
  if grep -Eq 'drive\.google\.com|drive\.usercontent\.google\.com|googleapis\.com/drive' "$file"; then
    echo "$rel downloads from Google Drive outside the shared action." >&2
    return 1
  fi
}

gpp_extract_workflow_pr_paths() {
  local file="$1"
  awk '
    /^on:/ { in_on=1; next }
    in_on && /^[^ #]/ { in_on=0; in_pr=0; in_paths=0 }
    in_on && /^  pull_request:/ { in_pr=1; in_paths=0; next }
    in_pr && /^  [^ #]/ { in_pr=0; in_paths=0 }
    in_pr && /^    paths:/ { in_paths=1; next }
    in_paths && /^    [^ #-]/ { in_paths=0 }
    in_paths && /^[[:space:]]*#/ { next }
    in_paths && /^[[:space:]]*$/ { next }
    in_paths && /^      - / {
      line = $0
      sub(/^      - [\047"]?/, "", line)
      sub(/[\047"]?[[:space:]]*$/, "", line)
      if (length(line) > 0) print line
    }
  ' "$file"
}

gpp_glob_matches_path() {
  local pattern="$1" target="$2" regex="" i=0 len="${#pattern}" ch next
  while (( i < len )); do
    ch="${pattern:i:1}"
    next="${pattern:i+1:1}"
    if [[ "$ch" == '*' && "$next" == '*' ]]; then
      regex+=".*"
      (( i += 2 ))
      continue
    elif [[ "$ch" == '*' ]]; then
      regex+="[^/]*"
    elif [[ "$ch" == '?' ]]; then
      regex+="[^/]"
    else
      case "$ch" in
        '.'|'+'|'^'|'$'|'('|')'|'['|']'|'{'|'}'|'|'|'\')
          regex+="\\$ch" ;;
        *)
          regex+="$ch" ;;
      esac
    fi
    (( i += 1 ))
  done
  [[ "$target" =~ ^${regex}$ ]]
}

gpp_require_workflow_pr_trigger_coverage() {
  local root="$1" rel="$2" file="$1/$2"
  shift 2
  local -a required_targets=("$@")
  local -a pr_patterns=()
  local line target pattern matched

  while IFS= read -r line; do
    [[ -z "$line" ]] || pr_patterns+=("$line")
  done < <(gpp_extract_workflow_pr_paths "$file")

  if (( ${#pr_patterns[@]} == 0 )); then
    # Workflows with bare `pull_request:` (no path filter) trigger on every PR.
    if awk '
      /^on:/ { in_on=1; next }
      in_on && /^[^ #]/ { in_on=0 }
      in_on && /^  pull_request:[[:space:]]*$/ { found=1 }
      END { exit(found ? 0 : 1) }
    ' "$file"; then
      return 0
    fi
    echo "$rel consumes shared host staging on pull_request without pull_request.paths coverage." >&2
    return 1
  fi

  for target in "${required_targets[@]}"; do
    matched=0
    for pattern in "${pr_patterns[@]}"; do
      if gpp_glob_matches_path "$pattern" "$target"; then
        matched=1
        break
      fi
    done
    if (( matched == 0 )); then
      echo "$rel pull_request.paths does not cover shared host-staging dependency: $target" >&2
      return 1
    fi
  done
}

# Audits every job inside a workflow's jobs: section (YAML run-block and
# heredoc-aware) so shared host-package staging, unconditional execution,
# installer calls, wizard completion, indirect script invocations, and spoofed
# run/heredoc directives are proven structurally within the same job.
gpp_audit_workflow_jobs() {
  local file="$1"
  local scripts_csv="${2:-}"
  awk -v scripts_csv="$scripts_csv" '
    function strip_shell_comment(s,    i, n, c, in_sq, in_dq) {
      n = length(s); in_sq = 0; in_dq = 0
      for (i = 1; i <= n; i++) {
        c = substr(s, i, 1)
        if (in_sq) {
          if (c == "\047") in_sq = 0
        } else if (in_dq) {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\"") in_dq = 0
        } else {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\047") { in_sq = 1; continue }
          if (c == "\"") { in_dq = 1; continue }
          if (c == "#" && (i == 1 || substr(s, i - 1, 1) ~ /[ \t;|<>()&]/)) {
            return substr(s, 1, i - 1)
          }
        }
      }
      return s
    }
    function find_unquoted_heredoc_delim(s,    i, n, c, in_sq, in_dq, arith, q, dc, delim) {
      n = length(s); in_sq = 0; in_dq = 0; arith = 0
      for (i = 1; i <= n; i++) {
        c = substr(s, i, 1)
        if (in_sq) {
          if (c == "\047") in_sq = 0
        } else if (in_dq) {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\"") in_dq = 0
        } else {
          if (c == "\\" && i < n) { i++; continue }
          if (c == "\047") { in_sq = 1; continue }
          if (c == "\"") { in_dq = 1; continue }
          if (substr(s, i, 2) == "((") { arith++; i++; continue }
          if (arith > 0 && substr(s, i, 2) == "))") { arith--; i++; continue }
          if (arith == 0 && substr(s, i, 2) == "<<") {
            if (substr(s, i, 3) == "<<<") { i += 2; continue }
            i += (substr(s, i, 3) == "<<-" ? 3 : 2)
            while (i <= n && substr(s, i, 1) ~ /[ \t]/) i++
            q = ""; delim = ""
            while (i <= n) {
              dc = substr(s, i, 1)
              if (q == "") {
                if (dc ~ /[ \t;&|<>()]/) break
                if (dc == "\047" || dc == "\"") { q = dc; i++; continue }
                if (dc == "\\" && i < n) { delim = delim substr(s, i + 1, 1); i += 2; continue }
                delim = delim dc; i++
              } else if (q == "\047") {
                if (dc == "\047") q = ""; else delim = delim dc
                i++
              } else {
                if (dc == "\\" && i < n && (substr(s, i + 1, 1) == "\"" || substr(s, i + 1, 1) == "\\")) {
                  delim = delim substr(s, i + 1, 1); i += 2; continue
                }
                if (dc == "\"") q = ""; else delim = delim dc
                i++
              }
            }
            if (delim != "") return delim
          }
        }
      }
      return ""
    }
    function flush_step() {
      if (in_step && step_has_if && (step_has_stage || step_has_consumer)) {
        conditional_consumer_count++
      }
      in_step = 0; in_run_block = 0; step_has_if = 0; step_has_stage = 0; step_has_consumer = 0; in_stage_with = 0
      heredoc_end = ""; heredoc_is_shell = 0
    }
    function flush_job() {
      flush_step()
      if (job != "") {
        printf "%s\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%s\t%s\t%s\t%d\n",
          job, pr_reachable, stage_count, first_stage, conditional_consumer_count,
          install_count, first_install, baseline_install_count,
          wizard_count, first_wizard, indirect_count, first_indirect,
          (indirect_list == "" ? "-" : indirect_list),
          (staged_pkgs == "" ? "-" : staged_pkgs),
          (installed_pkgs == "" ? "-" : installed_pkgs),
          spoof_count
      }
      job = ""
    }
    BEGIN {
      n_scripts = split(scripts_csv, scripts_arr, ",")
    }
    /^jobs:[[:space:]]*$/ { in_jobs = 1; next }
    in_jobs && /^[^ #]/ { flush_job(); in_jobs = 0; next }
    !in_jobs { next }
    /^ {0,8}[^ #]/ { in_run_block = 0; heredoc_end = ""; heredoc_is_shell = 0 }
    heredoc_end != "" {
      trimmed = $0
      sub(/^[ \t]+/, "", trimmed)
      sub(/[ \t]+$/, "", trimmed)
      if (trimmed == heredoc_end) {
        heredoc_end = ""
        heredoc_is_shell = 0
        next
      }
      if ($0 ~ /uses:[[:space:]]*\.\/\.github\/actions\/stage-host-packages|release_install_selected_host_(packages|baseline)|complete-host-installation\.php/) {
        spoof_count++
      }
      if (heredoc_is_shell) {
        for (i = 1; i <= n_scripts; i++) {
          if (scripts_arr[i] != "" && index($0, scripts_arr[i]) > 0) {
            spoof_count++
          }
        }
      }
      next
    }
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    /^  [A-Za-z0-9_-]+:[[:space:]]*$/ {
      flush_job()
      job = $0
      sub(/^  /, "", job)
      sub(/:[[:space:]]*$/, "", job)
      pr_reachable = 1
      in_steps = 0; in_step = 0; in_run_block = 0; step_has_if = 0; step_has_stage = 0; step_has_consumer = 0; in_stage_with = 0
      stage_count = 0; first_stage = 0; conditional_consumer_count = 0
      install_count = 0; first_install = 0; baseline_install_count = 0
      wizard_count = 0; first_wizard = 0
      indirect_count = 0; first_indirect = 0; indirect_list = ""
      staged_pkgs = ""; installed_pkgs = ""; spoof_count = 0
      delete seen_indirect
      heredoc_end = ""; heredoc_is_shell = 0
      next
    }
    job == "" { next }
    !in_steps && /^    if:/ {
      expr = $0
      sub(/^    if:[[:space:]]*/, "", expr)
      if (expr ~ /^(\$\{\{[[:space:]]*)?github\.event_name[[:space:]]*==[[:space:]]*[\047"]pull_request[\047"]([[:space:]]*\}\})?([[:space:]]*\|\|[[:space:]].*)?[[:space:]]*$/) {
        pr_reachable = 1
      } else {
        pr_reachable = 0
      }
      next
    }
    /^    steps:[[:space:]]*$/ {
      in_steps = 1; in_step = 0; in_run_block = 0; step_has_if = 0; step_has_stage = 0; step_has_consumer = 0; in_stage_with = 0
      next
    }
    in_steps && /^    [A-Za-z0-9_-]+:/ {
      flush_step()
      in_steps = 0
      next
    }
    in_steps && /^      - / {
      flush_step()
      in_step = 1
    }
    in_step && !in_run_block && /^      (- |[[:space:]]{2})if:/ {
      step_has_if = 1
    }
    in_step && !in_run_block && /^        [^ ]/ && !/^        with:[[:space:]]*$/ {
      in_stage_with = 0
    }
    in_step && !in_run_block && /^      (- |[[:space:]]{2})uses:[[:space:]]*\.\/\.github\/actions\/stage-host-packages([[:space:]]+#.*|[[:space:]]*)$/ {
      step_has_stage = 1
      stage_count++
      if (first_stage == 0) first_stage = NR
      if (staged_pkgs == "") staged_pkgs = "gravityforms,gravityflow"
    }
    in_step && !in_run_block && step_has_stage && /^        with:[[:space:]]*$/ {
      in_stage_with = 1
      next
    }
    in_step && !in_run_block && in_stage_with && /^          packages:[[:space:]]*/ {
      val = $0
      sub(/^          packages:[[:space:]]*[\047"]?/, "", val)
      sub(/[\047"]?[[:space:]]*$/, "", val)
      staged_pkgs = val
    }
    in_step && !in_run_block && /^      (- |[[:space:]]{2})run:[[:space:]]*[|>][-+]?[[:space:]]*(#.*)?$/ {
      in_run_block = 1
      next
    }
    in_step {
      line_clean = strip_shell_comment($0)
      if ((in_run_block || /^      (- |[[:space:]]{2})run:[[:space:]]*/) &&
          line_clean ~ /uses:[[:space:]]*\.\/\.github\/actions\/stage-host-packages/) {
        spoof_count++
      }
      if (line_clean ~ /(^|[[:space:]])release_install_selected_host_packages([[:space:]]|$)/) {
        step_has_consumer = 1
        install_count++
        if (first_install == 0) first_install = NR
        line_pkgs = line_clean
        sub(/.*release_install_selected_host_packages[[:space:]]+/, "", line_pkgs)
        sub(/[[:space:]]*$/, "", line_pkgs)
        n_toks = split(line_pkgs, toks, /[[:space:]]+/)
        if (n_toks >= 4) {
          pkg_arg = toks[4]
          gsub(/[\047"]/, "", pkg_arg)
          installed_pkgs = (installed_pkgs == "" ? pkg_arg : installed_pkgs ";" pkg_arg)
        }
      }
      if (line_clean ~ /(^|[[:space:]])release_install_selected_host_baseline([[:space:]]|$)/) {
        step_has_consumer = 1
        baseline_install_count++
        install_count++
        if (first_install == 0) first_install = NR
      }
      if (line_clean ~ /eval-file[[:space:]]+[^#]*complete-host-installation\.php/) {
        step_has_consumer = 1
        wizard_count++
        if (first_wizard == 0) first_wizard = NR
      }
      cmd_clean = line_clean
      sub(/^[[:space:]]*(-[[:space:]]+)?(run:[[:space:]]*)?/, "", cmd_clean)
      while (match(cmd_clean, /^[A-Za-z_][A-Za-z0-9_]*=("[^"]*"|\047[^\047]*\047|[^[:space:]]+)[[:space:]]+/)) {
        cmd_clean = substr(cmd_clean, RLENGTH + 1)
      }
      for (i = 1; i <= n_scripts; i++) {
        s = scripts_arr[i]
        if (s == "") continue
        esc = s
        gsub(/\./, "\\.", esc)
        pat = "^(bash[[:space:]]+|sh[[:space:]]+)?(\\.\\/)?" esc "([[:space:]]|$)"
        if (cmd_clean ~ pat) {
          step_has_consumer = 1
          indirect_count++
          if (first_indirect == 0) first_indirect = NR
          if (!(s in seen_indirect)) {
            seen_indirect[s] = 1
            indirect_list = (indirect_list == "" ? s : indirect_list "," s)
          }
        }
      }
      delim = find_unquoted_heredoc_delim(line_clean)
      if (delim != "") {
        heredoc_end = delim
        heredoc_is_shell = (cmd_clean ~ /^(((\/usr)?\/bin\/)?env[[:space:]]+)?((\/usr)?\/bin\/)?(bash|sh|dash|zsh|ksh|eval|exec|source|\.)([[:space:]]|$|[<>|;&])/ ? 1 : 0)
      }
    }
    END { flush_job() }
  ' "$file"
}

gpp_validate_workflow_job_staging() {
  local root="$1" rel="$2" file="$1/$2"
  shift 2
  local scripts_csv="" s
  for s in "$@"; do
    if [[ -z "$scripts_csv" ]]; then scripts_csv="$s"; else scripts_csv="${scripts_csv},${s}"; fi
  done

  local is_baseline_consumer=0 b
  for b in "${GPP_BASELINE_INSTALLER_CONSUMERS[@]}"; do
    if [[ "$b" == "$rel" ]]; then is_baseline_consumer=1; break; fi
  done
  local expected_direct_pkgs='gravityforms,gravityflow'
  if [[ "$rel" == '.github/workflows/srwf-registration-runtime.yml' ]]; then
    expected_direct_pkgs='gravityforms'
  fi

  local pr_direct_jobs=0 non_pr_direct_jobs=0 pr_indirect_jobs=0
  local -a pr_indirect_scripts=()
  local job_id pr_reachable stage_count first_stage conditional_consumer_count
  local install_count first_install baseline_install_count wizard_count first_wizard
  local indirect_count first_indirect indirect_list staged_pkgs installed_pkgs spoof_count
  local -a parsed_scripts=()
  local already seen_s

  while IFS=$'\t' read -r \
    job_id pr_reachable stage_count first_stage conditional_consumer_count \
    install_count first_install baseline_install_count \
    wizard_count first_wizard indirect_count first_indirect indirect_list \
    staged_pkgs installed_pkgs spoof_count; do
    [[ -z "$job_id" ]] && continue

    if (( spoof_count > 0 )); then
      echo "$rel job '$job_id' embeds host-package staging or installer directives inside a shell run block or heredoc." >&2
      return 1
    fi
    if (( conditional_consumer_count > 0 )); then
      echo "$rel job '$job_id' puts a step-level if: condition on a host-package staging or consumer step." >&2
      return 1
    fi
    if (( baseline_install_count > 0 )); then
      echo "$rel job '$job_id' still invokes release_install_selected_host_baseline." >&2
      return 1
    fi

    if (( install_count > 0 || wizard_count > 0 )); then
      if (( install_count < 1 || wizard_count < 1 )); then
        echo "$rel job '$job_id' must invoke both release_install_selected_host_packages and complete-host-installation.php in the same job." >&2
        return 1
      fi
      if (( stage_count != 1 )); then
        echo "$rel job '$job_id' consumes host packages without exactly one ./.github/actions/stage-host-packages step in the same job (found $stage_count)." >&2
        return 1
      fi
      if (( !(first_stage < first_install && first_install < first_wizard) )); then
        echo "$rel job '$job_id' must run stage-host-packages (L$first_stage) before installer (L$first_install) and wizard completion (L$first_wizard)." >&2
        return 1
      fi
      if (( is_baseline_consumer == 1 )); then
        if [[ "$staged_pkgs" != "$expected_direct_pkgs" || "$installed_pkgs" != "$expected_direct_pkgs" ]]; then
          echo "$rel job '$job_id' package-ID parity mismatch (staged='$staged_pkgs', installed='$installed_pkgs', expected='$expected_direct_pkgs')." >&2
          return 1
        fi
      else
        if [[ "$installed_pkgs" != 'gravityforms' && "$installed_pkgs" != 'gravityforms,gravityflow' ]]; then
          echo "$rel job '$job_id' passes invalid package set to installer: '$installed_pkgs'." >&2
          return 1
        fi
        if [[ "$staged_pkgs" != "$installed_pkgs" ]]; then
          echo "$rel job '$job_id' package-ID parity mismatch (staged='$staged_pkgs', installed='$installed_pkgs')." >&2
          return 1
        fi
      fi
      if (( pr_reachable == 1 )); then
        (( pr_direct_jobs += 1 ))
      else
        (( non_pr_direct_jobs += 1 ))
      fi
    elif (( indirect_count > 0 )); then
      if (( stage_count != 1 )); then
        echo "$rel job '$job_id' invokes indirect host-package consumer(s) ($indirect_list) without exactly one ./.github/actions/stage-host-packages step in the same job (found $stage_count)." >&2
        return 1
      fi
      if (( !(first_stage < first_indirect) )); then
        echo "$rel job '$job_id' must run stage-host-packages (L$first_stage) before indirect consumer ($indirect_list at L$first_indirect)." >&2
        return 1
      fi
      if [[ "$staged_pkgs" != 'gravityforms,gravityflow' ]]; then
        echo "$rel job '$job_id' indirect consumer requires staging 'gravityforms,gravityflow', found '$staged_pkgs'." >&2
        return 1
      fi
      if (( pr_reachable == 1 )); then
        (( pr_indirect_jobs += 1 ))
        IFS=',' read -r -a parsed_scripts <<< "$indirect_list"
        for s in "${parsed_scripts[@]}"; do
          [[ -z "$s" || "$s" == "-" ]] && continue
          already=0
          for seen_s in "${pr_indirect_scripts[@]:-}"; do
            if [[ "$seen_s" == "$s" ]]; then already=1; break; fi
          done
          if (( already == 0 )); then
            pr_indirect_scripts+=("$s")
          fi
        done
      fi
    elif (( stage_count > 0 )); then
      echo "$rel job '$job_id' stages host packages without consuming them in the same job." >&2
      return 1
    fi
  done < <(gpp_audit_workflow_jobs "$file" "$scripts_csv")

  if (( pr_direct_jobs + non_pr_direct_jobs > 0 )); then
    if (( pr_direct_jobs < 1 )); then
      echo "$rel gates all direct host-package consumer jobs behind non-PR if: conditions; at least one PR-reachable consumer job is required." >&2
      return 1
    fi
    gpp_require_workflow_pr_trigger_coverage "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" || return 1
  fi

  if (( pr_indirect_jobs > 0 )); then
    gpp_require_workflow_pr_trigger_coverage \
      "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" "${pr_indirect_scripts[@]}" || return 1
  fi
}

gpp_require_fixture_consumer() {
  local root="$1"
  local rel="$2"
  local mode="${3:-auto}"
  local file="$root/$rel"

  [[ -f "$file" ]] || { echo "Missing CI package consumer: $rel" >&2; return 1; }
  local ids='gravityforms,gravityflow'
  if [[ "$mode" == 'gf-only' ]] || [[ "$mode" == 'auto' && "$rel" == '.github/workflows/srwf-registration-runtime.yml' ]]; then
    ids='gravityforms'
  fi
  if [[ "$rel" == .github/workflows/* ]]; then
    gpp_audit_workflow_jobs "$file" | awk -F'\t' -v expected_ids="$ids" '
      {
        inst += $6; base += $8; wiz += $9; spoof += $16
        if ($15 != "-" && $15 != expected_ids) bad_pkg = 1
      }
      END {
        exit((inst >= 1 && base == 0 && wiz >= 1 && spoof == 0 && bad_pkg == 0) ? 0 : 1)
      }
    ' || {
      echo "$rel does not structurally consume its explicit shared selected host installer ($ids) and wizard completion." >&2
      return 1
    }
  else
    local active_shell
    active_shell="$(gpp_strip_shell_comments_and_heredocs "$file")"
    grep -Eq "release_install_selected_host_packages .* $ids[[:space:]]*$" <<< "$active_shell" || {
      echo "$rel does not consume its explicit shared selected host installer ($ids)." >&2
      return 1
    }
    grep -Fq 'tests/repro-evidence-lab/complete-host-installation.php' <<< "$active_shell" || {
      echo "$rel does not complete the host installation wizard." >&2
      return 1
    }
  fi
  if grep -Fq 'release_install_selected_host_baseline' "$file"; then
    echo "$rel still binds a fixed minimum-version baseline host installer." >&2
    return 1
  fi
  gpp_reject_package_network_fallback_file "$file"
  if grep -Eq 'gravityforms-3\.1\.1\.1-owner-supplied-source-package\.zip|gravityflow-3\.1\.0-owner-supplied-source-package\.zip' "$file"; then
    echo "$rel still binds an obsolete Gravity package filename." >&2
    return 1
  fi
  [[ "$rel" == scripts/* ]] || gpp_require_shared_staging "$root" "$rel" 1 || return 1
  if [[ "$rel" == .github/workflows/* ]]; then
    gpp_require_workflow_pr_trigger_coverage "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" || return 1
  fi
  if [[ "$rel" == '.github/workflows/blocksy-free-inbox-smoke.yml' ]]; then
    awk '!/^[[:space:]]*#/ && index($0, "name: blocksy-free-inbox-smoke-${{ github.run_id }}-${{ github.run_attempt }}") > 0 { found=1 } END { exit(found ? 0 : 1) }' "$file" || {
      echo "$rel does not scope its uploaded artifact name to run_id and run_attempt." >&2
      return 1
    }
  fi
}

gpp_discover_installer_consumers() {
  local root="$1" file rel active_shell
  if [[ -d "$root/.github/workflows" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      if gpp_audit_workflow_jobs "$file" | awk -F'\t' '($6 + $8 + $9) > 0 { found=1 } END { exit(found ? 0 : 1) }'; then
        printf '%s\n' "$rel"
      fi
    done < <(find "$root/.github/workflows" -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) | LC_ALL=C sort)
  fi
  if [[ -d "$root/scripts" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      case "$rel" in
        scripts/validate-ci-package-sources.sh|scripts/release/release-lib.sh|scripts/ci/stage-host-packages.mjs|scripts/ci/stage-host-packages.test.mjs)
          continue ;;
      esac
      active_shell="$(gpp_strip_shell_comments_and_heredocs "$file")"
      if grep -Eq 'release_install_selected_host_(packages|baseline)|complete-host-installation\.php' <<< "$active_shell"; then
        printf '%s\n' "$rel"
      fi
    done < <(find "$root/scripts" -type f \( -name '*.sh' -o -name '*.php' -o -name '*.mjs' -o -name '*.js' \) | LC_ALL=C sort)
  fi
}

gpp_validate_ci_package_consumers_and_triggers() {
  local root="${1:-.}"
  local -a discovered_consumers=()
  local -a script_consumers=()
  local line rel spec expected_count file

  while IFS= read -r line; do
    [[ -z "$line" ]] || discovered_consumers+=("$line")
  done < <(gpp_discover_installer_consumers "$root")

  # Guard against silent removal of any established consumer.
  for rel in "${GPP_BASELINE_INSTALLER_CONSUMERS[@]}"; do
    local found=0
    for line in "${discovered_consumers[@]}"; do
      if [[ "$line" == "$rel" ]]; then found=1; break; fi
    done
    if (( found == 0 )); then
      echo "Expected CI host-package consumer is missing or no longer invokes shared host installation: $rel" >&2
      return 1
    fi
  done

  for rel in "${discovered_consumers[@]}"; do
    gpp_require_fixture_consumer "$root" "$rel" 'auto' || return 1
    if [[ "$rel" == scripts/* ]]; then
      script_consumers+=("$rel")
    fi
  done

  for spec in "${GPP_BASELINE_ACTION_WORKFLOWS[@]}"; do
    rel="${spec%%:*}"
    expected_count="${spec##*:}"
    [[ -f "$root/$rel" ]] || { echo "Missing baseline shared-staging workflow: $rel" >&2; return 1; }
    gpp_require_shared_staging "$root" "$rel" "$expected_count" || return 1
  done

  # Audit EVERY workflow file at job level (including direct and indirect
  # consumers and newly added workflows) to prove same-job staging co-location,
  # unconditional execution, step ordering, and PR trigger coverage.
  if [[ -d "$root/.github/workflows" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      gpp_reject_package_network_fallback_file "$file" || return 1
      if grep -Eq 'drive\.google\.com|drive\.usercontent\.google\.com|googleapis\.com/drive' "$file"; then
        echo "$rel downloads from Google Drive outside the shared action." >&2
        return 1
      fi
      gpp_validate_workflow_job_staging "$root" "$rel" "${script_consumers[@]}" || return 1
    done < <(find "$root/.github/workflows" -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) | LC_ALL=C sort)
  fi

  GPP_DISCOVERED_CONSUMER_COUNT="${#discovered_consumers[@]}"
}

gpp_validate_ci_package_sources() {
  local root="${1:-.}"
  gpp_reject_known_invalid_package_sources "$root"
  gpp_validate_ci_package_consumers_and_triggers "$root"

  local shared="$root/scripts/release/release-lib.sh"
  for required in 'verify-wu21-package-fixtures.php' 'GPP_HOST_PACKAGE_ROOT' 'selected-runtime=' 'sha256sum -c -' "stat -c '%s'" 'release_select_host_baseline'; do
    grep -Fq -- "$required" "$shared" || { echo "Shared host installer missing $required." >&2; return 1; }
  done
  gpp_reject_package_network_fallback_file "$shared"

  local config="$root/tests/repro-evidence-lab/lab-config.json"
  [[ -f "$config" ]] || { echo "Missing WU21 lab config." >&2; return 1; }
  if grep -Eq 'drive_file_id|GOOGLE_DRIVE_PUBLIC_LINK|drive\.google\.com|drive\.usercontent\.google\.com' "$config"; then
    echo "WU21 lab config still declares Google Drive package authority." >&2
    return 1
  fi

  php "$root/tests/repro-evidence-lab/verify-wu21-package-fixtures.php" "$root/tests/fixtures/wu21-packages" --identity-only
  local qualification
  qualification="$(php -r '$m=json_decode(file_get_contents($argv[1]),true); echo empty($m["selected_packages"])?"INCOMPLETE_SELECTED_INPUTS_REQUIRED":"SELECTED_INPUTS_RECORDED_RUNTIME_NOT_PROVEN_HERE";' "$root/tests/fixtures/wu21-packages/manifest.json")"
  echo "CI_PACKAGE_SOURCE_POLICY_PASS consumers=${GPP_DISCOVERED_CONSUMER_COUNT} known_invalid_source_refs=0 direct_consumer_network_fallback=0 authority=tests/fixtures/wu21-packages/manifest.json host_qualification=$qualification"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  gpp_validate_ci_package_sources "${1:-.}"
fi
