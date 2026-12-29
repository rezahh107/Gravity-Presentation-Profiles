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

# Private storage is an approved source, but only through the one shared action:
# it admits by recorded identity and keeps the credential out of every consumer.
gpp_require_shared_staging() {
  local root="$1" rel="$2" expected="$3" file="$1/$2" count
  count="$(grep -Fc 'uses: ./.github/actions/stage-host-packages' "$file" || true)"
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

# Emits non-dispatch-only job lines from a workflow so manual-only recovery jobs
# (`if: github.event_name == 'workflow_dispatch'`) do not force bogus PR paths.
gpp_extract_pr_reachable_workflow_jobs() {
  local file="$1"
  awk '
    /^jobs:/ { in_jobs=1; next }
    in_jobs && /^[^ #]/ { in_jobs=0 }
    !in_jobs { next }
    /^  [A-Za-z0-9_-]+:/ {
      if (job != "" && !dispatch_only) printf "%s", buf
      job=$0; buf=$0 "\n"; dispatch_only=0; next
    }
    {
      buf = buf $0 "\n"
      if ($0 ~ /^    if:[[:space:]]*\$\{\{?[[:space:]]*github\.event_name[[:space:]]*==[[:space:]]*[\047"]workflow_dispatch[\047"][[:space:]]*\}?\}?[[:space:]]*$/ ||
          $0 ~ /^    if:[[:space:]]*github\.event_name[[:space:]]*==[[:space:]]*[\047"]workflow_dispatch[\047"][[:space:]]*$/) {
        dispatch_only=1
      }
    }
    END {
      if (job != "" && !dispatch_only) printf "%s", buf
    }
  ' "$file"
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
  grep -Eq "release_install_selected_host_packages .* $ids[[:space:]]*$" "$file" || {
    echo "$rel does not consume its explicit shared selected host installer ($ids)." >&2
    return 1
  }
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
  grep -Fq 'tests/repro-evidence-lab/complete-host-installation.php' "$file" || {
    echo "$rel does not complete the host installation wizard." >&2
    return 1
  }
  if [[ "$rel" == .github/workflows/* ]]; then
    gpp_require_workflow_pr_trigger_coverage "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" || return 1
  fi
  if [[ "$rel" == '.github/workflows/blocksy-free-inbox-smoke.yml' ]]; then
    grep -Fq 'name: blocksy-free-inbox-smoke-${{ github.run_id }}-${{ github.run_attempt }}' "$file" || {
      echo "$rel does not scope its uploaded artifact name to run_id and run_attempt." >&2
      return 1
    }
  fi
}

gpp_discover_installer_consumers() {
  local root="$1" file rel
  if [[ -d "$root/.github/workflows" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      if grep -Eq 'release_install_selected_host_(packages|baseline)|eval-file [^#]*complete-host-installation\.php' "$file"; then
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
      if grep -Eq 'release_install_selected_host_(packages|baseline)|complete-host-installation\.php' "$file"; then
        printf '%s\n' "$rel"
      fi
    done < <(find "$root/scripts" -type f \( -name '*.sh' -o -name '*.php' -o -name '*.mjs' -o -name '*.js' \) | LC_ALL=C sort)
  fi
}

gpp_validate_ci_package_consumers_and_triggers() {
  local root="${1:-.}"
  local -a discovered_consumers=()
  local -a script_consumers=()
  local line rel spec expected_count file pr_jobs script_rel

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

  # Discover every workflow using shared staging or invoking a discovered script
  # consumer in PR-reachable jobs, including newly added workflows.
  if [[ -d "$root/.github/workflows" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      gpp_reject_package_network_fallback_file "$file" || return 1
      if grep -Eq 'drive\.google\.com|drive\.usercontent\.google\.com|googleapis\.com/drive' "$file"; then
        echo "$rel downloads from Google Drive outside the shared action." >&2
        return 1
      fi

      local is_direct=0
      for line in "${discovered_consumers[@]}"; do
        if [[ "$line" == "$rel" ]]; then is_direct=1; break; fi
      done
      if (( is_direct == 1 )); then
        continue
      fi

      pr_jobs="$(gpp_extract_pr_reachable_workflow_jobs "$file")"
      local -a extra_script_targets=()
      local stages_on_pr=0
      if printf '%s\n' "$pr_jobs" | grep -Fq 'uses: ./.github/actions/stage-host-packages'; then
        stages_on_pr=1
        for script_rel in "${script_consumers[@]}"; do
          if printf '%s\n' "$pr_jobs" | grep -Eq "(^|[[:space:]\"'])(bash[[:space:]]+|\./)?${script_rel}([[:space:]\"']|$)"; then
            extra_script_targets+=("$script_rel")
          fi
        done
      fi

      if (( stages_on_pr == 1 )); then
        gpp_require_shared_staging "$root" "$rel" 'at-least-1' || return 1
        if (( ${#extra_script_targets[@]} == 0 )); then
          # Direct action user that forgot release_install_selected_host_packages:
          echo "$rel stages host packages without consuming release_install_selected_host_packages or an admitted script consumer." >&2
          return 1
        fi
        gpp_require_workflow_pr_trigger_coverage \
          "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" "${extra_script_targets[@]}" || return 1
      fi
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
