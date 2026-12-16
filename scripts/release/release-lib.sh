#!/usr/bin/env bash
set -euo pipefail

GPP_RELEASE_SLUG='gravity-presentation-profiles'
GPP_ENTRYPOINT='gravity-presentation-profiles.php'
GPP_ADDON='src/GravityForms/AddOn.php'
GPP_RELEASE_AUTHOR='Reza Hashemi Hosseini'

release_fail() {
    echo "GPP_RELEASE_FAIL: $*" >&2
    return 1
}

release_require_command() {
    command -v "$1" >/dev/null 2>&1 || release_fail "Required command is unavailable: $1"
}

release_parse_smoke_endpoint() {
    local base_url="${1-}"
    [[ -n "$base_url" ]] || release_fail 'Smoke BASE_URL is required.'
    release_require_command php

    php -r '
        $url = $argv[1];
        $fail = static function (string $reason): void {
            fwrite(STDERR, "GPP_RELEASE_FAIL: Invalid smoke BASE_URL: {$reason}" . PHP_EOL);
            exit(1);
        };

        $parts = parse_url($url);
        if (false === $parts) {
            $fail("unable to parse URL");
        }
        if (isset($parts["user"]) || isset($parts["pass"])) {
            $fail("userinfo is not allowed");
        }

        $scheme = strtolower((string) ($parts["scheme"] ?? ""));
        $host = strtolower((string) ($parts["host"] ?? ""));
        $port = $parts["port"] ?? null;

        if ("http" !== $scheme) {
            $fail("scheme must be http");
        }
        if ("" === $host) {
            $fail("host is required");
        }
        if (!in_array($host, array("127.0.0.1", "localhost"), true)) {
            $fail("host must be local loopback (127.0.0.1 or localhost)");
        }
        if (!is_int($port) || $port < 1 || $port > 65535) {
            $fail("explicit numeric port 1..65535 is required");
        }

        printf("%s\t%d\n", $host, $port);
    ' "$base_url"
}

release_is_production_version() {
    [[ "${1:-}" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] && [[ "$1" != '0.0.0' ]]
}

release_plugin_version() {
    local root="${1:-.}"
    sed -n 's/^[[:space:]]*\*[[:space:]]*Version:[[:space:]]*//p' "$root/$GPP_ENTRYPOINT" | head -n1 | tr -d '\r'
}

release_plugin_author_headers() {
    local root="${1:-.}"
    local entrypoint="$root/$GPP_ENTRYPOINT"
    [[ -f "$entrypoint" ]] || {
        release_fail "Plugin entrypoint is missing: $entrypoint"
        return 1
    }

    # Mirror WordPress get_file_data() header recognition for Author:
    # scan the first 8 KiB, normalize CR to LF, compare the header name
    # case-insensitively, and accept the same optional PHP/comment prefixes.
    LC_ALL=C head -c 8192 "$entrypoint" | tr '\r' '\n' | awk '
        {
            raw = $0
            folded = tolower(raw)
            if (match(folded, /^([ \t]*<\?(php)?)?[ \t\/*#@]*author:/)) {
                key = substr(raw, RLENGTH - 6, 6)
                value = substr(raw, RLENGTH + 1)
                sub(/^[ \t]+/, "", value)
                sub(/[ \t]+$/, "", value)
                printf "%s\t%s\n", key, value
            }
        }
    '
}

release_plugin_author() {
    local root="${1:-.}"
    release_plugin_author_headers "$root" | head -n1 | cut -f2-
}

release_assert_author_identity() {
    local root="${1:-.}"
    local author_headers author_count author_key author
    author_headers="$(release_plugin_author_headers "$root")"
    author_count="$(printf '%s\n' "$author_headers" | awk 'NF { count++ } END { print count + 0 }')"
    [[ "$author_count" == '1' ]] || {
        release_fail "Plugin header must contain exactly one effective Author field; found=$author_count"
        return 1
    }

    author_key="$(printf '%s\n' "$author_headers" | cut -f1)"
    author="$(printf '%s\n' "$author_headers" | cut -f2-)"
    [[ "$author_key" == 'Author' ]] || {
        release_fail "Plugin header Author field spelling is non-canonical: $author_key"
        return 1
    }
    if [[ -z "$author" ]]; then
        release_fail 'Plugin header Author is empty.'
        return 1
    fi
    [[ "$author" == "$GPP_RELEASE_AUTHOR" ]] || release_fail "Plugin header Author mismatch: expected=$GPP_RELEASE_AUTHOR actual=$author"
}

release_addon_version() {
    local root="${1:-.}"
    awk -F"'" '/protected[[:space:]]+\$_version[[:space:]]*=/{print $2; exit}' "$root/$GPP_ADDON" | tr -d '\r'
}

release_assert_version_mirrors() {
    local root="${1:-.}"
    local plugin addon
    release_assert_author_identity "$root"
    plugin="$(release_plugin_version "$root")"
    addon="$(release_addon_version "$root")"
    [[ -n "$plugin" ]] || release_fail 'Plugin header version is missing.'
    [[ -n "$addon" ]] || release_fail 'Gravity Forms Add-On version mirror is missing.'
    [[ "$plugin" == "$addon" ]] || release_fail "Version mirror mismatch: plugin=$plugin addon=$addon"
}

release_next_version() {
    local current="${1:-}" intent="${2:-}"
    release_is_production_version "$current" || release_fail "Cannot increment invalid production version: $current"
    local major minor patch
    IFS=. read -r major minor patch <<<"$current"
    case "$intent" in
        patch) patch=$((patch + 1)) ;;
        minor) minor=$((minor + 1)); patch=0 ;;
        major) major=$((major + 1)); minor=0; patch=0 ;;
        *) release_fail "Unsupported release intent: $intent"; return 1 ;;
    esac
    printf '%s.%s.%s\n' "$major" "$minor" "$patch"
}

release_runtime_files() {
    local root="${1:-.}"
    (
        cd "$root" || exit 1
        printf '%s\n' "$GPP_ENTRYPOINT" 'LICENSE' || exit 1
        find src -type f -name '*.php' -print || exit 1
        # Atomic_Widget_Base/Has_Template resolves these same Twig sources in PHP and Twing.
        find templates -type f -name '*.html.twig' -print || exit 1
        find assets -type f \( -name '*.css' -o -name '*.js' -o -name '*.png' -o -name '*.jpg' -o -name '*.jpeg' -o -name '*.svg' -o -name '*.webp' \) -print || exit 1
        find profiles -type f \( -name '*.php' -o -name '*.css' -o -name '*.json' \) -print || exit 1
        find help -type f -name '*.html' -print || exit 1
        find languages -type f \( -name '*.mo' -o -name '*.po' \) -print || exit 1
    ) | LC_ALL=C sort -u
}

# The inventory is supplied by the intended source, not the installation.
# Include non-allowlisted files and non-directory special entries in the
# actual inventory, so an additional file or symlink cannot be ignored.
release_assert_installed_runtime_identity() {
    local source="$1" installed="$2" expected="$3" actual="$4" comparisons="$5"
    local path
    : > "$comparisons" || return 1
    if ! (cd "$installed" && find . ! -type d -printf '%P\n') | LC_ALL=C sort > "$actual"; then
        release_fail 'Installed runtime enumeration failed.'
        return 1
    fi
    if ! diff -u "$expected" "$actual"; then
        release_fail 'Installed runtime file set differs from canonical source inventory.'
        return 1
    fi
    while IFS= read -r path; do
        if [[ ! -f "$installed/$path" || -L "$installed/$path" ]] || ! cmp -s "$source/$path" "$installed/$path"; then
            printf 'FAIL\t%s\n' "$path" >> "$comparisons" || return 1
            release_fail "Installed runtime bytes or file type differ: $path"
            return 1
        fi
        printf 'PASS\t%s\n' "$path" >> "$comparisons" || return 1
    done < "$expected"
}

release_required_runtime_files() {
    cat <<'FILES'
LICENSE
gravity-presentation-profiles.php
src/Autoloader.php
src/Bootstrap.php
src/SRWF/GravityFlow/Inbox2Shortcode.php
src/Elementor/Inbox2AtomicIntegration.php
src/Elementor/Inbox2AtomicWidget.php
templates/inbox2-atomic.html.twig
assets/css/gpp-inbox2.css
assets/js/gpp-inbox2.js
assets/js/gpp-inbox2-atomic.js
src/GravityForms/AddOn.php
src/GravityForms/InPluginHelp.php
help/en_US.html
help/fa_IR.html
languages/gravity-presentation-profiles-fa_IR.mo
src/GravityForms/EntryDetailSetupDiagnosticStore.php
assets/css/base.css
assets/css/gravity-forms-declarative.css
assets/css/srwf-gravity-flow-inbox.css
assets/css/srwf-gravity-flow-entry-detail.css
assets/css/srwf-gravity-flow-print-dossier.css
assets/js/gravity-flow-inbox-manual-refresh.js
profiles/srwf/registration/profile.css
profiles/srwf/registration/profile-package-v1.1.json
profiles/srwf/operations/operations-package-v1.json
assets/images/print/razavi-complex-approved.png
assets/images/print/kanoon-approved.png
FILES
}


# Generic selection verifies the declared floor and actual admitted identity.
# The caller stages actually admitted inputs; no acquisition or fallback.
release_select_host_packages() {
    local root="$1" ids="$2" selected
    [[ -n "${GPP_HOST_PACKAGE_ROOT:-}" && -d "$GPP_HOST_PACKAGE_ROOT" && ! -L "$GPP_HOST_PACKAGE_ROOT" ]] || {
        release_fail 'Explicit admitted host package directory GPP_HOST_PACKAGE_ROOT is required.'
        return 1
    }
    php "$root/tests/repro-evidence-lab/verify-wu21-package-fixtures.php" \
        "$root/tests/fixtures/wu21-packages" "--selected-runtime=$ids" "$GPP_HOST_PACKAGE_ROOT"
}

# Explicit baseline qualification only: never infer a floor-version witness from
# a newer selected host. Behavioral smoke is not a floor-version witness.
release_select_host_baseline() {
    local root="$1" ids="$2" selected
    selected="$(release_select_host_packages "$root" "$ids")" || return 1
    printf '%s' "$selected" | php -r '
        $s=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
        $c=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);
        $keys=["gravityforms"=>"gravity_forms_min","gravityflow"=>"gravity_flow_min"];
        foreach ($s as $id=>$p) {
            if (!isset($keys[$id]) || !isset($c[$keys[$id]]) || $p["version"]!==$c[$keys[$id]]) {
                fwrite(STDERR,"GPP_RELEASE_FAIL: selected package does not cover the current minimum-version qualification lane: ".$id.PHP_EOL);
                exit(1);
            }
        }
        echo json_encode($s,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR).PHP_EOL;
    ' "$root/release/compatibility.json"
}

release_install_selected_host_packages() {
    local root="$1" work="$2" plugins="$3" ids="$4" scope="${5:-selected}"
    local receipt id fields filename version size sha zip
    local -a packages
    case "$scope" in
        selected) receipt="$(release_select_host_packages "$root" "$ids")" || return 1 ;;
        baseline) receipt="$(release_select_host_baseline "$root" "$ids")" || return 1 ;;
        *) release_fail 'Unknown host qualification scope.'; return 1 ;;
    esac
    IFS=',' read -r -a packages <<<"$ids"
    mkdir -p "$work" "$plugins" || return 1
    for id in "${packages[@]}"; do
        fields="$(printf '%s' "$receipt" | php -r '
            $p=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR)[$argv[1]];
            printf("%s\t%s\t%d\t%s",$p["filename"],$p["version"],$p["size_bytes"],$p["sha256"]);
        ' "$id")" || return 1
        IFS=$'\t' read -r filename version size sha <<<"$fields"
        zip="$work/$id.zip"
        [[ ! -e "$zip" && ! -L "$zip" && ! -e "$plugins/$id" && ! -L "$plugins/$id" ]] || {
            release_fail "Refusing to overwrite an existing staged package or installed host: $id"
            return 1
        }
        cp -- "$GPP_HOST_PACKAGE_ROOT/$filename" "$zip" || return 1
        [[ "$(stat -c '%s' "$zip")" == "$size" ]] || { release_fail "Staged package size mismatch: $id"; return 1; }
        printf '%s  %s\n' "$sha" "$zip" | sha256sum -c - || return 1
    done
    # All selected copies have verified byte identity before extracting any.
    for id in "${packages[@]}"; do
        version="$(printf '%s' "$receipt" | php -r '$s=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);echo $s[$argv[1]]["version"];' "$id")" || return 1
        unzip -q "$work/$id.zip" -d "$plugins" || return 1
        grep -Fxq "Version: $version" "$plugins/$id/$id.php" || {
            release_fail "Installed host version header mismatch: $id"
            return 1
        }
    done
    printf '%s\n' "$receipt" > "$work/selected-packages.json" || return 1
    echo "GPP_SELECTED_HOST_STAGED ids=$ids scope=$scope (identity, not runtime qualification)"
}

release_install_selected_host_baseline() {
    release_install_selected_host_packages "$1" "$2" "$3" "$4" baseline
}

# Existing WU21 probes consume these expected identity variables. Populate
# them from the verified selection, not the historical package hashes.
release_emit_wu21_host_identity() {
    php -r '
        $s=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);
        $prefixes=["gravityforms"=>"GF","gravityflow"=>"FLOW"];
        $ids=explode(",",$argv[2]);
        if (count($ids)!==count(array_unique($ids))) exit(1);
        $output="";
        foreach ($ids as $id) {
            $prefix=$prefixes[$id]??null;
            $p=$s[$id]??null;
            if (!$prefix || !is_array($p) || ($p["id"]??null)!==$id
                || !is_string($p["version"]??null) || !preg_match("/^[0-9]+(?:\\.[0-9]+){1,3}$/D",$p["version"])
                || !is_string($p["sha256"]??null) || !preg_match("/^[a-f0-9]{64}$/D",$p["sha256"])
                || !is_int($p["size_bytes"]??null) || $p["size_bytes"]<=0) exit(1);
            $output.=sprintf("WU21_%s_SHA256=%s\nWU21_%s_SIZE=%d\nWU21_%s_VERSION=%s\n",$prefix,$p["sha256"],$prefix,$p["size_bytes"],$prefix,$p["version"]);
        }
        echo $output;
    ' "$1" "${2:-gravityforms,gravityflow}"
}
