#!/usr/bin/env bash
# Shared selected-package consumption for existing disposable qualification jobs.
set -euo pipefail
[[ $# -ge 7 ]] || { echo 'Usage: install|capture ROOT WP WPCLI PACKAGES ARTIFACTS gravityforms [gravityflow]' >&2; exit 2; }
mode="$1"; root="$2"; wp="$3"; cli="$4"; packages="$5"; artifacts="$6"; shift 6
case "$*" in gravityforms|'gravityforms gravityflow') ;; *) echo 'Invalid selected consumer package set' >&2; exit 2;; esac
case "${WU21_PACKAGE_INTENT-}" in baseline|exploration) ;; *) echo 'Explicit selected consumer intent required' >&2; exit 2;; esac
case "$mode" in install|capture) ;; *) echo 'Invalid selected consumer mode' >&2; exit 2;; esac
context="${GPP_SELECTED_CONSUMER_CONTEXT:-qualification}"
case "$context" in
  qualification) ;;
  release-smoke)
    [[ "$WU21_PACKAGE_INTENT" == baseline && "$*" == 'gravityforms gravityflow' ]] || { echo 'Release smoke requires baseline GF and Flow' >&2; exit 2; };;
  *) echo 'Invalid selected consumer context' >&2; exit 2;;
esac
lab="$root/tests/repro-evidence-lab"
[[ -d "$wp/wp-content/plugins" && -d "$packages" && -d "$artifacts" ]] || { echo 'Selected consumer disposable directories unavailable' >&2; exit 2; }
[[ ! -e "$artifacts/selected-host-runtime.json" && ! -L "$artifacts/selected-host-runtime.json" ]] || { echo 'Selected consumer runtime evidence already exists' >&2; exit 1; }
if [[ "$mode" == install ]]; then
  if [[ "$context" == qualification ]]; then
    : "${GITHUB_ENV:?GITHUB_ENV required for downstream selected identity}"
  fi
  # Resolve only the requested set, and refuse partial/stale destinations before acquisition.
  for id in "$@"; do
    php "$lab/selected-package.php" version "$root" "$id" unused >/dev/null
    for path in "$packages/$id.zip" "$artifacts/$id-acquisition.json" "$artifacts/$id-install-tree.json" "$artifacts/$id-installed-tree.json" "$wp/wp-content/plugins/$id"; do
      [[ ! -e "$path" && ! -L "$path" ]] || { echo "Selected consumer requires fresh destination: $id" >&2; exit 1; }
    done
  done
  for id in "$@"; do
    zip="$packages/$id.zip"; receipt="$artifacts/$id-acquisition.json"
    (set -o noclobber; php "$lab/selected-package.php" acquire "$root" "$id" "$zip" > "$receipt")
    (set -o noclobber; python3 "$lab/verify-selected-install.py" install "$id" "$zip" "$receipt" "$wp/wp-content/plugins/$id" > "$artifacts/$id-install-tree.json")
    expected="$(php "$lab/selected-package.php" version "$root" "$id" unused)"
    test "$(php "$cli" plugin get "$id" --field=version --path="$wp" --skip-plugins --skip-themes)" = "$expected"
    if [[ "$context" == qualification ]]; then
      case "$id" in gravityforms) prefix=WU21_GF;; gravityflow) prefix=WU21_FLOW;; esac
      {
        printf '%s_SHA256=%s\n' "$prefix" "$(jq -er '.package.sha256' "$receipt")"
        printf '%s_SIZE=%s\n' "$prefix" "$(jq -er '.package.size_bytes' "$receipt")"
      } >> "$GITHUB_ENV"
    fi
  done
else
  for id in "$@"; do
    (set -o noclobber; python3 "$lab/verify-selected-install.py" verify "$id" "$packages/$id.zip" "$artifacts/$id-acquisition.json" "$wp/wp-content/plugins/$id" > "$artifacts/$id-installed-tree.json")
    cmp "$artifacts/$id-install-tree.json" "$artifacts/$id-installed-tree.json"
  done
  export GPP_SELECTED_CONSUMER_ROOT="$root" GPP_SELECTED_CONSUMER_PACKAGES="$packages" GPP_SELECTED_CONSUMER_ARTIFACTS="$artifacts"
  export GPP_SELECTED_CONSUMER_IDS="$*"
  # The existing release negative control uses an isolated source overlay,
  # not a Git checkout. Never give such an overlay a fabricated Head.
  if [[ "$context" == release-smoke ]]; then
    GPP_SELECTED_CONSUMER_TREE=''
    if [[ -e "$root/.git" ]]; then
      GPP_SELECTED_CONSUMER_HEAD="$(git -C "$root" rev-parse --verify HEAD)"
      GPP_SELECTED_CONSUMER_TREE="$(git -C "$root" rev-parse HEAD^{tree})"
    else
      GPP_SELECTED_CONSUMER_HEAD=''
    fi
    export GPP_SELECTED_CONSUMER_TREE
  else
    GPP_SELECTED_CONSUMER_HEAD="$(git -C "$root" rev-parse HEAD)"
  fi
  export GPP_SELECTED_CONSUMER_HEAD
  export GPP_SELECTED_CONSUMER_CONTEXT="$context"
  php "$cli" --path="$wp" eval-file "$lab/capture-selected-consumer-runtime.php"
fi
