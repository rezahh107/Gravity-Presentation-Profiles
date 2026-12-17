#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

source scripts/validate-committed-archives.sh

allowed=(tests/fixtures/wu21-packages/elementor-4.3.1-owner-supplied-source-package.zip)

for retired in tests/fixtures/wu21-packages/{gravityforms-3.1.1.1-owner-supplied-source-package,gravityflow-3.1.0-owner-supplied-source-package,elementor-pro-4.3.0-owner-supplied-modified-package}.zip; do
  if gpp_validate_archive_paths "$retired" >/dev/null 2>&1; then
    echo "Retired archive exception unexpectedly accepted: $retired" >&2
    exit 1
  fi
done

gpp_validate_archive_paths "${allowed[@]}"

if gpp_validate_archive_paths "${allowed[@]}" gravity-presentation-profiles-release.zip >/dev/null 2>&1; then
  echo "Unrelated release archive unexpectedly passed the committed-archive guard." >&2
  exit 1
fi

echo "ARCHIVE_POLICY_FALSIFICATION_PASS remaining_fixture_allowed=true retired_exceptions_rejected=true unrelated_release_zip_rejected=true"
