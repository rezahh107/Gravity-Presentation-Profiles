<?php

require_once __DIR__ . '/../helpers.php';
require_once __DIR__ . '/../../src/Autoloader.php';

\GravityPresentationProfiles\Autoloader::register();

$GLOBALS['gpp_help_test_locale'] = 'en_US';
function determine_locale() { return $GLOBALS['gpp_help_test_locale']; }
function esc_html__( $string, $domain ) { return $string; }

function gpp_help_render( $locale ) {
    $GLOBALS['gpp_help_test_locale'] = $locale;
    ob_start();
    \GravityPresentationProfiles\GravityForms\InPluginHelp::render();
    return ob_get_clean();
}

$en = gpp_help_render( 'en_US' );
$fa = gpp_help_render( 'fa_IR' );
gpp_assert_true( strpos( $en, 'data-gpp-help-locale="en_US"' ) !== false, 'English help must select bundled English content.' );
gpp_assert_true( strpos( $fa, 'data-gpp-help-locale="fa_IR"' ) !== false, 'Persian help must select bundled Persian content.' );
gpp_assert_true( strpos( $en, 'dir="ltr"' ) !== false && strpos( $fa, 'dir="rtl"' ) !== false, 'Language direction must follow the chosen locale.' );

preg_match_all( '/<summary id="(gpp-help-[a-z-]+)">/', $en, $a );
preg_match_all( '/<summary id="(gpp-help-[a-z-]+)">/', $fa, $b );
gpp_assert_same( $a[1], $b[1], 'Both guides must expose exactly the same topic identifiers.' );
gpp_assert_same( 18, count( $a[1] ), 'Every inventoried help topic must be shipped.' );
foreach ( $a[1] as $id ) {
    gpp_assert_true( strpos( $en, 'href="#' . $id . '"' ) !== false && strpos( $fa, 'href="#' . $id . '"' ) !== false, 'Topic navigation must use real local anchors.' );
}
gpp_assert_true( strpos( $en, '<code dir="ltr">' ) !== false && strpos( $fa, '<code dir="ltr">' ) !== false, 'Mixed-direction technical identifiers must preserve LTR direction.' );
gpp_assert_true( strpos( $fa, 'بستر نگاشت' ) !== false && strpos( $en, 'binding' ) !== false, 'Both language documents must explain operational bindings.' );
gpp_assert_same( $en, gpp_help_render( 'de_DE' ), 'Unshipped locale must use truthful English fallback.' );

/* GPP-22: the shipped v0.7.0 Inbox 2 surfaces must be discoverable in both guides. */
foreach ( array( $en, $fa ) as $guide ) {
    gpp_assert_true( preg_match( '/<summary id="gpp-help-inbox-two">.*?<\/details>/s', $guide, $topic ) === 1, 'Inbox 2 must have a dedicated local help topic.' );
    foreach ( array( '[gpp_inbox_2 form="11" native_page="42"]', 'GPP — Inbox 2', 'Gravity Forms form ID', 'Published Native Gravity Flow Inbox page ID', 'Inbox source' ) as $contract ) {
        gpp_assert_true( strpos( $topic[0], $contract ) !== false, 'Inbox 2 help must explain actual setup identifiers: ' . $contract );
    }
}



$schema = \GravityPresentationProfiles\Core\Portable\VisualProfilePackageV11::schemaDefinition();
foreach ( $schema['presentation'] as $group => $fields ) {
    foreach ( array_keys( $fields ) as $preference ) {
        $token = '<code dir="ltr">' . $group . '.' . $preference . '</code>';
        gpp_assert_true( strpos( $en, $token ) !== false && strpos( $fa, $token ) !== false, 'Both guides must list the exact authorable preference: ' . $group . '.' . $preference );
    }
}
foreach ( $schema['capabilities'] as $capability ) {
    gpp_assert_true( strpos( $en, $capability ) !== false && strpos( $fa, $capability ) !== false, 'Both guides must name supported capability: ' . $capability );
}

$root = dirname( __DIR__, 2 );
$catalog = $root . '/languages/gravity-presentation-profiles-fa_IR.mo';
gpp_assert_true( is_readable( $catalog ), 'Compiled Persian MO must be present in repository sources.' );
$raw = file_get_contents( $catalog );
$header = unpack( 'Vmagic/Vrevision/Vcount/Vorig/Vtrans/Vhash_size/Vhash_off', substr( $raw, 0, 28 ) );
gpp_assert_same( 0x950412de, $header['magic'], 'MO binary must be a valid little-endian gettext file.' );
gpp_assert_true( $header['count'] >= 180, 'Admin gettext catalog should cover actual shipped UI, not only a couple of labels.' );
$entries = array();
for ( $i = 0; $i < $header['count']; $i++ ) {
    $id_row = unpack( 'Vlength/Voffset', substr( $raw, $header['orig'] + $i * 8, 8 ) );
    $val_row = unpack( 'Vlength/Voffset', substr( $raw, $header['trans'] + $i * 8, 8 ) );
    $key = substr( $raw, $id_row['offset'], $id_row['length'] );
    $value = substr( $raw, $val_row['offset'], $val_row['length'] );
    $entries[ $key ] = $value;
}
foreach ( array( 'Declarative Profile Packages', 'Profile Package JSON', 'Product Guide', 'In-plugin help', 'Save Entry Detail mappings', 'Current / Safe — stable design' ) as $key ) {
    gpp_assert_true( isset( $entries[ $key ] ) && preg_match( '/[\x{0600}-\x{06FF}]/u', $entries[ $key ] ), 'MO must contain real Persian translation for ' . $key );
}
gpp_assert_same( 'ذخیره یک‌باره نگاشت‌های جزئیات پرونده', $entries['Save Entry Detail mappings'], 'Owner-approved Persian save wording must survive migration to native gettext.' );
gpp_assert_true( strpos( $entries[''], 'charset=UTF-8' ) !== false, 'MO must declare UTF-8.' );
gpp_assert_same( 'خواندن مطمئن فرم متصل ممکن نبود. هیچ نگاشت تازه‌ای فعال نشد. Gravity Forms را بررسی کنید و دوباره تلاش کنید.', $entries['The bound form could not be read reliably. No new binding was activated. Check Gravity Forms and retry.'] ?? null, 'Confirm host-observation failure has exact actionable Persian translation.' );
gpp_assert_same( 'خواندن فرم تنظیم‌شده برای حفظ آمادگی Inbox ممکن نبود. هیچ نگاشت تازه‌ای فعال نشد. فرم را بررسی کنید و پس از در دسترس شدن میزبان دوباره تلاش کنید.', $entries['The configured form could not be read for retained Inbox availability. No new binding was activated. Check the form and retry after the host is available.'] ?? null, 'Clear host-observation failure has exact actionable Persian translation.' );

// Independent expectations from S02 consolidated review 026; neither the
// product mapper nor the catalog generates these expected texts.
$expected = json_decode( file_get_contents( $root . '/tests/fixtures/gpp18-s02-localization.json' ), true );
$po = file_get_contents( $root . '/languages/gravity-presentation-profiles-fa_IR.po' );
$GLOBALS['gpp_s02_catalog'] = $entries;
$GLOBALS['gpp_s02_locale'] = 'en_US';
function __( $text, $domain ) {
    if ( 'gravity-presentation-profiles' !== $domain ) return $text;
    return 'fa_IR' === $GLOBALS['gpp_s02_locale'] ? ( $GLOBALS['gpp_s02_catalog'][ $text ] ?? $text ) : $text;
}
foreach ( $expected as $id => $row ) {
    gpp_assert_same( $row['fa'], $entries[ $row['en'] ] ?? null, 'S02 compiled translation ' . $id );
    gpp_assert_true( false !== strpos( $po, 'msgid ' . json_encode( $row['en'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) . "\nmsgstr " . json_encode( $row['fa'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) ), 'S02 source catalog translation ' . $id );
    if ( in_array( $id, array( 'L01', 'L02', 'L03', 'L04' ), true ) ) continue;
    $error = new \GravityPresentationProfiles\Core\Lifecycle\LifecycleException( 'fixture_reason', $row['en'] );
    foreach ( array( 'en_US' => 'en', 'fa_IR' => 'fa' ) as $locale => $language ) {
        $GLOBALS['gpp_s02_locale'] = $locale;
        gpp_assert_same( $row[ $language ], \GravityPresentationProfiles\GravityForms\AdminBindingMessages::message( $error ), 'S02 dynamic admin translation ' . $id . ' ' . $locale );
        gpp_assert_same( 'fixture_reason', $error->reasonCode(), 'Core error reason must be unchanged' );
        gpp_assert_same( $row['en'], $error->getMessage(), 'Core diagnostic message must be unchanged' );
    }
}
gpp_assert_same( 'Unrelated diagnostic', \GravityPresentationProfiles\GravityForms\AdminBindingMessages::message( new \GravityPresentationProfiles\Core\Lifecycle\LifecycleException( 'unrelated', 'Unrelated diagnostic' ) ), 'Unadmitted diagnostics must remain unchanged' );
echo "GPP18_S02_CATALOG_AND_DYNAMIC_MESSAGES_PASS\n";
echo "IN_PLUGIN_HELP_LOCALIZATION_PASS\n";
