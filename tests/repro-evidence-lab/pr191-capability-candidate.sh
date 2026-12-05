#!/usr/bin/env bash
# Bounded experiment, not a change to PR191 or a canonical release run.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$root"
: "${WU21_WP_PATH:?}" "${WU21_WP_CLI:?}" "${WU21_ARTIFACT_DIR:?}"
[[ "$WU21_WP_PATH" == /tmp/wu21-wordpress && "$WU21_BASE_URL" == http://127.0.0.1:8080 && "$WU21_PACKAGE_INTENT" == exploration ]]
[[ "$(git rev-parse HEAD)" == "$GPP_WU21_REPOSITORY_SHA" ]]
head=f57b17d3ea75fe869108314c291fd09282269728
base=27db1d3fee504338b5877d38877dce24828c2f42
if ! git cat-file -e "$head^{commit}" 2>/dev/null; then git fetch --no-tags origin "$head"; fi
[[ "$(git rev-parse "$head^{commit}")" == "$head" ]]
[[ "$(git merge-base "$head" "$GPP_WU21_REPOSITORY_SHA")" == "$base" ]]
report="$WU21_ARTIFACT_DIR/pr191-capability-candidate"
mkdir "$report"
work="$(mktemp -d)"
source_dir="$work/pr191"
plugin="$WU21_WP_PATH/wp-content/plugins/gravity-presentation-profiles"
[[ -L "$plugin" && "$(readlink -f "$plugin")" == "$root" ]]
[[ -d "$root/node_modules" ]]
changed=0
cleanup() {
  rc=$?; trap - EXIT
  cd "$root" || rc=1
  if [[ "$changed" == 1 ]]; then
    if [[ -L "$plugin" && "$(readlink -f "$plugin")" == "$source_dir" ]]; then rm "$plugin" || rc=1; fi
    if [[ ! -e "$plugin" && ! -L "$plugin" ]]; then ln -s "$root" "$plugin" || rc=1; fi
    [[ -L "$plugin" && "$(readlink -f "$plugin")" == "$root" ]] || rc=1
  fi
  if [[ -L "$source_dir/node_modules" && "$(readlink -f "$source_dir/node_modules")" == "$root/node_modules" ]]; then rm "$source_dir/node_modules" || rc=1; fi
  if [[ -d "$source_dir" ]]; then git worktree remove "$source_dir" || rc=1; fi
  rmdir "$work" || rc=1
  printf 'restored_source=%s\nexit=%s\n' "$(readlink -f "$plugin")" "$rc" > "$report/restoration.txt" || rc=1
  exit "$rc"
}
trap cleanup EXIT
git worktree add --detach "$source_dir" "$head"
[[ "$(git -C "$source_dir" rev-parse HEAD^{tree})" == cac342bbc4cf867a725b011d7b2b988d2926e5e2 && -z "$(git -C "$source_dir" status --porcelain)" ]]
# Apply only a bounded experimental diff to an authentic exact checkout.
# Runtime product behavior changes only at hostModel; all other guards and tests remain.
patch="$root/tests/repro-evidence-lab/pr191-capability-candidate.patch"
git -C "$source_dir" apply --check "$patch"
git -C "$source_dir" apply "$patch"
diagnostic_patch="$root/tests/repro-evidence-lab/pr191-detail-consumer-diagnostic.patch"
git -C "$source_dir" apply --check "$diagnostic_patch"
git -C "$source_dir" apply "$diagnostic_patch"
[[ "$(git -C "$source_dir" diff --name-only)" == $'src/SRWF/GravityFlow/Inbox2Shortcode.php\ntests/repro-evidence-lab/inbox2-installed-zip-browser.mjs\ntests/repro-evidence-lab/inbox2-installed-zip-setup.php' ]]
php -l "$source_dir/src/SRWF/GravityFlow/Inbox2Shortcode.php"
php -l "$source_dir/tests/repro-evidence-lab/inbox2-installed-zip-setup.php"
git -C "$source_dir" diff --check
for helper in pr191-detail-discriminator.mjs pr191-detail-discriminator.test.mjs pr191-detail-host-probe.mjs; do
  test ! -e "$source_dir/tests/repro-evidence-lab/$helper"
  cp "$root/tests/repro-evidence-lab/$helper" "$source_dir/tests/repro-evidence-lab/$helper"
  node --check "$source_dir/tests/repro-evidence-lab/$helper"
done
test "$(git -C "$source_dir" hash-object tests/repro-evidence-lab/pr191-detail-discriminator.mjs)" = 59c46a90acdfe04e91473a9532dfe4977e904f04
node --check "$source_dir/tests/repro-evidence-lab/inbox2-installed-zip-browser.mjs"
node --test "$source_dir/tests/repro-evidence-lab/pr191-detail-discriminator.test.mjs"
git -C "$source_dir" add src/SRWF/GravityFlow/Inbox2Shortcode.php tests/repro-evidence-lab/inbox2-installed-zip-setup.php tests/repro-evidence-lab/inbox2-installed-zip-browser.mjs tests/repro-evidence-lab/pr191-detail-discriminator.mjs tests/repro-evidence-lab/pr191-detail-discriminator.test.mjs tests/repro-evidence-lab/pr191-detail-host-probe.mjs
[[ "$(git -C "$source_dir" diff --cached --name-only)" == $'src/SRWF/GravityFlow/Inbox2Shortcode.php\ntests/repro-evidence-lab/inbox2-installed-zip-browser.mjs\ntests/repro-evidence-lab/inbox2-installed-zip-setup.php\ntests/repro-evidence-lab/pr191-detail-discriminator.mjs\ntests/repro-evidence-lab/pr191-detail-discriminator.test.mjs\ntests/repro-evidence-lab/pr191-detail-host-probe.mjs' ]]
git -C "$source_dir" diff --cached --check
tree="$(git -C "$source_dir" write-tree)"
candidate="$(printf '%s\n' 'Disposable GPP-23 capability discriminator; not a PR or release' | git -C "$source_dir" -c user.name='GPP disposable lab' -c user.email='lab@example.invalid' commit-tree "$tree" -p "$head")"
git -C "$source_dir" checkout --detach "$candidate"
[[ "$(git -C "$source_dir" rev-parse HEAD^{tree})" == "$tree" && -z "$(git -C "$source_dir" status --porcelain)" ]]
# Bind the actual selected host and exact test/product source before installing the ZIP.
runtime="$WU21_ARTIFACT_DIR/runtime.json"
flow="$(jq -er --arg head "$GPP_WU21_REPOSITORY_SHA" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" --arg flow "$WU21_FLOW_SHA256" --arg gf "$WU21_GF_SHA256" 'select(.repository.commit_sha==$head and .workflow.run_id==$run and .workflow.run_attempt==$attempt and .package_intent=="exploration" and .plugins.gravity_flow.zip_sha256==$flow and .plugins.gravity_forms.zip_sha256==$gf) | .plugins.gravity_flow.runtime_version' "$runtime")"
[[ -n "$flow" ]]
cp "$runtime" "$report/host-runtime.json"
cp "$patch" "$report/candidate.patch"
cp "$diagnostic_patch" "$report/detail-consumer-diagnostic.patch"
printf 'lab_head=%s\nproduct_base=%s\ncandidate_commit=%s\ncandidate_tree=%s\nflow_version=%s\nflow_sha256=%s\ngf_sha256=%s\nrun_id=%s\nrun_attempt=%s\nintent=exploration_only\n' "$GPP_WU21_REPOSITORY_SHA" "$head" "$candidate" "$tree" "$flow" "$WU21_FLOW_SHA256" "$WU21_GF_SHA256" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$report/identity.txt"
sha256sum "$patch" "$source_dir/src/SRWF/GravityFlow/Inbox2Shortcode.php" "$source_dir/tests/repro-evidence-lab/inbox2-installed-zip-setup.php" "$source_dir/tests/repro-evidence-lab/inbox2-installed-zip-browser.mjs" "$diagnostic_patch" "$source_dir/tests/repro-evidence-lab/pr191-detail-discriminator.mjs" "$source_dir/tests/repro-evidence-lab/pr191-detail-discriminator.test.mjs" "$source_dir/tests/repro-evidence-lab/pr191-detail-host-probe.mjs" > "$report/source-sha256.txt"
ln -s "$root/node_modules" "$source_dir/node_modules"
# Existing native browser cases and exact-current-guard probe have completed before this step.
changed=1
rm "$plugin"
ln -s "$source_dir" "$plugin"
# The canonical installed-ZIP smoke performs real package build/installation, HTTP restart,
# independent membership/cell parity, 30 browser controls and restoration. No test assertions removed.
export WU21_ARTIFACT_DIR="$report" GPP_INBOX2_TESTED_HEAD="$candidate" GPP_EXPERIMENT_EXPECTED_FLOW_VERSION="$flow"
cd "$source_dir"
bash tests/repro-evidence-lab/inbox2-installed-zip-smoke.sh
