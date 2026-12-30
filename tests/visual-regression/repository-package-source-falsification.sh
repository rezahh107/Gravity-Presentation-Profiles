#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

source scripts/validate-ci-package-sources.sh

if command -v php >/dev/null 2>&1; then
  gpp_validate_ci_package_sources "$root"
else
  gpp_reject_known_invalid_package_sources "$root"
  gpp_validate_ci_package_consumers_and_triggers "$root"
fi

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

# Repository-derived discovery falsifications on a full isolated mirror of .github & scripts:
mirror="$tmp/repo-mirror"
mkdir -p "$mirror/.github/workflows" "$mirror/scripts/release"
cp -R "$root/.github/workflows/." "$mirror/.github/workflows/"
cp "$root/scripts/release/smoke-zip.sh" "$mirror/scripts/release/smoke-zip.sh"

# Baseline mirror must pass with 11 discovered installer consumers.
gpp_validate_ci_package_consumers_and_triggers "$mirror"
[[ "$GPP_DISCOVERED_CONSUMER_COUNT" == "11" ]] || {
  echo "Expected 11 discovered consumers in baseline mirror, got $GPP_DISCOVERED_CONSUMER_COUNT" >&2
  exit 1
}

# Negative 1: A newly added workflow consumer omitting shared staging trigger paths must be caught automatically.
cat > "$mirror/.github/workflows/unlisted-new-consumer.yml" <<'YAML'
name: Unlisted New Consumer
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/unlisted-new-consumer.yml'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Unlisted new consumer missing shared staging triggers unexpectedly passed." >&2
  exit 1
fi

# Negative 2: Comment-only trigger spoofing must still be rejected.
cat > "$mirror/.github/workflows/unlisted-new-consumer.yml" <<'YAML'
name: Comment Spoofed Consumer
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/unlisted-new-consumer.yml'
      # - '.github/actions/stage-host-packages/**'
      # - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Comment-spoofed trigger coverage unexpectedly passed." >&2
  exit 1
fi

# Positive dynamic discovery: Once all 7 shared dependencies are covered, the new consumer is discovered (consumers=12) with zero hardcoded list edit.
cat > "$mirror/.github/workflows/unlisted-new-consumer.yml" <<'YAML'
name: Valid Dynamically Discovered Consumer
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/unlisted-new-consumer.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
gpp_validate_ci_package_consumers_and_triggers "$mirror"
[[ "$GPP_DISCOVERED_CONSUMER_COUNT" == "12" ]] || {
  echo "Expected 12 discovered consumers with valid new consumer, got $GPP_DISCOVERED_CONSUMER_COUNT" >&2
  exit 1
}
rm "$mirror/.github/workflows/unlisted-new-consumer.yml"

# Negative 3: Indirect workflow consumer (release.yml -> smoke-zip.sh) losing .github/actions/stage-host-packages/** must fail.
grep -v "stage-host-packages/\*\*" "$root/.github/workflows/release.yml" > "$mirror/.github/workflows/release.yml"
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Indirect release.yml consumer missing action trigger unexpectedly passed." >&2
  exit 1
fi
cp "$root/.github/workflows/release.yml" "$mirror/.github/workflows/release.yml"

# Negative 4: Silent removal of an established baseline consumer must fail.
rm "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Removed baseline consumer unexpectedly passed." >&2
  exit 1
fi
cp "$root/.github/workflows/wu18-entry-detail-runtime.yml" "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"

# Negative 5 (F-19 exact scenario): PR job runs installer without staging while a separate
# workflow_dispatch-only job holds the sole uses: ./.github/actions/stage-host-packages step.
cat > "$mirror/.github/workflows/split-job-bypass.yml" <<'YAML'
name: Split Job Dispatch Decoy
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/split-job-bypass.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
  workflow_dispatch:
jobs:
  pr_unstaged_installer:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
  manual_decoy_staging:
    if: github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "F-19 bypass (installer in PR job, staging in dispatch-only job) unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/split-job-bypass.yml"

# Negative 6: Staging in PR Job 1 while installer runs in separate PR Job 2 (different VM) must fail.
cat > "$mirror/.github/workflows/split-pr-jobs.yml" <<'YAML'
name: Split Across Two PR Jobs
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/split-pr-jobs.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  stage_only:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
  install_only:
    needs: [stage_only]
    runs-on: ubuntu-24.04
    steps:
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Split staging and installation across two PR jobs unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/split-pr-jobs.yml"

# Negative 7: Reversed step order (installer before stage-host-packages in the same job) must fail.
cat > "$mirror/.github/workflows/reversed-order.yml" <<'YAML'
name: Reversed Step Order
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/reversed-order.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
      - uses: ./.github/actions/stage-host-packages
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Reversed step order (install before stage) unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/reversed-order.yml"

# Negative 8: Step-level conditional if: on staging step in the same job must fail.
cat > "$mirror/.github/workflows/conditional-stage-step.yml" <<'YAML'
name: Conditional Stage Step
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/conditional-stage-step.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - name: Conditionally skip staging
        if: github.event_name == 'workflow_dispatch'
        uses: ./.github/actions/stage-host-packages
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Conditional step-level staging bypass unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/conditional-stage-step.yml"

# Negative 9: Established direct PR qualification job gated behind job-level workflow_dispatch must fail.
awk '
  /^  entry-detail-runtime:/ { print; print "    if: github.event_name == \047workflow_dispatch\047"; next }
  { print }
' "$root/.github/workflows/wu18-entry-detail-runtime.yml" > "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Direct PR consumer gated behind workflow_dispatch unexpectedly passed." >&2
  exit 1
fi
cp "$root/.github/workflows/wu18-entry-detail-runtime.yml" "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"

# Negative 10 (R-3a): Direct PR qualification job gated behind any non-PR if: condition (e.g. != 'pull_request') must fail.
awk '
  /^  entry-detail-runtime:/ { print; print "    if: github.event_name != \047pull_request\047"; next }
  { print }
' "$root/.github/workflows/wu18-entry-detail-runtime.yml" > "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Direct PR consumer gated behind non-PR if: condition unexpectedly passed." >&2
  exit 1
fi
cp "$root/.github/workflows/wu18-entry-detail-runtime.yml" "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"

# Negative 11 (R-3b): Step-level if: on the installer step (while staging is unconditional) must fail.
cat > "$mirror/.github/workflows/conditional-install-step.yml" <<'YAML'
name: Conditional Installer Step
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/conditional-install-step.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - name: Conditionally skip installer
        if: github.event_name == 'workflow_dispatch'
        run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Conditional step-level installer bypass unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/conditional-install-step.yml"

# Negative 12 (R-3c): Same-job package-ID mismatch (stages gravityforms only, installs gravityforms,gravityflow) must fail.
cat > "$mirror/.github/workflows/package-id-mismatch.yml" <<'YAML'
name: Package ID Mismatch
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/package-id-mismatch.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
        with:
          packages: gravityforms
      - run: |
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Same-job staged vs installed package-ID mismatch unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/package-id-mismatch.yml"

# Negative 13 (F-19/R-4 Case A): Heredoc-hollowed baseline direct consumer (zero real staging/install steps) must fail.
cat > "$mirror/.github/workflows/wu18-entry-detail-runtime.yml" <<'YAML'
name: Heredoc Hollowed WU18
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/wu18-entry-detail-runtime.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  entry-detail-runtime:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          cat > /tmp/fake.txt <<'EOF'
          uses: ./.github/actions/stage-host-packages
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "F-19/R-4 heredoc-hollowed baseline consumer unexpectedly passed." >&2
  exit 1
fi
cp "$root/.github/workflows/wu18-entry-detail-runtime.yml" "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"

# Negative 14 (F-19/R-4): Comment-spoofed indirect consumer workflow (release.yml) must fail.
sed -E \
  -e 's|^([[:space:]]*)(uses: \./\.github/actions/stage-host-packages)|\1# \2|' \
  -e 's|^([[:space:]]*)(bash scripts/release/smoke-zip\.sh)|\1# \2|' \
  "$root/.github/workflows/release.yml" > "$mirror/.github/workflows/release.yml"
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "F-19/R-4 comment-spoofed release.yml unexpectedly passed." >&2
  exit 1
fi
cp "$root/.github/workflows/release.yml" "$mirror/.github/workflows/release.yml"

# Negative 15 (F-19/R-4): Shell heredoc (bash <<'EOF') and inline comment heredoc decoy (true # <<'EOF') must fail.
cat > "$mirror/.github/workflows/shell-heredoc-bypass.yml" <<'YAML'
name: Shell Heredoc Bypass
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/shell-heredoc-bypass.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          bash <<'EOF'
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "F-19/R-4 bash heredoc unstaged installer unexpectedly passed." >&2
  exit 1
fi
cat > "$mirror/.github/workflows/shell-heredoc-bypass.yml" <<'YAML'
name: Inline Comment Heredoc Decoy
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/shell-heredoc-bypass.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          true # <<'EOF'
          echo 'uses: ./.github/actions/stage-host-packages'
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "F-19/R-4 inline comment heredoc decoy unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/shell-heredoc-bypass.yml"

# Negative 16 (F-19/R-5 exact reproduction): Real stage-host-packages step paired with passive
# tee /tmp/notes <<'EOF' heredoc containing installer & wizard must fail closed.
cat > "$mirror/.github/workflows/tee-heredoc-spoof.yml" <<'YAML'
name: Tee Heredoc Spoof
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/tee-heredoc-spoof.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
          tee /tmp/notes <<'EOF'
          release_install_selected_host_packages "$GITHUB_WORKSPACE" "$WU21_PACKAGE_DIR" "$WU21_WP_PATH/wp-content/plugins" gravityforms,gravityflow
          php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "F-19/R-5 tee heredoc spoof unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/tee-heredoc-spoof.yml"

# Negative 17 (F-19/R-5 general heredoc variants): redirect-after-heredoc, colon no-op <<-\\EOF,
# and tee heredoc containing an indirect consumer script must all fail closed.
for variant in redirect-after colon-tab-backslash tee-indirect; do
  case "$variant" in
    redirect-after)
      body="          cat <<'EOF' > /tmp/notes
          release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF"
      ;;
    colon-tab-backslash)
      tab="$(printf '\t')"
      body="          : <<-\\EOF
          ${tab}release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          ${tab}php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          ${tab}EOF"
      ;;
    tee-indirect)
      body="          tee /tmp/smoke.txt <<'EOF' >/dev/null
          bash scripts/release/smoke-zip.sh . \"\$ZIP\" /tmp/wp
          EOF"
      ;;
  esac
  cat > "$mirror/.github/workflows/general-heredoc-spoof.yml" <<YAML
name: General Heredoc Spoof ($variant)
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/general-heredoc-spoof.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  qualify:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
$body
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "F-19/R-5 general heredoc variant ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/general-heredoc-spoof.yml"

# Control 18 (pipefail / SIGPIPE regression): A script consumer whose stripped output exceeds
# Linux glibc stdio (4 KB) and pipe (64 KB) buffers (> 130 KB) with early installer matches must
# still be discovered cleanly under set -euo pipefail (no early-close SIGPIPE 141 drop).
{
  printf '#!/usr/bin/env bash\n'
  printf 'release_install_selected_host_packages "$ROOT" "$WORK" "$WP_PATH/wp-content/plugins" gravityforms,gravityflow\n'
  printf 'php "$WPCLI" --path="$WP_PATH" eval-file "$ROOT/tests/repro-evidence-lab/complete-host-installation.php"\n'
  for _ in $(seq 1 1600); do
    printf 'echo "pipefail-buffer-padding-line-0123456789abcdefghijklmnopqrstuvwxyz0123456789"\n'
  done
} > "$mirror/scripts/release/large-pipefail-consumer.sh"
gpp_validate_ci_package_consumers_and_triggers "$mirror"
[[ "$GPP_DISCOVERED_CONSUMER_COUNT" == "12" ]] || {
  echo "Expected 12 discovered consumers with >130KB pipefail consumer script, got $GPP_DISCOVERED_CONSUMER_COUNT" >&2
  exit 1
}
rm "$mirror/scripts/release/large-pipefail-consumer.sh"

# Controls 19a-19e (011/012 exact Bash heredoc delimiter whitespace & multi-heredoc FIFO bypasses):
tab_char="$(printf '\t')"
trail_sp=' '
for variant in leading-space trailing-space space-before-tab multi-heredoc multi-heredoc-adjacent; do
  case "$variant" in
    leading-space)
      heredoc_body="          tee /tmp/notes <<'EOF'
           EOF
          release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF"
      ;;
    trailing-space)
      heredoc_body="          tee /tmp/notes <<'EOF'
          EOF${trail_sp}
          release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF"
      ;;
    space-before-tab)
      heredoc_body="          tee /tmp/notes <<-'EOF'
           ${tab_char}EOF
          release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          EOF"
      ;;
    multi-heredoc)
      heredoc_body="          tee /tmp/notes <<'A' <<'B'
          A
          release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          B"
      ;;
    multi-heredoc-adjacent)
      heredoc_body="          tee /tmp/notes <<'A'<<'B'
          A
          release_install_selected_host_packages \"\$GITHUB_WORKSPACE\" \"\$WU21_PACKAGE_DIR\" \"\$WU21_WP_PATH/wp-content/plugins\" gravityforms,gravityflow
          php \"\$WU21_WP_CLI\" --path=\"\$WU21_WP_PATH\" eval-file tests/repro-evidence-lab/complete-host-installation.php
          B"
      ;;
  esac
  cat > "$mirror/.github/workflows/wu18-entry-detail-runtime.yml" <<YAML
name: Heredoc Boundary Bypass ($variant)
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/wu18-entry-detail-runtime.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
jobs:
  entry-detail-runtime:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
$heredoc_body
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 19 workflow heredoc bypass ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
cp "$root/.github/workflows/wu18-entry-detail-runtime.yml" "$mirror/.github/workflows/wu18-entry-detail-runtime.yml"

# Control 19e: Plain shell script consumer (smoke-zip.sh) hollowed with leading-space delimiter or multi-heredoc.
cat > "$mirror/scripts/release/smoke-zip.sh" <<'SH'
#!/usr/bin/env bash
tee /tmp/notes <<'EOF'
 EOF
release_install_selected_host_packages "$ROOT" "$WORK" "$WP_PATH/wp-content/plugins" gravityforms,gravityflow
php "$WPCLI" --path="$WP_PATH" eval-file "$ROOT/tests/repro-evidence-lab/complete-host-installation.php"
EOF
SH
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 19e shell leading-space heredoc bypass unexpectedly passed." >&2
  exit 1
fi
cat > "$mirror/scripts/release/smoke-zip.sh" <<'SH'
#!/usr/bin/env bash
tee /tmp/notes <<'A' <<'B'
A
release_install_selected_host_packages "$ROOT" "$WORK" "$WP_PATH/wp-content/plugins" gravityforms,gravityflow
php "$WPCLI" --path="$WP_PATH" eval-file "$ROOT/tests/repro-evidence-lab/complete-host-installation.php"
B
SH
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 19e shell multi-heredoc bypass unexpectedly passed." >&2
  exit 1
fi
cp "$root/scripts/release/smoke-zip.sh" "$mirror/scripts/release/smoke-zip.sh"

# Control 20a (ANSI-C $'EOF' heredoc delimiter desync — exact reported bypass):
cat > "$mirror/.github/workflows/ansic-heredoc-bypass.yml" <<'YAML'
name: ANSI-C Heredoc Bypass
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          cat <<$'EOF'
          some content
          EOF
          bash scripts/release/smoke-zip.sh . "$ZIP" /tmp/wp
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 20a ANSI-C heredoc unstaged indirect consumer unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/ansic-heredoc-bypass.yml"

# Control 20b (ANSI-C / locale / hex / octal / escaped-quote / empty-quoted delimiter variants):
for variant in locale hex oct escaped-sq escaped-bs empty-quoted; do
  case "$variant" in
    locale)
      open_line="          cat <<\$\"EOF\""
      close_line="          EOF"
      ;;
    hex)
      open_line="          cat <<\$'E\\x4fF'"
      close_line="          EOF"
      ;;
    oct)
      open_line="          cat <<\$'E\\117F'"
      close_line="          EOF"
      ;;
    escaped-sq)
      open_line="          cat <<\$'E\\'F'"
      close_line="          E'F"
      ;;
    escaped-bs)
      open_line="          cat <<\$'E\\\\F'"
      close_line="          E\\F"
      ;;
    empty-quoted)
      open_line="          cat <<''"
      close_line=""
      ;;
  esac
  cat > "$mirror/.github/workflows/delim-variant-bypass.yml" <<YAML
name: Delimiter Variant Bypass ($variant)
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
$open_line
          some content
$close_line
          bash scripts/release/smoke-zip.sh . "\$ZIP" /tmp/wp
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 20b delimiter variant ($variant) unstaged indirect consumer unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/delim-variant-bypass.yml"

# Control 20c (Fail-closed unclosed & unrecognized heredoc delimiters):
cat > "$mirror/.github/workflows/unclosed-heredoc.yml" <<'YAML'
name: Unclosed Heredoc
on:
  pull_request:
    branches: [main]
jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          cat <<'NEVER_CLOSED'
          harmless text
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 20c unclosed workflow heredoc unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/unclosed-heredoc.yml"

cat > "$mirror/.github/workflows/unsupported-escape-heredoc.yml" <<'YAML'
name: Unsupported ANSI-C Escape Heredoc
on:
  pull_request:
    branches: [main]
jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          cat <<$'E\u004fF'
          harmless text
          EOF
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 20c unsupported ANSI-C escape heredoc unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/unsupported-escape-heredoc.yml"

cat > "$mirror/scripts/release/unclosed-heredoc.sh" <<'SH'
#!/usr/bin/env bash
cat <<'NEVER_CLOSED'
harmless text
SH
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 20c unclosed shell-script heredoc unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/scripts/release/unclosed-heredoc.sh"

# Control 20d (Positive control: staged workflow with valid ANSI-C heredoc followed by smoke-zip.sh):
cat > "$mirror/.github/workflows/ansic-heredoc-staged.yml" <<'YAML'
name: ANSI-C Heredoc Staged Positive
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/ansic-heredoc-staged.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
      - 'scripts/release/smoke-zip.sh'
jobs:
  staged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
          cat <<$'EOF'
          some content
          EOF
          bash scripts/release/smoke-zip.sh . "$ZIP" /tmp/wp
YAML
gpp_validate_ci_package_consumers_and_triggers "$mirror"
rm "$mirror/.github/workflows/ansic-heredoc-staged.yml"

# Control 20e (Chained, subshell, flagged, env/quoted, and bash -c unstaged indirect consumers):
for variant in chained subshell-flagged env-quoted bash-c; do
  case "$variant" in
    chained)
      cmd_line="          true && bash scripts/release/smoke-zip.sh . \"\$ZIP\" /tmp/wp"
      ;;
    subshell-flagged)
      cmd_line="          (bash -euo pipefail scripts/release/smoke-zip.sh . \"\$ZIP\" /tmp/wp)"
      ;;
    env-quoted)
      cmd_line="          env FOO=1 /usr/bin/bash \"\$GITHUB_WORKSPACE/scripts/release/smoke-zip.sh\" . \"\$ZIP\" /tmp/wp"
      ;;
    bash-c)
      cmd_line="          bash -c \"scripts/release/smoke-zip.sh . \\\"\$ZIP\\\" /tmp/wp\""
      ;;
  esac
  cat > "$mirror/.github/workflows/indirect-invocation-bypass.yml" <<YAML
name: Indirect Invocation Bypass ($variant)
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
$cmd_line
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 20e indirect invocation bypass ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/indirect-invocation-bypass.yml"

# Control 20f (Backslash line-continuation unstaged indirect consumer):
cat > "$mirror/.github/workflows/continuation-bypass.yml" <<'YAML'
name: Continuation Bypass
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          bash \
            scripts/release/smoke-zip.sh . "$ZIP" /tmp/wp
YAML
if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
  echo "Control 20f backslash-continuation unstaged indirect consumer unexpectedly passed." >&2
  exit 1
fi
rm "$mirror/.github/workflows/continuation-bypass.yml"

# Control 21a (env -S and split-string bypasses — exact reported bypass family):
for variant in env-s-space env-s-attached env-split-eq env-is-combined; do
  case "$variant" in
    env-s-space)
      cmd_line='          env -S "bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp"'
      ;;
    env-s-attached)
      cmd_line='          env -S"bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp"'
      ;;
    env-split-eq)
      cmd_line='          env --split-string="bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp"'
      ;;
    env-is-combined)
      cmd_line='          env -iS "bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp"'
      ;;
  esac
  cat > "$mirror/.github/workflows/env-s-bypass.yml" <<YAML
name: env -S Bypass ($variant)
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
$cmd_line
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 21a env -S bypass ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/env-s-bypass.yml"

# Control 21b (Sibling opaque/wrapped/piped/cmdsub/var-indirected consumer bypass family):
for variant in eval-quoted timeout-wrap nohup-wrap stdin-redir dq-cmdsub backtick-cmdsub rcfile var-indirection cat-pipe printf-xargs test-cmdsub-exec; do
  case "$variant" in
    eval-quoted)
      cmd_line='          eval "bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp"'
      ;;
    timeout-wrap)
      cmd_line='          timeout 60 bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    nohup-wrap)
      cmd_line='          nohup bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    stdin-redir)
      cmd_line='          bash < scripts/release/smoke-zip.sh'
      ;;
    dq-cmdsub)
      cmd_line='          out="$(bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp)"'
      ;;
    backtick-cmdsub)
      cmd_line='          echo `bash scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp`'
      ;;
    rcfile)
      cmd_line='          bash --rcfile /dev/null scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    var-indirection)
      cmd_line='          s=scripts/release/smoke-zip.sh; bash "$s" . /tmp/pkg.zip /tmp/wp'
      ;;
    cat-pipe)
      cmd_line='          cat scripts/release/smoke-zip.sh | bash'
      ;;
    printf-xargs)
      cmd_line="          printf '%s\\n' scripts/release/smoke-zip.sh | xargs bash"
      ;;
    test-cmdsub-exec)
      cmd_line='          test "$(bash scripts/release/smoke-zip.sh)" = 1'
      ;;
  esac
  cat > "$mirror/.github/workflows/opaque-indirect-bypass.yml" <<YAML
name: Opaque Indirect Bypass ($variant)
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
$cmd_line
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 21b opaque indirect bypass ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/opaque-indirect-bypass.yml"

# Control 21c (Positive control: provably passive checks pass; Negative: staged opaque spoof fails):
cat > "$mirror/.github/workflows/passive-contract-check.yml" <<'YAML'
name: Passive Contract Check
on:
  pull_request:
    branches: [main]
jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          bash -n scripts/release/smoke-zip.sh
          test "$(grep -Fc 'scripts/release/smoke-zip.sh' .github/workflows/release.yml)" = '3'
YAML
gpp_validate_ci_package_consumers_and_triggers "$mirror"
rm "$mirror/.github/workflows/passive-contract-check.yml"

for variant in bash-c-echo env-s-echo; do
  case "$variant" in
    bash-c-echo)
      cmd_line='          bash -c "echo scripts/release/smoke-zip.sh"'
      ;;
    env-s-echo)
      cmd_line='          env -S "echo scripts/release/smoke-zip.sh"'
      ;;
  esac
  cat > "$mirror/.github/workflows/staged-opaque-spoof.yml" <<YAML
name: Staged Opaque Spoof ($variant)
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/staged-opaque-spoof.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
      - 'scripts/release/smoke-zip.sh'
jobs:
  spoof:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
$cmd_line
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 21c staged opaque spoof ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/staged-opaque-spoof.yml"

# Control 22a (D04-F1 equivalent path bypasses): dot-segment, double-slash, parent-segment,
# repeated ././, and $PWD-prefixed invocations must all be detected and fail closed when unstaged.
for variant in dot-segment double-slash parent-segment double-dot-slash pwd-prefix; do
  case "$variant" in
    dot-segment)
      cmd_line='          bash scripts/release/./smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    double-slash)
      cmd_line='          bash scripts/release//smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    parent-segment)
      cmd_line='          bash scripts/release/../release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    double-dot-slash)
      cmd_line='          bash ././scripts/release/smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    pwd-prefix)
      cmd_line='          bash "$PWD/scripts/release/smoke-zip.sh" . /tmp/pkg.zip /tmp/wp'
      ;;
  esac
  cat > "$mirror/.github/workflows/equivalent-path-bypass.yml" <<YAML
name: Equivalent Path Bypass ($variant)
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
$cmd_line
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 22a equivalent path bypass ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/equivalent-path-bypass.yml"

# Control 22b (D04-F1 basename-only cd and env -S with non-canonical path):
for variant in cd-basename env-s-noncanonical; do
  case "$variant" in
    cd-basename)
      cmd_line='          cd scripts/release && bash smoke-zip.sh . /tmp/pkg.zip /tmp/wp'
      ;;
    env-s-noncanonical)
      cmd_line='          env -S "bash scripts/release/./smoke-zip.sh . /tmp/pkg.zip /tmp/wp"'
      ;;
  esac
  cat > "$mirror/.github/workflows/basename-path-bypass.yml" <<YAML
name: Basename Path Bypass ($variant)
on:
  pull_request:
    branches: [main]
jobs:
  unstaged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - run: |
$cmd_line
YAML
  if gpp_validate_ci_package_consumers_and_triggers "$mirror" >/dev/null 2>&1; then
    echo "Control 22b basename/non-canonical bypass ($variant) unexpectedly passed." >&2
    exit 1
  fi
done
rm "$mirror/.github/workflows/basename-path-bypass.yml"

# Control 22c (Positive control: staged workflow using canonicalizable equivalent path passes):
cat > "$mirror/.github/workflows/equivalent-path-staged.yml" <<'YAML'
name: Equivalent Path Staged Positive
on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/equivalent-path-staged.yml'
      - '.github/actions/stage-host-packages/**'
      - 'scripts/ci/stage-host-packages.mjs'
      - 'scripts/release/release-lib.sh'
      - 'release/compatibility.json'
      - 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
      - 'tests/repro-evidence-lab/complete-host-installation.php'
      - 'tests/fixtures/wu21-packages/**'
      - 'scripts/release/smoke-zip.sh'
jobs:
  staged-indirect:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/stage-host-packages
      - run: |
          bash scripts/release/./smoke-zip.sh . "$ZIP" /tmp/wp
YAML
gpp_validate_ci_package_consumers_and_triggers "$mirror"
rm "$mirror/.github/workflows/equivalent-path-staged.yml"

echo "REPOSITORY_PACKAGE_SOURCE_FALSIFICATION_PASS known_invalid_source_rejected=true source_brand_not_forbidden=true network_fallback_rejected=true staging_bypass_rejected=true dynamic_consumer_discovery_verified=true indirect_trigger_invalidation_verified=true job_level_staging_colocation_verified=true"
