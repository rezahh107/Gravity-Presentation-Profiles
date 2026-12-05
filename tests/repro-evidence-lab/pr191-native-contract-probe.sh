#!/usr/bin/env bash
# Use the existing WU21 disposable host; temporarily select exact PR191 source for fresh WP-CLI process only.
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
work="$(mktemp -d)"
source_dir="$work/pr191"
plugin="$WU21_WP_PATH/wp-content/plugins/gravity-presentation-profiles"
[[ -L "$plugin" && "$(readlink -f "$plugin")" == "$root" ]]
changed=0
cleanup() {
  rc=$?; trap - EXIT
  if [[ "$changed" == 1 ]]; then
    if [[ -L "$plugin" && "$(readlink -f "$plugin")" == "$source_dir" ]]; then rm "$plugin" || rc=1; fi
    if [[ ! -e "$plugin" && ! -L "$plugin" ]]; then ln -s "$root" "$plugin" || rc=1; fi
    [[ -L "$plugin" && "$(readlink -f "$plugin")" == "$root" ]] || rc=1
  fi
  if [[ -d "$source_dir" ]]; then git worktree remove "$source_dir" || rc=1; fi
  rmdir "$work" || rc=1
  printf 'restored_source=%s\nexit=%s\n' "$(readlink -f "$plugin")" "$rc" > "$WU21_ARTIFACT_DIR/pr191-probe-restoration.txt" || rc=1
  exit "$rc"
}
trap cleanup EXIT
git worktree add --detach "$source_dir" "$head"
[[ "$(git -C "$source_dir" rev-parse HEAD)" == "$head" && -z "$(git -C "$source_dir" status --porcelain)" ]]
[[ "$(git -C "$source_dir" rev-parse HEAD^{tree})" == cac342bbc4cf867a725b011d7b2b988d2926e5e2 ]]
export GPP_PR191_SOURCE="$source_dir" GPP_PR191_HEAD="$head" GPP_PR191_TREE="$(git -C "$source_dir" rev-parse HEAD^{tree})"
# The HTTP browser cases have ended before this step; no live requests use the temporary source.
changed=1
rm "$plugin"
ln -s "$source_dir" "$plugin"
php "$WU21_WP_CLI" --path="$WU21_WP_PATH" eval-file "$root/tests/repro-evidence-lab/pr191-native-contract-probe.php"
