#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

expect_fail() {
    if "$@" >/dev/null 2>&1; then
        echo "Expected command to fail: $*" >&2
        exit 1
    fi
}

require_marker() {
    grep -Fq "$2" "$1" || { echo "Missing marker '$2' in $1" >&2; exit 1; }
}

plugin_version() {
    sed -n 's/^[[:space:]]*\*[[:space:]]*Version:[[:space:]]*//p' "$1/gravity-presentation-profiles.php" | head -n1 | tr -d '\r'
}

plugin_author() {
    sed -n 's/^[[:space:]]*\*[[:space:]]*Author:[[:space:]]*//p' "$1/gravity-presentation-profiles.php" | head -n1 | tr -d '\r'
}

addon_version() {
    awk -F"'" '/protected[[:space:]]+\$_version[[:space:]]*=/{print $2; exit}' "$1/src/GravityForms/AddOn.php" | tr -d '\r'
}

bash "$ROOT/tests/release/smoke-endpoint-contract-tests.sh"
php "$ROOT/tests/release/smoke-package-binding-tests.php"
python3 "$ROOT/tests/release/immutable-release-admission-tests.py"
bash "$ROOT/tests/release/qualification-waiter-transient-tests.sh"

# The canonical author identity is part of release identity, not mutable release data.
# Source, candidate, packaged artifact, and development continuation must all retain it.
# shellcheck source=scripts/release/release-lib.sh
source "$ROOT/scripts/release/release-lib.sh"
release_assert_author_identity "$ROOT"
release_assert_version_mirrors "$ROOT"
[[ "$(release_plugin_author "$ROOT")" == 'Reza Hashemi Hosseini' ]]

# Repository CI exercises both development HEAD and the exact prepared
# production-versioned candidate. Test development-only mutations against a
# disposable copy; never re-version the actual candidate or relax preflight.
CURRENT_SOURCE_VERSION="$(release_plugin_version "$ROOT")"
if [[ "$CURRENT_SOURCE_VERSION" != '0.0.0-dev' ]]; then
    release_is_production_version "$CURRENT_SOURCE_VERSION" || {
        echo "Invalid source version for release contract tests: $CURRENT_SOURCE_VERSION" >&2
        exit 1
    }
    grep -Fq "## [$CURRENT_SOURCE_VERSION] - " "$ROOT/CHANGELOG.md" || {
        echo 'Production candidate lacks its matching Changelog release section.' >&2
        exit 1
    }
fi

mkdir -p "$WORK/dev-source"
git -C "$ROOT" archive HEAD | tar -x -C "$WORK/dev-source"
[[ "$(plugin_author "$WORK/dev-source")" == 'Reza Hashemi Hosseini' ]]
release_assert_author_identity "$WORK/dev-source"
if [[ "$CURRENT_SOURCE_VERSION" != '0.0.0-dev' ]]; then
    # Only the synthetic source fixture receives canonical development reset.
    php "$ROOT/scripts/release/prepare-development-continuation.php" \
        --root="$WORK/dev-source" --released-version="$CURRENT_SOURCE_VERSION" >/dev/null
fi
release_assert_version_mirrors "$WORK/dev-source"
[[ "$(plugin_version "$WORK/dev-source")" == '0.0.0-dev' ]]
[[ "$(addon_version "$WORK/dev-source")" == '0.0.0-dev' ]]

AUTHOR_MISSING="$WORK/author-missing"
cp -a "$WORK/dev-source" "$AUTHOR_MISSING"
sed -i '/^[[:space:]]*\*[[:space:]]*Author:/d' "$AUTHOR_MISSING/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_MISSING"

AUTHOR_EMPTY="$WORK/author-empty"
cp -a "$WORK/dev-source" "$AUTHOR_EMPTY"
sed -i 's/Author: Reza Hashemi Hosseini/Author:/' "$AUTHOR_EMPTY/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_EMPTY"

AUTHOR_ALTERED="$WORK/author-altered"
cp -a "$WORK/dev-source" "$AUTHOR_ALTERED"
sed -i 's/Author: Reza Hashemi Hosseini/Author: Reza Hashemi/' "$AUTHOR_ALTERED/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_ALTERED"

AUTHOR_CASE="$WORK/author-case"
cp -a "$WORK/dev-source" "$AUTHOR_CASE"
sed -i 's/Author: Reza Hashemi Hosseini/Author: reza hashemi hosseini/' "$AUTHOR_CASE/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_CASE"

AUTHOR_EXTRA="$WORK/author-extra"
cp -a "$WORK/dev-source" "$AUTHOR_EXTRA"
sed -i 's/Author: Reza Hashemi Hosseini/Author: Reza Hashemi Hosseini and GPP Team/' "$AUTHOR_EXTRA/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_EXTRA"

AUTHOR_USERNAME="$WORK/author-username"
cp -a "$WORK/dev-source" "$AUTHOR_USERNAME"
sed -i 's/Author: Reza Hashemi Hosseini/Author: rezahh107/' "$AUTHOR_USERNAME/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_USERNAME"

AUTHOR_DUPLICATE="$WORK/author-duplicate"
cp -a "$WORK/dev-source" "$AUTHOR_DUPLICATE"
sed -i '/Author: Reza Hashemi Hosseini/a\ * Author: Gravity Presentation Profiles' "$AUTHOR_DUPLICATE/gravity-presentation-profiles.php"
expect_fail release_assert_author_identity "$AUTHOR_DUPLICATE"

# WordPress get_file_data() matches plugin header names case-insensitively.
# A wrong case-variant Author before the canonical line is therefore an
# effective duplicate/conflict and must not bypass the release invariant.
AUTHOR_MIXED_REPRESENTATION="$WORK/author-mixed-representation"
cp -a "$WORK/dev-source" "$AUTHOR_MIXED_REPRESENTATION"
sed -i '/Author: Reza Hashemi Hosseini/i\ * author: Wrong Name' "$AUTHOR_MIXED_REPRESENTATION/gravity-presentation-profiles.php"
[[ "$(release_plugin_author_headers "$AUTHOR_MIXED_REPRESENTATION" | wc -l | tr -d '[:space:]')" == '2' ]]
[[ "$(release_plugin_author "$AUTHOR_MIXED_REPRESENTATION")" == 'Wrong Name' ]]
expect_fail release_assert_author_identity "$AUTHOR_MIXED_REPRESENTATION"

AUTHOR_HEADER_NAME_CASE="$WORK/author-header-name-case"
cp -a "$WORK/dev-source" "$AUTHOR_HEADER_NAME_CASE"
sed -i 's/Author: Reza Hashemi Hosseini/author: Reza Hashemi Hosseini/' "$AUTHOR_HEADER_NAME_CASE/gravity-presentation-profiles.php"
[[ "$(release_plugin_author "$AUTHOR_HEADER_NAME_CASE")" == 'Reza Hashemi Hosseini' ]]
expect_fail release_assert_author_identity "$AUTHOR_HEADER_NAME_CASE"

php -r '
    $path = $argv[1];
    $text = file_get_contents($path);
    $needle = "## [Unreleased]\n";
    if (false === $text || 1 !== substr_count($text, $needle)) exit(1);
    $fixture = $needle . "\n### Fixed\n\n- Synthetic release-contract fixture change.\n";
    if (false === file_put_contents($path, str_replace($needle, $fixture, $text))) exit(1);
' "$WORK/dev-source/CHANGELOG.md"
cp -a "$WORK/dev-source" "$WORK/source"
php "$ROOT/scripts/release/prepare-candidate.php" --root="$WORK/source" --version=9.8.7 --date=2030-01-02 >/dev/null

[[ "$(plugin_version "$WORK/source")" == '9.8.7' ]]
[[ "$(addon_version "$WORK/source")" == '9.8.7' ]]
[[ "$(plugin_author "$WORK/source")" == 'Reza Hashemi Hosseini' ]]
release_assert_author_identity "$WORK/source"
grep -Fq '## [9.8.7] - 2030-01-02' "$WORK/source/CHANGELOG.md"
cmp -s "$WORK/dev-source/LICENSE" "$WORK/source/LICENSE"
expect_fail php "$ROOT/scripts/release/prepare-candidate.php" --root="$WORK/source" --version=9.8.8 --date=2030-01-03
expect_fail php "$ROOT/scripts/release/prepare-candidate.php" --root="$WORK/source" --version=0.0.0 --date=2030-01-03

# Reproduce the original workflow-relative output path. This intentionally runs
# from the prepared repository root with the same relative build/release output.
(
    cd "$WORK/source"
    bash "$ROOT/scripts/release/build-release.sh" . 9.8.7 build/release | head -n1 > "$WORK/relative-zip-path.txt"
)
ZIP_RELATIVE="$(cat "$WORK/relative-zip-path.txt")"
EXPECTED_RELATIVE="$WORK/source/build/release/gravity-presentation-profiles-9.8.7.zip"
[[ "$ZIP_RELATIVE" == "$EXPECTED_RELATIVE" ]] || { echo "Relative output resolved incorrectly: $ZIP_RELATIVE" >&2; exit 1; }
[[ -s "$EXPECTED_RELATIVE" ]]
[[ -s "$EXPECTED_RELATIVE.sha256" ]]

mkdir -p "$WORK/build-absolute-a" "$WORK/build-absolute-b"
ZIP_ABSOLUTE_A="$(bash "$ROOT/scripts/release/build-release.sh" "$WORK/source" 9.8.7 "$WORK/build-absolute-a" | head -n1)"
ZIP_ABSOLUTE_B="$(bash "$ROOT/scripts/release/build-release.sh" "$WORK/source" 9.8.7 "$WORK/build-absolute-b" | head -n1)"
SHA_RELATIVE="$(sha256sum "$ZIP_RELATIVE" | awk '{print $1}')"
SHA_ABSOLUTE_A="$(sha256sum "$ZIP_ABSOLUTE_A" | awk '{print $1}')"
SHA_ABSOLUTE_B="$(sha256sum "$ZIP_ABSOLUTE_B" | awk '{print $1}')"
[[ "$SHA_RELATIVE" == "$SHA_ABSOLUTE_A" && "$SHA_ABSOLUTE_A" == "$SHA_ABSOLUTE_B" ]] || {
    echo 'Relative/absolute canonical builder outputs are not byte-identical.' >&2
    exit 1
}

unzip -Z1 "$ZIP_RELATIVE" > "$WORK/zip-files.txt"
grep -Fxq 'gravity-presentation-profiles/LICENSE' "$WORK/zip-files.txt"
# A missing Twig template breaks the *installed* Atomic widget even when
# the repository's source checkout works; fail the canonical release gate.
grep -Fxq 'gravity-presentation-profiles/templates/inbox2-atomic.html.twig' "$WORK/zip-files.txt"
grep -Fxq 'gravity-presentation-profiles/src/Elementor/Inbox2AtomicWidget.php' "$WORK/zip-files.txt"
grep -Fxq 'gravity-presentation-profiles/assets/js/gpp-inbox2-atomic.js' "$WORK/zip-files.txt"
unzip -p "$ZIP_RELATIVE" gravity-presentation-profiles/LICENSE > "$WORK/packaged-license"
cmp -s "$WORK/source/LICENSE" "$WORK/packaged-license"
mkdir -p "$WORK/packaged-root"
unzip -q "$ZIP_RELATIVE" -d "$WORK/packaged-root"
[[ "$(plugin_author "$WORK/packaged-root/gravity-presentation-profiles")" == 'Reza Hashemi Hosseini' ]]
release_assert_author_identity "$WORK/packaged-root/gravity-presentation-profiles"
for forbidden_file in README.md AGENTS.md CHANGELOG.md SECURITY.md composer.json; do
    if grep -Fxq "gravity-presentation-profiles/$forbidden_file" "$WORK/zip-files.txt"; then
        echo "Development-only file unexpectedly shipped: $forbidden_file" >&2
        exit 1
    fi
done
if grep -Eq '^gravity-presentation-profiles/(\.github|tests|docs|scripts|release)/' "$WORK/zip-files.txt"; then
    echo 'Development-only directory unexpectedly shipped.' >&2
    exit 1
fi

bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$ZIP_RELATIVE" 9.8.7 "$SHA_RELATIVE" >/dev/null
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$ZIP_RELATIVE" 9.8.7 "$(printf '0%.0s' {1..64})"

MIRROR="$WORK/mirror"
cp -a "$WORK/source" "$MIRROR"
sed -i 's/9\.8\.7/9.8.6/' "$MIRROR/src/GravityForms/AddOn.php"
expect_fail bash "$ROOT/scripts/release/build-release.sh" "$MIRROR" 9.8.7 "$WORK/mirror-build"

mutate_zip() {
    local source_zip="$1" target_zip="$2" mutation="$3"
    local dir="$WORK/mutation-$mutation"
    rm -rf "$dir" && mkdir -p "$dir"
    unzip -q "$source_zip" -d "$dir"
    case "$mutation" in
        forbidden) mkdir -p "$dir/gravity-presentation-profiles/tests"; echo '<?php' > "$dir/gravity-presentation-profiles/tests/forbidden.php" ;;
        missing) rm -f "$dir/gravity-presentation-profiles/src/Bootstrap.php" ;;
        missing-atomic-template) rm -f "$dir/gravity-presentation-profiles/templates/inbox2-atomic.html.twig" ;;
        missing-help) rm -f "$dir/gravity-presentation-profiles/help/fa_IR.html" ;;
        missing-language) rm -f "$dir/gravity-presentation-profiles/languages/gravity-presentation-profiles-fa_IR.mo" ;;
        wrong-version) sed -i 's/Version: 9.8.7/Version: 9.8.6/' "$dir/gravity-presentation-profiles/gravity-presentation-profiles.php" ;;
        missing-author) sed -i '/^[[:space:]]*\*[[:space:]]*Author:/d' "$dir/gravity-presentation-profiles/gravity-presentation-profiles.php" ;;
        wrong-author) sed -i 's/Author: Reza Hashemi Hosseini/Author: Gravity Presentation Profiles/' "$dir/gravity-presentation-profiles/gravity-presentation-profiles.php" ;;
        mixed-author-representation) sed -i '/Author: Reza Hashemi Hosseini/i\ * author: Wrong Name' "$dir/gravity-presentation-profiles/gravity-presentation-profiles.php" ;;
        missing-license) rm -f "$dir/gravity-presentation-profiles/LICENSE" ;;
        wrong-license) printf '%s\n' 'mutated license bytes' > "$dir/gravity-presentation-profiles/LICENSE" ;;
    esac
    ( cd "$dir" && find gravity-presentation-profiles -type f -print0 | LC_ALL=C sort -z | xargs -0 zip -X -q "$target_zip" )
}

mutate_zip "$ZIP_RELATIVE" "$WORK/forbidden.zip" forbidden
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/forbidden.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/missing.zip" missing
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/missing.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/missing-atomic-template.zip" missing-atomic-template
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/missing-atomic-template.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/missing-help.zip" missing-help
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/missing-help.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/missing-language.zip" missing-language
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/missing-language.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/wrong-version.zip" wrong-version
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/wrong-version.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/missing-author.zip" missing-author
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/missing-author.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/wrong-author.zip" wrong-author
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/wrong-author.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/mixed-author-representation.zip" mixed-author-representation
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/mixed-author-representation.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/missing-license.zip" missing-license
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/missing-license.zip" 9.8.7
mutate_zip "$ZIP_RELATIVE" "$WORK/wrong-license.zip" wrong-license
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/wrong-license.zip" 9.8.7
head -c 64 "$ZIP_RELATIVE" > "$WORK/corrupt.zip"
expect_fail bash "$ROOT/scripts/release/validate-release.sh" "$WORK/source" "$WORK/corrupt.zip" 9.8.7

php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$ROOT" --mode=dry-run > "$WORK/prerequisites.json"
require_marker "$WORK/prerequisites.json" '"publication_ready": true'
require_marker "$WORK/prerequisites.json" '"blockers": []'
if [[ "$CURRENT_SOURCE_VERSION" == '0.0.0-dev' ]]; then
    require_marker "$WORK/prerequisites.json" 'development_source_version'
else
    require_marker "$WORK/prerequisites.json" 'production_version_already_prepared'
    if grep -Fq 'development_source_version' "$WORK/prerequisites.json"; then
        echo 'Production candidate was incorrectly classified as development source.' >&2
        exit 1
    fi
fi
require_marker "$WORK/prerequisites.json" '"wordpress_min": "6.8.3"'
require_marker "$WORK/prerequisites.json" '"php_min": "8.2"'
require_marker "$WORK/prerequisites.json" '"gravity_forms_min": "3.1.1.1"'
require_marker "$WORK/prerequisites.json" '"gravity_flow_min": "3.1.0"'
if grep -Fq 'missing_license' "$WORK/prerequisites.json" || grep -Fq 'missing_compatibility_policy' "$WORK/prerequisites.json"; then
    echo 'Resolved release prerequisites unexpectedly report an implementation-time blocker.' >&2
    exit 1
fi
if [[ "$CURRENT_SOURCE_VERSION" == '0.0.0-dev' ]]; then
    php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$ROOT" --mode=publish > "$WORK/prerequisites-publish.json"
    require_marker "$WORK/prerequisites-publish.json" '"publication_ready": true'
else
    # A production-versioned candidate must remain REJECTED as new publish-start main.
    expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$ROOT" --mode=publish
    php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$ROOT" --mode=dry-run > "$WORK/prerequisites-production-source.json"
    require_marker "$WORK/prerequisites-production-source.json" 'production_version_already_prepared'
fi

PREREQ="$WORK/prereq"
cp -a "$WORK/dev-source" "$PREREQ"

# The unresolved example remains a template and must continue to fail closed.
cp "$ROOT/release/compatibility.example.json" "$PREREQ/release/compatibility.json"
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/compat-example.json"
require_marker "$WORK/compat-example.json" 'invalid_compatibility_policy:wordpress_min'
expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
cp "$ROOT/release/compatibility.json" "$PREREQ/release/compatibility.json"

# Missing and empty LICENSE remain hard blockers.
rm "$PREREQ/LICENSE"
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/license-missing.json"
require_marker "$WORK/license-missing.json" 'missing_license'
expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
: > "$PREREQ/LICENSE"
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/license-empty.json"
require_marker "$WORK/license-empty.json" 'missing_license'
expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
cp "$ROOT/LICENSE" "$PREREQ/LICENSE"

# Missing compatibility policy remains a hard blocker.
rm "$PREREQ/release/compatibility.json"
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/compat-missing.json"
require_marker "$WORK/compat-missing.json" 'missing_compatibility_policy'
expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
cp "$ROOT/release/compatibility.json" "$PREREQ/release/compatibility.json"

# Every required compatibility key is independently fail-closed when absent.
for key in wordpress_min php_min gravity_forms_min gravity_flow_min; do
    php -r '$d=json_decode(file_get_contents($argv[1]),true); unset($d[$argv[2]]); file_put_contents($argv[3],json_encode($d));' \
        "$ROOT/release/compatibility.json" "$key" "$PREREQ/release/compatibility.json"
    php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/compat-key-missing.json"
    require_marker "$WORK/compat-key-missing.json" "invalid_compatibility_policy:$key"
    expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
done

# Placeholder/malformed values remain rejected for every compatibility authority key.
for key in wordpress_min php_min gravity_forms_min gravity_flow_min; do
    for bad in 'OWNER_DECISION_REQUIRED' 'x' '' '8' '08.2' '3..1' '3.1-beta'; do
        php -r '$d=json_decode(file_get_contents($argv[1]),true); $d[$argv[2]]=$argv[3]; file_put_contents($argv[4],json_encode($d));' \
            "$ROOT/release/compatibility.json" "$key" "$bad" "$PREREQ/release/compatibility.json"
        php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/compat-invalid.json"
        require_marker "$WORK/compat-invalid.json" "invalid_compatibility_policy:$key"
        expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
    done
done
cp "$ROOT/release/compatibility.json" "$PREREQ/release/compatibility.json"

# WordPress/PHP plugin metadata is a checked mirror of compatibility authority.
sed -i 's/Requires PHP: 8\.2/Requires PHP: 8.3/' "$PREREQ/gravity-presentation-profiles.php"
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=dry-run > "$WORK/metadata-mismatch.json"
require_marker "$WORK/metadata-mismatch.json" 'compatibility_metadata_mismatch:php_min'
expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish
cp "$WORK/dev-source/gravity-presentation-profiles.php" "$PREREQ/gravity-presentation-profiles.php"

php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PREREQ" --mode=publish > "$WORK/compat-valid.json"
require_marker "$WORK/compat-valid.json" '"publication_ready": true'

# Invalid development source state remains fail-closed.
INVALID_SOURCE="$WORK/invalid-source"
cp -a "$PREREQ" "$INVALID_SOURCE"
sed -i 's/Version: 0\.0\.0-dev/Version: invalid-version/' "$INVALID_SOURCE/gravity-presentation-profiles.php"
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$INVALID_SOURCE" --mode=dry-run > "$WORK/invalid-source.json"
require_marker "$WORK/invalid-source.json" 'invalid_source_version_state'
expect_fail php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$INVALID_SOURCE" --mode=publish

PRODUCTION_START="$WORK/production-start"
cp -a "$PREREQ" "$PRODUCTION_START"
php "$ROOT/scripts/release/prepare-candidate.php" --root="$PRODUCTION_START" --version=9.8.7 --date=2030-01-02 >/dev/null
php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PRODUCTION_START" --mode=dry-run > "$WORK/production-start.json"
require_marker "$WORK/production-start.json" 'production_version_already_prepared'
if php "$ROOT/scripts/release/check-publication-prerequisites.php" --root="$PRODUCTION_START" --mode=publish > "$WORK/production-start-publish.json"; then
    echo 'Production-versioned starting main unexpectedly passed publish prerequisites.' >&2
    exit 1
fi
require_marker "$WORK/production-start-publish.json" 'production_version_source_requires_recovery'

cat > "$WORK/tags-empty.json" <<'JSON'
[]
JSON
[[ "$(php "$ROOT/scripts/release/resolve-version.php" --intent=first --first-version=1.2.3 --tags-json="$WORK/tags-empty.json")" == '1.2.3' ]]
expect_fail php "$ROOT/scripts/release/resolve-version.php" --intent=patch --tags-json="$WORK/tags-empty.json"
cat > "$WORK/tags.json" <<'JSON'
[{"name":"v1.4.2"},{"name":"v1.3.9"}]
JSON
[[ "$(php "$ROOT/scripts/release/resolve-version.php" --intent=patch --tags-json="$WORK/tags.json")" == '1.4.3' ]]
[[ "$(php "$ROOT/scripts/release/resolve-version.php" --intent=minor --tags-json="$WORK/tags.json")" == '1.5.0' ]]
[[ "$(php "$ROOT/scripts/release/resolve-version.php" --intent=major --tags-json="$WORK/tags.json")" == '2.0.0' ]]
expect_fail php "$ROOT/scripts/release/resolve-version.php" --intent=first --first-version=2.0.0 --tags-json="$WORK/tags.json"

SOURCE_SHA='1111111111111111111111111111111111111111'
cat > "$WORK/conflict-tags.json" <<'JSON'
[{"name":"v9.8.7","commit":{"sha":"1111111111111111111111111111111111111111"}}]
JSON
cat > "$WORK/no-releases.json" <<'JSON'
[]
JSON
expect_fail php "$ROOT/scripts/release/check-conflicts.php" --version=9.8.7 --source-sha="$SOURCE_SHA" --tags-json="$WORK/conflict-tags.json" --releases-json="$WORK/no-releases.json"
cat > "$WORK/no-tags.json" <<'JSON'
[]
JSON
cat > "$WORK/conflict-releases.json" <<'JSON'
[{"tag_name":"v9.8.7","assets":[]}]
JSON
expect_fail php "$ROOT/scripts/release/check-conflicts.php" --version=9.8.7 --source-sha="$SOURCE_SHA" --tags-json="$WORK/no-tags.json" --releases-json="$WORK/conflict-releases.json"
php "$ROOT/scripts/release/check-conflicts.php" --version=9.8.7 --source-sha="$SOURCE_SHA" --tags-json="$WORK/no-tags.json" --releases-json="$WORK/no-releases.json" >/dev/null

php "$ROOT/scripts/release/check-identity.php" --approved="$SOURCE_SHA" --qualified="$SOURCE_SHA" --artifact="$SOURCE_SHA" --tag="$SOURCE_SHA" --release="$SOURCE_SHA" >/dev/null
expect_fail php "$ROOT/scripts/release/check-identity.php" --approved="$SOURCE_SHA" --qualified="$SOURCE_SHA" --artifact="$SOURCE_SHA" --tag='2222222222222222222222222222222222222222' --release="$SOURCE_SHA"

# Model successful release identity followed by deterministic dev continuation.
LIFECYCLE="$WORK/lifecycle"
cp -a "$WORK/dev-source" "$LIFECYCLE"
php "$ROOT/scripts/release/prepare-candidate.php" --root="$LIFECYCLE" --version=9.8.7 --date=2030-01-02 >/dev/null
git -C "$LIFECYCLE" init -q
git -C "$LIFECYCLE" config user.name release-test
git -C "$LIFECYCLE" config user.email release-test@example.invalid
git -C "$LIFECYCLE" add .
git -C "$LIFECYCLE" commit -q -m candidate
CANDIDATE_SHA="$(git -C "$LIFECYCLE" rev-parse HEAD)"
git -C "$LIFECYCLE" tag v9.8.7 "$CANDIDATE_SHA"
CHANGELOG_SHA="$(sha256sum "$LIFECYCLE/CHANGELOG.md" | awk '{print $1}')"
php "$ROOT/scripts/release/prepare-development-continuation.php" --root="$LIFECYCLE" --released-version=9.8.7 >/dev/null
[[ "$(plugin_version "$LIFECYCLE")" == '0.0.0-dev' ]]
[[ "$(addon_version "$LIFECYCLE")" == '0.0.0-dev' ]]
[[ "$(plugin_author "$LIFECYCLE")" == 'Reza Hashemi Hosseini' ]]
release_assert_author_identity "$LIFECYCLE"
[[ "$(sha256sum "$LIFECYCLE/CHANGELOG.md" | awk '{print $1}')" == "$CHANGELOG_SHA" ]]
grep -Fq '## [9.8.7] - 2030-01-02' "$LIFECYCLE/CHANGELOG.md"
git -C "$LIFECYCLE" diff --name-only | sort > "$WORK/continuation-files.txt"
printf '%s\n' gravity-presentation-profiles.php src/GravityForms/AddOn.php | sort > "$WORK/expected-continuation-files.txt"
diff -u "$WORK/expected-continuation-files.txt" "$WORK/continuation-files.txt"
git -C "$LIFECYCLE" add gravity-presentation-profiles.php src/GravityForms/AddOn.php
git -C "$LIFECYCLE" commit -q -m continuation
CONTINUATION_SHA="$(git -C "$LIFECYCLE" rev-parse HEAD)"
[[ "$(git -C "$LIFECYCLE" rev-parse HEAD^)" == "$CANDIDATE_SHA" ]]
[[ "$(git -C "$LIFECYCLE" rev-parse v9.8.7)" == "$CANDIDATE_SHA" ]]

REMOTE="$WORK/release-remote.git"
git init --bare -q "$REMOTE"
git -C "$LIFECYCLE" remote add origin "$REMOTE"
git -C "$LIFECYCLE" push -q origin "$CANDIDATE_SHA:refs/heads/main"
[[ "$(git --git-dir="$REMOTE" rev-parse refs/heads/main)" == "$CANDIDATE_SHA" ]]
git -C "$LIFECYCLE" push -q origin "$CONTINUATION_SHA:refs/heads/main"
[[ "$(git --git-dir="$REMOTE" rev-parse refs/heads/main)" == "$CONTINUATION_SHA" ]]
[[ "$(git -C "$LIFECYCLE" rev-parse v9.8.7)" == "$CANDIDATE_SHA" ]]

# A moved main must reject the normal non-force continuation push.
RACE="$WORK/race"
cp -a "$WORK/dev-source" "$RACE"
php "$ROOT/scripts/release/prepare-candidate.php" --root="$RACE" --version=9.8.7 --date=2030-01-02 >/dev/null
git -C "$RACE" init -q
git -C "$RACE" config user.name release-test
git -C "$RACE" config user.email release-test@example.invalid
git -C "$RACE" add .
git -C "$RACE" commit -q -m candidate
RACE_CANDIDATE="$(git -C "$RACE" rev-parse HEAD)"
git -C "$RACE" tag v9.8.7 "$RACE_CANDIDATE"
RACE_REMOTE="$WORK/race-remote.git"
git init --bare -q "$RACE_REMOTE"
git -C "$RACE" remote add origin "$RACE_REMOTE"
git -C "$RACE" push -q origin "$RACE_CANDIDATE:refs/heads/main"
php "$ROOT/scripts/release/prepare-development-continuation.php" --root="$RACE" --released-version=9.8.7 >/dev/null
git -C "$RACE" add gravity-presentation-profiles.php src/GravityForms/AddOn.php
git -C "$RACE" commit -q -m continuation
RACE_CONTINUATION="$(git -C "$RACE" rev-parse HEAD)"
git -C "$RACE" branch continuation "$RACE_CONTINUATION"
git -C "$RACE" checkout -q -b concurrent "$RACE_CANDIDATE"
echo concurrent > "$RACE/concurrent-main-move.txt"
git -C "$RACE" add concurrent-main-move.txt
git -C "$RACE" commit -q -m concurrent-main-move
MOVED_MAIN="$(git -C "$RACE" rev-parse HEAD)"
git -C "$RACE" push -q origin HEAD:refs/heads/main
expect_fail git -C "$RACE" push origin "$RACE_CONTINUATION:refs/heads/main"
[[ "$(git --git-dir="$RACE_REMOTE" rev-parse refs/heads/main)" == "$MOVED_MAIN" ]]
[[ "$(git -C "$RACE" rev-parse v9.8.7)" == "$RACE_CANDIDATE" ]]

WORKFLOW="$ROOT/.github/workflows/release.yml"
grep -Fq 'cancel-in-progress: false' "$WORKFLOW"
grep -Fq "github.event_name == 'workflow_dispatch' && inputs.mode == 'publish'" "$WORKFLOW"
grep -Fq 'GPP_RELEASE_ADMIN_READ_TOKEN' "$WORKFLOW"
grep -Fq 'ref: ${{ github.sha }}' "$WORKFLOW"
grep -Fq 'prepare-development-continuation.php' "$WORKFLOW"
grep -Fq 'GPP_RELEASE_PUBLISHED_AND_VERIFIED' "$WORKFLOW"
if grep -Fq 'pull_request_target:' "$WORKFLOW"; then
    echo 'Release workflow must not use pull_request_target.' >&2
    exit 1
fi

grep -Fq 'workflow_dispatch:' "$ROOT/.github/workflows/ci.yml"

# A development CI/dry-run must also run the SAME contract and license tests
# on a locally committed production-versioned candidate before any Owner publish.
# Actual candidate CI already exercises that branch directly and never recurses.
if [[ "$CURRENT_SOURCE_VERSION" == '0.0.0-dev' ]]; then
    bash "$ROOT/tests/release/candidate-source-contract-regression.sh"
fi
printf 'GPP_RELEASE_CONTRACT_TESTS_PASS zip_sha256=%s candidate=%s continuation=%s\n' "$SHA_RELATIVE" "$CANDIDATE_SHA" "$CONTINUATION_SHA"
