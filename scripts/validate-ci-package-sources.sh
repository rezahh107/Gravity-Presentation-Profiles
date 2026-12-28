#!/usr/bin/env bash
set -euo pipefail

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
  [[ "$count" == "$expected" ]] || { echo "$rel must stage host packages through the shared action $expected time(s), found $count." >&2; return 1; }
  if grep -Eq 'drive\.google\.com|drive\.usercontent\.google\.com|googleapis\.com/drive' "$file"; then
    echo "$rel downloads from Google Drive outside the shared action." >&2; return 1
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
  grep -Eq "release_install_selected_host_packages .* $ids[[:space:]]*$" "$file" || {
    echo "$rel does not consume its explicit shared selected host installer." >&2; return 1;
  }
  if grep -Fq 'release_install_selected_host_baseline' "$file"; then
    echo "$rel still binds a fixed minimum-version baseline host installer." >&2; return 1
  fi
  gpp_reject_package_network_fallback_file "$file"
  if grep -Eq 'gravityforms-3\.1\.1\.1-owner-supplied-source-package\.zip|gravityflow-3\.1\.0-owner-supplied-source-package\.zip' "$file"; then
    echo "$rel still binds an obsolete Gravity package filename." >&2; return 1
  fi
  [[ "$rel" == scripts/* ]] || gpp_require_shared_staging "$root" "$rel" 1 || return 1
  grep -Fq 'tests/repro-evidence-lab/complete-host-installation.php' "$file" || {
    echo "$rel does not complete the host installation wizard." >&2; return 1;
  }
  if [[ "$rel" == .github/workflows/* ]]; then
    grep -Fq -- "- 'tests/fixtures/wu21-packages/**'" "$file" || { echo "$rel does not trigger on package selection changes." >&2; return 1; }
  fi
  case "$rel" in
    .github/workflows/print-utility-ux.yml|.github/workflows/wu10-entry-constrained-geometry.yml|.github/workflows/srwf-terminal-management-qualification.yml|.github/workflows/blocksy-free-inbox-smoke.yml)
      local dep
      for dep in \
        '.github/actions/stage-host-packages/**' \
        'scripts/ci/stage-host-packages.mjs' \
        'scripts/release/release-lib.sh' \
        'release/compatibility.json' \
        'tests/repro-evidence-lab/verify-wu21-package-fixtures.php' \
        'tests/repro-evidence-lab/complete-host-installation.php'; do
        grep -Fq -- "- '$dep'" "$file" || { echo "$rel does not trigger on shared host staging dependency: $dep" >&2; return 1; }
      done ;;
  esac
  if [[ "$rel" == '.github/workflows/blocksy-free-inbox-smoke.yml' ]]; then
    grep -Fq 'name: blocksy-free-inbox-smoke-${{ github.run_id }}-${{ github.run_attempt }}' "$file" || {
      echo "$rel does not scope its uploaded artifact name to run_id and run_attempt." >&2; return 1;
    }
  fi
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
  gpp_require_shared_staging "$root" '.github/workflows/release.yml' 2
  gpp_require_shared_staging "$root" '.github/workflows/release-recovery.yml' 1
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

  php "$root/tests/repro-evidence-lab/verify-wu21-package-fixtures.php" "$root/tests/fixtures/wu21-packages" --identity-only
  local qualification
  qualification="$(php -r '$m=json_decode(file_get_contents($argv[1]),true); echo empty($m["selected_packages"])?"INCOMPLETE_SELECTED_INPUTS_REQUIRED":"SELECTED_INPUTS_RECORDED_RUNTIME_NOT_PROVEN_HERE";' "$root/tests/fixtures/wu21-packages/manifest.json")"
  echo "CI_PACKAGE_SOURCE_POLICY_PASS consumers=11 known_invalid_source_refs=0 direct_consumer_network_fallback=0 authority=tests/fixtures/wu21-packages/manifest.json host_qualification=$qualification"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  gpp_validate_ci_package_sources "${1:-.}"
fi
