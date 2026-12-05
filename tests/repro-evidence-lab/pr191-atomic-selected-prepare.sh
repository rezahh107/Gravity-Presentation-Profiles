#!/usr/bin/env bash
# Disposable P1-C experiment; retain the existing baseline path, no new lab.
set -euo pipefail
: "${GITHUB_WORKSPACE:?}" "${GPP_WU21_REPOSITORY_SHA:?}" "${GITHUB_ENV:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}"
: "${WU21_WP_PATH:?}" "${WU21_WP_CLI:?}" "${WU21_ARTIFACT_DIR:?}" "${WU21_PACKAGE_DIR:?}"
root="$(cd "$GITHUB_WORKSPACE" && pwd -P)"
[[ "$WU21_WP_PATH" == /tmp/p1c-wordpress && "$WU21_BASE_URL" == http://127.0.0.1:8080 && "$WU21_PACKAGE_INTENT" == exploration && "$GITHUB_EVENT_NAME" == pull_request ]]
[[ "$WU21_ARTIFACT_DIR" == /tmp/p1c-artifacts && "$WU21_PACKAGE_DIR" == /tmp/p1c-packages ]]
[[ "$(git -C "$root" rev-parse HEAD)" == "$GPP_WU21_REPOSITORY_SHA" ]]
head=f57b17d3ea75fe869108314c291fd09282269728
base=27db1d3fee504338b5877d38877dce24828c2f42
path=src/SRWF/GravityFlow/Inbox2Shortcode.php
patch="$root/tests/repro-evidence-lab/pr191-capability-candidate.patch"
if ! git -C "$root" cat-file -e "$head^{commit}" 2>/dev/null; then git -C "$root" fetch --no-tags origin "$head"; fi
[[ "$(git -C "$root" merge-base "$head" "$GPP_WU21_REPOSITORY_SHA")" == "$base" ]]
source_dir="$(mktemp -d /tmp/p1c-candidate.XXXXXXXX)"
# Empty mktemp directory is accepted by git worktree add. Never remove unrelated directories.
ready=0
cleanup() { rc=$?; trap - EXIT; if [[ "$ready" != 1 ]]; then git -C "$root" worktree remove "$source_dir" 2>/dev/null || true; [[ ! -d "$source_dir" ]] || rmdir "$source_dir" 2>/dev/null || true; fi; exit "$rc"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$source_dir" "$head"
[[ "$(git -C "$source_dir" rev-parse HEAD^{tree})" == cac342bbc4cf867a725b011d7b2b988d2926e5e2 && -z "$(git -C "$source_dir" status --porcelain)" ]]
git -C "$source_dir" apply --check --include="$path" "$patch"
git -C "$source_dir" apply --index --include="$path" "$patch"
[[ "$(git -C "$source_dir" diff --cached --name-only)" == "$path" ]]
git -C "$source_dir" diff --cached --check
php -l "$source_dir/$path"
# Both experiments must exercise the identical product source. Test trees may differ.
product_sha="$(sha256sum "$source_dir/$path" | awk '{print $1}')"
[[ "$product_sha" == c2666bebe454c889d5c1bd83337bd2238902b593bb991f71d7c7763d55e15eab ]]
git -C "$source_dir" diff --cached --binary > "$WU21_ARTIFACT_DIR/p1c-product-only-candidate.patch"
tree="$(git -C "$source_dir" write-tree)"
candidate="$(printf '%s\n' 'Disposable P1-C capability experiment; no product PR or release' | git -C "$source_dir" -c user.name='GPP disposable lab' -c user.email='lab@example.invalid' commit-tree "$tree" -p "$head")"
git -C "$source_dir" checkout --detach "$candidate"
[[ "$(git -C "$source_dir" rev-parse HEAD^{tree})" == "$tree" && -z "$(git -C "$source_dir" status --porcelain)" ]]
# Reuse WU21's exact package selection/acquisition and extraction boundary.
php "$root/tests/visual-regression/selected-package-acquisition-falsification.php"
for id in gravityforms gravityflow; do
  archive="$WU21_PACKAGE_DIR/$id.zip"
  receipt="$WU21_ARTIFACT_DIR/$id-acquisition.json"
  (set -o noclobber; php "$root/tests/repro-evidence-lab/selected-package.php" acquire "$root" "$id" "$archive" > "$receipt")
  python3 "$root/tests/repro-evidence-lab/verify-selected-install.py" install "$id" "$archive" "$receipt" "$WU21_WP_PATH/wp-content/plugins/$id" > "$WU21_ARTIFACT_DIR/$id-install-tree.json"
done
gf="$(php "$root/tests/repro-evidence-lab/selected-package.php" version "$root" gravityforms unused)"
flow="$(php "$root/tests/repro-evidence-lab/selected-package.php" version "$root" gravityflow unused)"
[[ "$(php "$WU21_WP_CLI" --path="$WU21_WP_PATH" --skip-plugins --skip-themes plugin get gravityforms --field=version)" == "$gf" ]]
[[ "$(php "$WU21_WP_CLI" --path="$WU21_WP_PATH" --skip-plugins --skip-themes plugin get gravityflow --field=version)" == "$flow" ]]
{
  printf 'P1C_SOURCE_ROOT=%s\nP1C_PRODUCT_BASE=%s\nP1C_PRODUCT_HEAD=%s\nP1C_PRODUCT_TREE=%s\nP1C_PRODUCT_CLASS_SHA256=%s\n' "$source_dir" "$head" "$candidate" "$tree" "$product_sha"
  printf 'P1C_EXPECTED_GF_VERSION=%s\nP1C_EXPECTED_FLOW_VERSION=%s\n' "$gf" "$flow"
} >> "$GITHUB_ENV"
jq -n --arg lab "$GPP_WU21_REPOSITORY_SHA" --arg base "$head" --arg head "$candidate" --arg tree "$tree" --arg class "$product_sha" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" --arg patch "$(sha256sum "$patch" | awk '{print $1}')" '{intent:"exploration",release_qualification:"NOT_RUN",lab_head:$lab,product_base:$base,product_head:$head,product_tree:$tree,product_class_sha256:$class,source_patch_sha256:$patch,run_id:$run,run_attempt:$attempt}' > "$WU21_ARTIFACT_DIR/p1c-exploration-source.json"
ready=1
