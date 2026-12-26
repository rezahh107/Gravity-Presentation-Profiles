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
  - run: curl -L -o "$GF_ZIP" "https://drive.usercontent.google.com/download?id=1wtlWBiJy4BjCKPoX18Ta5S06Tt3BZmEK"
YAML
if gpp_reject_known_invalid_package_sources "$tmp" >/dev/null 2>&1; then
  echo "Known invalid source unexpectedly passed repository-wide policy." >&2
  exit 1
fi

rm "$tmp/.github/workflows/bad.yml"
cat > "$tmp/scripts/explicit-staging-example.sh" <<'SH'
# A source reference outside a direct package consumer is not by itself a violation.
# Actual transport/admission is separate; this is never executed.
echo 'https://drive.google.com/drive/folders/explicit-authorized-source'
SH
gpp_reject_known_invalid_package_sources "$tmp"

cat > "$tmp/scripts/network-fallback.sh" <<'SH'
curl -L --fail -o "$FLOW_ZIP" "https://example.invalid/gravityflow.zip"
SH
if gpp_reject_package_network_fallback_file "$tmp/scripts/network-fallback.sh" >/dev/null 2>&1; then
  echo "Injected network package fallback unexpectedly passed consumer policy." >&2
  exit 1
fi

stage='uses: ./.github/actions/stage-host-packages'
printf '%s\n' "$stage" > "$tmp/staged.yml"
gpp_require_shared_staging "$tmp" staged.yml 1
: > "$tmp/unstaged.yml"
printf '%s\n' "$stage" 'run: curl "https://www.googleapis.com/drive/v3/files/x?alt=media"' > "$tmp/bypass.yml"
for bad in unstaged bypass; do
  if gpp_require_shared_staging "$tmp" "$bad.yml" 1 >/dev/null 2>&1; then
    echo "Host package staging bypass unexpectedly passed: $bad" >&2
    exit 1
  fi
done

echo "REPOSITORY_PACKAGE_SOURCE_FALSIFICATION_PASS known_invalid_source_rejected=true source_brand_not_forbidden=true network_fallback_rejected=true staging_bypass_rejected=true migrated_consumers_verified=true"
