#!/usr/bin/env bash
set -euo pipefail

gpp_reject_known_invalid_package_sources() {
  local root="${1:-.}"
  local matches
  matches="$(
    grep -RInE \
      --include='*.yml' --include='*.yaml' --include='*.sh' --include='*.php' --include='*.mjs' --include='*.js' \
      '10pDROZVyqELKzSzIiJrOyEWKjxS8r22Q|1Y90nvrxEEfVZqpmxXkQvwJfw4pvKCoPf|1wtlWBiJy4BjCKPoX18Ta5S06Tt3BZmEK' \
      "$root/.github/workflows" "$root/scripts" 2>/dev/null \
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

gpp_require_fixture_consumer() {
  local root="$1"
  local rel="$2"
  local mode="$3"
  local file="$root/$rel"

  [[ -f "$file" ]] || { echo "Missing CI package consumer: $rel" >&2; return 1; }
  local ids='gravityforms,gravityflow'
  [[ "$mode" != 'gf-only' ]] || ids='gravityforms'
  local installer=release_install_selected_host_baseline
  case "$rel" in
    scripts/release/smoke-zip.sh|.github/workflows/srwf-registration-runtime.yml|.github/workflows/srwf-journey-host-qualification.yml|.github/workflows/wu18-entry-detail-runtime.yml|.github/workflows/wu19-a4-print-runtime.yml|.github/workflows/p1c-atomic-qualification.yml|.github/workflows/wu21-repro-evidence-lab.yml)
      installer=release_install_selected_host_packages ;;
  esac
  grep -Eq "$installer .* $ids[[:space:]]*$" "$file" || {
    echo "$rel does not consume its explicit shared selected host installer." >&2; return 1;
  }
  gpp_reject_package_network_fallback_file "$file"
  if grep -Eq 'gravityforms-3\.1\.1\.1-owner-supplied-source-package\.zip|gravityflow-3\.1\.0-owner-supplied-source-package\.zip' "$file"; then
    echo "$rel still binds an obsolete Gravity package filename." >&2; return 1
  fi
  case "$rel" in
    .github/workflows/print-utility-ux.yml|.github/workflows/wu10-entry-constrained-geometry.yml|.github/workflows/wu18-entry-detail-runtime.yml|.github/workflows/wu19-a4-print-runtime.yml|.github/workflows/srwf-registration-runtime.yml|.github/workflows/wu21-repro-evidence-lab.yml)
      grep -Fq -- "- 'tests/fixtures/wu21-packages/**'" "$file" || { echo "$rel does not trigger on package selection changes." >&2; return 1; };;
  esac
}

gpp_validate_ci_package_sources() {
  local root="${1:-.}"
  gpp_reject_known_invalid_package_sources "$root"

  gpp_require_fixture_consumer "$root" '.github/workflows/print-utility-ux.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/wu10-entry-constrained-geometry.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/wu18-entry-detail-runtime.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/wu19-a4-print-runtime.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/srwf-registration-runtime.yml' 'gf-only'
  gpp_require_fixture_consumer "$root" '.github/workflows/wu21-repro-evidence-lab.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" 'scripts/release/smoke-zip.sh' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/srwf-journey-host-qualification.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/srwf-terminal-management-qualification.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/p1c-atomic-qualification.yml' 'gf-flow'
  gpp_require_fixture_consumer "$root" '.github/workflows/blocksy-free-inbox-smoke.yml' 'gf-flow'
  local shared="$root/scripts/release/release-lib.sh"
  for required in 'verify-wu21-package-fixtures.php' 'GPP_HOST_PACKAGE_ROOT' 'selected-runtime=' 'sha256sum -c -' "stat -c '%s'" 'release_select_host_baseline'; do
    grep -Fq -- "$required" "$shared" || { echo "Shared host installer missing $required." >&2; return 1; }
  done
  gpp_reject_package_network_fallback_file "$shared"

  grep -Fq -- "- 'tests/fixtures/wu21-packages/**'" "$root/.github/workflows/release.yml" || {
    echo ".github/workflows/release.yml does not trigger release smoke on package-fixture changes." >&2
    return 1
  }

  local config="$root/tests/repro-evidence-lab/lab-config.json"
  [[ -f "$config" ]] || { echo "Missing WU21 lab config." >&2; return 1; }
  if grep -Eq 'drive_file_id|GOOGLE_DRIVE_PUBLIC_LINK|drive\.google\.com|drive\.usercontent\.google\.com' "$config"; then
    echo "WU21 lab config still declares Google Drive package authority." >&2
    return 1
  fi
  [[ "$(grep -Fc '"acquisition": "QUARANTINED_METADATA_ONLY"' "$config")" -eq 2 ]] || {
    echo "WU21 lab config does not truthfully record the quarantined Gravity package availability." >&2
    return 1
  }

  php "$root/tests/repro-evidence-lab/verify-wu21-package-fixtures.php" "$root/tests/fixtures/wu21-packages" --identity-only
  echo "CI_PACKAGE_SOURCE_POLICY_PASS consumers=11 known_invalid_source_refs=0 direct_consumer_network_fallback=0 authority=tests/fixtures/wu21-packages/manifest.json host_qualification=INCOMPLETE_SELECTED_INPUTS_REQUIRED"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  gpp_validate_ci_package_sources "${1:-.}"
fi
