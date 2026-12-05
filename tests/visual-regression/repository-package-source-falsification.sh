#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

source scripts/validate-ci-package-sources.sh

gpp_validate_ci_package_sources "$root"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/.github/workflows" "$tmp/scripts"

cat > "$tmp/.github/workflows/bad.yml" <<'YAML'
steps:
  - run: curl -L -o "$GF_ZIP" "https://drive.usercontent.google.com/download?id=forbidden"
YAML
if gpp_reject_unmediated_drive_package_sources "$tmp" >/dev/null 2>&1; then
  echo "Injected unmediated Drive acquisition unexpectedly passed guardrail." >&2
  exit 1
fi

cat > "$tmp/scripts/network-fallback.sh" <<'SH'
curl -L --fail -o "$FLOW_ZIP" "https://example.invalid/gravityflow.zip"
SH
if gpp_reject_package_network_fallback_file "$tmp/scripts/network-fallback.sh" >/dev/null 2>&1; then
  echo "Injected network package fallback unexpectedly passed consumer policy." >&2
  exit 1
fi

# Verify the selected GF-only caller cannot silently consume Flow, omit its
# runtime witness, omit explicit intent, or stop triggering on helper changes.
rel='.github/workflows/srwf-registration-runtime.yml'
for mutation in missing-capture wrong-subset missing-intent missing-helper-trigger; do
  cp "$root/$rel" "$tmp/$rel"
  case "$mutation" in
    missing-capture) sed -i '/selected-consumer-packages.sh capture /d' "$tmp/$rel";;
    wrong-subset) sed -i '/selected-consumer-packages.sh install /s/gravityforms$/gravityforms gravityflow/' "$tmp/$rel";;
    missing-intent) sed -i '/WU21_PACKAGE_INTENT: baseline/d' "$tmp/$rel";;
    missing-helper-trigger) sed -i "\|^      - 'tests/repro-evidence-lab/selected-consumer-packages.sh'|d" "$tmp/$rel";;
  esac
  if gpp_require_selected_consumer "$tmp" "$rel" gf-only >/dev/null 2>&1; then
    echo "Selected consumer mutation unexpectedly passed: $mutation" >&2
    exit 1
  fi
done
echo "REPOSITORY_PACKAGE_SOURCE_FALSIFICATION_PASS unmediated_drive_injection_rejected=true network_fallback_rejected=true selected_caller_negative_controls=4 migrated_consumers_verified=true"
