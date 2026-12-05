#!/usr/bin/env bash
# Shared selected-package consumption for existing disposable qualification jobs.
set -euo pipefail
[[ $# -ge 7 ]] || { echo 'Usage: install|capture ROOT WP WPCLI PACKAGES ARTIFACTS gravityforms [gravityflow]' >&2; exit 2; }
mode="$1"; root="$2"; wp="$3"; cli="$4"; packages="$5"; artifacts="$6"; shift 6
case "$*" in gravityforms|'gravityforms gravityflow') ;; *) echo 'Invalid selected consumer package set' >&2; exit 2;; esac
case "${WU21_PACKAGE_INTENT-}" in baseline|exploration) ;; *) echo 'Explicit selected consumer intent required' >&2; exit 2;; esac
case "$mode" in install|capture) ;; *) echo 'Invalid selected consumer mode' >&2; exit 2;; esac
lab="$root/tests/repro-evidence-lab"
[[ -d "$wp/wp-content/plugins" && -d "$packages" && -d "$artifacts" ]] || { echo 'Selected consumer disposable directories unavailable' >&2; exit 2; }
[[ ! -e "$artifacts/selected-host-runtime.json" && ! -L "$artifacts/selected-host-runtime.json" ]] || { echo 'Selected consumer runtime evidence already exists' >&2; exit 1; }
if [[ "$mode" == install ]]; then
  : "${GITHUB_ENV:?GITHUB_ENV required for downstream selected identity}"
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
    case "$id" in gravityforms) prefix=WU21_GF;; gravityflow) prefix=WU21_FLOW;; esac
    {
      printf '%s_SHA256=%s\n' "$prefix" "$(jq -er '.package.sha256' "$receipt")"
      printf '%s_SIZE=%s\n' "$prefix" "$(jq -er '.package.size_bytes' "$receipt")"
    } >> "$GITHUB_ENV"
  done
else
  for id in "$@"; do
    (set -o noclobber; python3 "$lab/verify-selected-install.py" verify "$id" "$packages/$id.zip" "$artifacts/$id-acquisition.json" "$wp/wp-content/plugins/$id" > "$artifacts/$id-installed-tree.json")
    cmp "$artifacts/$id-install-tree.json" "$artifacts/$id-installed-tree.json"
  done
  export GPP_SELECTED_CONSUMER_ROOT="$root" GPP_SELECTED_CONSUMER_PACKAGES="$packages" GPP_SELECTED_CONSUMER_ARTIFACTS="$artifacts"
  export GPP_SELECTED_CONSUMER_IDS="$*"
  GPP_SELECTED_CONSUMER_HEAD="$(git -C "$root" rev-parse HEAD)"
  export GPP_SELECTED_CONSUMER_HEAD
  php "$cli" --path="$wp" eval-file "$lab/capture-selected-consumer-runtime.php"
fi
