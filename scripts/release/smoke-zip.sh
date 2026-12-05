#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "${1:-.}" && pwd -P)"
ZIP="${2:-}"
WP_PATH="${3:-/tmp/gpp-release-wordpress}"
DB_NAME="${GPP_RELEASE_DB_NAME:-wordpress}"
DB_USER="${GPP_RELEASE_DB_USER:-root}"
DB_PASS="${GPP_RELEASE_DB_PASS:-gpp-release-root}"
DB_HOST="${GPP_RELEASE_DB_HOST:-127.0.0.1:3306}"
BASE_URL="${GPP_RELEASE_BASE_URL-http://127.0.0.1:8090}"
LAB_CONFIG="$ROOT/tests/repro-evidence-lab/lab-config.json"
# Release smoke always uses the deliberate baseline profile, never PR exploration.
export WU21_PACKAGE_INTENT=baseline

source "$ROOT/scripts/release/release-lib.sh"
SMOKE_ENDPOINT="$(release_parse_smoke_endpoint "$BASE_URL")"
IFS=$'\t' read -r SERVER_HOST SERVER_PORT <<<"$SMOKE_ENDPOINT"

[[ -f "$ZIP" ]] || { echo "Missing release ZIP: $ZIP" >&2; exit 1; }
[[ -f "$LAB_CONFIG" ]] || { echo "Missing pinned runtime config: $LAB_CONFIG" >&2; exit 1; }

json_value() {
    local expression="$1"
    php -r '$d=json_decode(file_get_contents($argv[1]),true); $v=$d; foreach(explode(".",$argv[2]) as $k){$v=$v[$k]??null;} if($v===null){exit(2);} echo is_scalar($v)?$v:json_encode($v);' "$LAB_CONFIG" "$expression"
}

WP_VERSION="$(json_value wordpress.version)"
WPCLI_URL="$(json_value wp_cli.url)"
WPCLI_SHA="$(json_value wp_cli.sha256)"
GF_VERSION="$(php "$ROOT/tests/repro-evidence-lab/selected-package.php" version "$ROOT" gravityforms unused)"
FLOW_VERSION="$(php "$ROOT/tests/repro-evidence-lab/selected-package.php" version "$ROOT" gravityflow unused)"
ZIP_SHA_BEFORE="$(sha256sum "$ZIP" | awk '{print $1}')"

WORK="$(mktemp -d)"
SERVER_PID=""
cleanup() {
    if [[ -n "$SERVER_PID" ]]; then
        kill "$SERVER_PID" >/dev/null 2>&1 || true
        wait "$SERVER_PID" >/dev/null 2>&1 || true
    fi
    rm -rf "$WORK"
}
trap cleanup EXIT
WPCLI="$WORK/wp-cli.phar"
mkdir -p "$WORK/packages" "$ROOT/build/release/selected-smoke-evidence"
# Separate every invocation (dry-run, prepublish, last-mile, recovery, local).
# Failed or repeated runs cannot replace a prior receipt/evidence directory.
SMOKE_EVIDENCE="$(mktemp -d "$ROOT/build/release/selected-smoke-evidence/capture-XXXXXXXX")"

curl -L --fail --retry 3 -o "$WPCLI" "$WPCLI_URL"
echo "$WPCLI_SHA  $WPCLI" | sha256sum -c -
rm -rf "$WP_PATH"
mkdir -p "$WP_PATH"
php "$WPCLI" core download --path="$WP_PATH" --version="$WP_VERSION" --force
php "$WPCLI" config create --path="$WP_PATH" --dbname="$DB_NAME" --dbuser="$DB_USER" --dbpass="$DB_PASS" --dbhost="$DB_HOST" --skip-check
php "$WPCLI" core install --path="$WP_PATH" --url="$BASE_URL" --title='GPP Release ZIP Smoke' --admin_user=release_admin --admin_password='gpp-release-smoke-2026' --admin_email='release@example.invalid' --skip-email

GPP_SELECTED_CONSUMER_CONTEXT=release-smoke bash "$ROOT/tests/repro-evidence-lab/selected-consumer-packages.sh" install "$ROOT" "$WP_PATH" "$WPCLI" "$WORK/packages" "$SMOKE_EVIDENCE" gravityforms gravityflow

php "$WPCLI" plugin install "$ZIP" --path="$WP_PATH" --force
php "$WPCLI" plugin activate gravityforms gravityflow gravity-presentation-profiles --path="$WP_PATH"
GPP_SELECTED_CONSUMER_CONTEXT=release-smoke bash "$ROOT/tests/repro-evidence-lab/selected-consumer-packages.sh" capture "$ROOT" "$WP_PATH" "$WPCLI" "$WORK/packages" "$SMOKE_EVIDENCE" gravityforms gravityflow
php "$WPCLI" plugin is-active gravity-presentation-profiles --path="$WP_PATH"
php "$WPCLI" --path="$WP_PATH" eval '
if (!class_exists("GravityPresentationProfiles\\Bootstrap")) { fwrite(STDERR,"Bootstrap missing\n"); exit(1); }
if (!class_exists("GravityPresentationProfiles\\GravityForms\\AddOn")) { fwrite(STDERR,"Add-On integration missing\n"); exit(1); }
$registry = \GravityPresentationProfiles\ProfileCatalog::create();
$profile = $registry->get("srwf-registration");
if (!$profile || $profile->assetPath() !== "profiles/srwf/registration/profile.css") { fwrite(STDERR,"Representative production profile unavailable\n"); exit(1); }
echo "GPP_RELEASE_RUNTIME_ASSERT_PASS\n";
'

# Behavioral Production Reachability extends this exact installed-ZIP runtime.
# The test harness remains outside the installed plugin and is forbidden from
# manufacturing GPP lifecycle state directly.
BEHAVIOR_DIR="$ROOT/build/release/behavioral-production-reachability"
rm -rf "$BEHAVIOR_DIR"
mkdir -p "$BEHAVIOR_DIR"
printf 'GPP_RELEASE_SMOKE_ENDPOINT base_url=%s bind_host=%s bind_port=%s\n' "$BASE_URL" "$SERVER_HOST" "$SERVER_PORT"
php "$WPCLI" server --path="$WP_PATH" --host="$SERVER_HOST" --port="$SERVER_PORT" >"$WORK/wp-server.log" 2>&1 &
SERVER_PID=$!
for i in $(seq 1 30); do
    if curl -fsS "$BASE_URL/wp-login.php" >/dev/null; then
        break
    fi
    if [[ "$i" -eq 30 ]]; then
        cat "$WORK/wp-server.log" >&2
        exit 1
    fi
    sleep 1
done

bash "$ROOT/tests/release/run-behavioral-production-reachability.sh" \
    "$ROOT" "$ZIP" "$WPCLI" "$WP_PATH" "$BASE_URL" "$BEHAVIOR_DIR"
php "$ROOT/tests/release/validate-connected-entry-detail.php" "$BEHAVIOR_DIR"
cp "$BEHAVIOR_DIR/behavioral-production-reachability.json" "$ROOT/build/release/behavioral-production-reachability.json"
php "$ROOT/scripts/release/write-smoke-package-binding.php" "$ROOT" "$ZIP" "$ZIP_SHA_BEFORE" "$SMOKE_EVIDENCE" "$BEHAVIOR_DIR"

echo "GPP_RELEASE_BEHAVIORAL_EVIDENCE=$ROOT/build/release/behavioral-production-reachability.json"
printf 'GPP_RELEASE_ZIP_SMOKE_PASS wordpress=%s gravity_forms=%s gravity_flow=%s\n' "$WP_VERSION" "$GF_VERSION" "$FLOW_VERSION"
