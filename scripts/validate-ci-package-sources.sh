#!/usr/bin/env bash
set -euo pipefail

gpp_reject_unmediated_drive_package_sources() {
  local root="${1:-.}"
  local matches
  matches="$(
    grep -RInE \
      --include='*.yml' --include='*.yaml' --include='*.sh' --include='*.php' --include='*.mjs' --include='*.js' \
      'drive\.usercontent\.google\.com|drive\.google\.com|10pDROZVyqELKzSzIiJrOyEWKjxS8r22Q|1Y90nvrxEEfVZqpmxXkQvwJfw4pvKCoPf' \
      "$root/.github/workflows" "$root/scripts" 2>/dev/null \
      | grep -vF "$root/scripts/validate-ci-package-sources.sh:" \
      || true
  )"
  if [[ -n "$matches" ]]; then
    echo "Unmediated Drive package acquisition bypasses selected-package verification:" >&2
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
  grep -Fq 'tests/fixtures/wu21-packages' "$file" || { echo "$rel does not bind repository package fixtures." >&2; return 1; }
  grep -Fq 'verify-wu21-package-fixtures.php' "$file" || { echo "$rel does not execute the repository package verifier." >&2; return 1; }
  gpp_reject_package_network_fallback_file "$file"

  if [[ "$rel" == .github/workflows/* ]]; then
    grep -Fq -- "- 'tests/fixtures/wu21-packages/**'" "$file" || { echo "$rel does not trigger on package-fixture changes." >&2; return 1; }
  fi

  if [[ "$mode" == "selected-gf-flow" ]]; then
    grep -Fq 'selected-package.php acquire "$GITHUB_WORKSPACE" gravityforms' "$file" || { echo "$rel bypasses selected GF acquisition." >&2; return 1; }
    grep -Fq 'selected-package.php acquire "$GITHUB_WORKSPACE" gravityflow' "$file" || { echo "$rel bypasses selected Flow acquisition." >&2; return 1; }
    return 0
  elif [[ "$mode" == "manifest-gf-flow" ]]; then
    grep -Fq 'manifest_value gravityforms filename' "$file" || { echo "$rel does not resolve Gravity Forms from the repository manifest." >&2; return 1; }
    grep -Fq 'manifest_value gravityflow filename' "$file" || { echo "$rel does not resolve Gravity Flow from the repository manifest." >&2; return 1; }
  else
    grep -Fq 'gravityforms-3.1.1.1-owner-supplied-source-package.zip' "$file" || { echo "$rel does not consume the admitted Gravity Forms fixture." >&2; return 1; }
    if [[ "$mode" == "gf-flow" ]]; then
      grep -Fq 'gravityflow-3.1.0-owner-supplied-source-package.zip' "$file" || { echo "$rel does not consume the admitted Gravity Flow fixture." >&2; return 1; }
    fi
  fi
  grep -Fq 'sha256sum -c -' "$file" || { echo "$rel does not preserve SHA-256 verification." >&2; return 1; }
  grep -Fq "stat -c '%s'" "$file" || { echo "$rel does not preserve exact-size verification." >&2; return 1; }
}

# Selected consumers admit either verified source kind. Their required subset
# and deliberate baseline selection are independent of historical repository files.
gpp_require_selected_consumer() {
  local root="$1" rel="$2" mode="$3"
  local file="$root/$rel" arguments
  [[ -f "$file" ]] || { echo "Missing selected consumer: $rel" >&2; return 1; }
  case "$mode" in
    gf-only)
      arguments='"$GITHUB_WORKSPACE" "$SRWF_WP_PATH" "$SRWF_WP_CLI" "$SRWF_PACKAGE_DIR" "$SRWF_ARTIFACT_DIR" gravityforms';;
    gf-flow)
      arguments='"$GITHUB_WORKSPACE" "$WU21_WP_PATH" "$WU21_WP_CLI" "$WU21_PACKAGE_DIR" "$WU21_ARTIFACT_DIR" gravityforms gravityflow';;
    *) return 1;;
  esac
  grep -Fq 'WU21_PACKAGE_INTENT: baseline' "$file" || { echo "$rel lacks deliberate baseline intent." >&2; return 1; }
  local operation dependency
  for operation in install capture; do
    grep -Fxq "          bash tests/repro-evidence-lab/selected-consumer-packages.sh $operation $arguments" "$file" || { echo "$rel lacks exact selected $operation subset." >&2; return 1; }
  done
  for dependency in 'tests/fixtures/wu21-packages/**' 'tests/repro-evidence-lab/lab-config.json' 'tests/repro-evidence-lab/selected-package.php' 'tests/repro-evidence-lab/verify-selected-install.py' 'tests/repro-evidence-lab/selected-consumer-packages.sh' 'tests/repro-evidence-lab/capture-selected-consumer-runtime.php'; do
    grep -Fq -- "- '$dependency'" "$file" || { echo "$rel lacks selected input trigger: $dependency" >&2; return 1; }
  done
  if grep -Eq 'verify-wu21-package-fixtures\.php|owner-supplied-source-package\.zip|PACKAGE_FIXTURE_DIR:' "$file"; then
    echo "$rel retains legacy repository-only acquisition." >&2
    return 1
  fi
  gpp_reject_package_network_fallback_file "$file"
}

# Inventory of known non-migrated/hybrid paths; not a claim of policy conformance.
gpp_inventory_remaining_consumer() {
  local root="$1" rel="$2" mode="$3"
  local file="$root/$rel"
  [[ -f "$file" ]] || { echo "Missing remaining consumer: $rel" >&2; return 1; }
  grep -Fq 'verify-wu21-package-fixtures.php' "$file" || return 1
  grep -Fq 'gravityforms-3.1.1.1-owner-supplied-source-package.zip' "$file" || return 1
  grep -Fq 'gravityflow-3.1.0-owner-supplied-source-package.zip' "$file" || return 1
  if [[ "$mode" == hybrid ]]; then
    grep -Fq 'pr191-atomic-selected-prepare.sh' "$file" || return 1
  fi
  gpp_reject_package_network_fallback_file "$file"
}

gpp_validate_ci_package_sources() {
  local root="${1:-.}"
  gpp_reject_unmediated_drive_package_sources "$root"

  gpp_require_selected_consumer "$root" '.github/workflows/print-utility-ux.yml' 'gf-flow'
  gpp_require_selected_consumer "$root" '.github/workflows/wu10-entry-constrained-geometry.yml' 'gf-flow'
  gpp_require_selected_consumer "$root" '.github/workflows/wu18-entry-detail-runtime.yml' 'gf-flow'
  gpp_require_selected_consumer "$root" '.github/workflows/wu19-a4-print-runtime.yml' 'gf-flow'
  gpp_require_selected_consumer "$root" '.github/workflows/srwf-registration-runtime.yml' 'gf-only'
  gpp_require_fixture_consumer "$root" '.github/workflows/wu21-repro-evidence-lab.yml' 'selected-gf-flow'
  local smoke="$root/scripts/release/smoke-zip.sh"
  grep -Fxq 'export WU21_PACKAGE_INTENT=baseline' "$smoke" || return 1
  local operation
  for operation in install capture; do
    grep -Fxq 'GPP_SELECTED_CONSUMER_CONTEXT=release-smoke bash "$ROOT/tests/repro-evidence-lab/selected-consumer-packages.sh" '"$operation"' "$ROOT" "$WP_PATH" "$WPCLI" "$WORK/packages" "$SMOKE_EVIDENCE" gravityforms gravityflow' "$smoke" || return 1
  done
  grep -Fq 'write-smoke-package-binding.php' "$smoke" || return 1
  if grep -Eq 'verify-wu21-package-fixtures\.php|manifest_value|owner-supplied-source-package\.zip' "$smoke"; then
    echo 'Release smoke retains historical repository-only acquisition' >&2; return 1
  fi
  gpp_reject_package_network_fallback_file "$smoke"
  gpp_require_selected_consumer "$root" '.github/workflows/srwf-terminal-management-qualification.yml' 'gf-flow'
  gpp_require_selected_consumer "$root" '.github/workflows/srwf-journey-host-qualification.yml' 'gf-flow'
  gpp_inventory_remaining_consumer "$root" '.github/workflows/p1c-atomic-qualification.yml' hybrid
  gpp_require_selected_consumer "$root" '.github/workflows/blocksy-free-inbox-smoke.yml' 'gf-flow'

  grep -Fq -- "- 'tests/fixtures/wu21-packages/**'" "$root/.github/workflows/release.yml" || {
    echo ".github/workflows/release.yml does not trigger release smoke on package-fixture changes." >&2
    return 1
  }

  local config="$root/tests/repro-evidence-lab/lab-config.json"
  [[ -f "$config" ]] || { echo "Missing WU21 lab config." >&2; return 1; }
  WU21_PACKAGE_INTENT=baseline php "$root/tests/repro-evidence-lab/selected-package.php" version "$root" gravityforms unused >/dev/null
  WU21_PACKAGE_INTENT=baseline php "$root/tests/repro-evidence-lab/selected-package.php" version "$root" gravityflow unused >/dev/null
  php "$root/tests/visual-regression/selected-package-acquisition-falsification.php"
  python3 "$root/tests/visual-regression/selected-consumer-packages-falsification.py"
  # Actual callers verify their own required bytes. Do not require all unused
  # historical archives merely to validate the source policy.
  echo "CI_PACKAGE_SOURCE_PARTIAL_MIGRATION_PASS direct_consumers=11 selected_gravity_consumers=10 hybrid_consumers=1 legacy_consumers=0 indirect_release_recovery=2 blocksy_package_trigger=PRESENT migration=INCOMPLETE"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  gpp_validate_ci_package_sources "${1:-.}"
fi
