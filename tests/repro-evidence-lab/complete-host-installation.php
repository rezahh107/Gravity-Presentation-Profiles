<?php
/**
 * Run with `wp eval-file` after the host plugins are activated.
 *
 * A fresh, unlicensed host keeps its installation wizard pending and shows it
 * instead of its admin pages. This records the wizard's own completed state
 * (Gravity_Flow_Installation_Wizard::complete_installation() and the Gravity
 * Forms equivalent) for a disposable lab, without creating the wizard's
 * optional front-end pages. It never sets, fakes or claims a license.
 */

$gpp_fail = static function ( $message ) {
    fwrite( STDERR, "GPP_HOST_INSTALLATION_FAIL: {$message}\n" );
    exit( 1 );
};

if ( ! class_exists( 'GFForms' ) || ! function_exists( 'gf_upgrade' ) || ! is_callable( array( gf_upgrade(), 'maybe_upgrade' ) ) ) {
    $gpp_fail( 'Gravity Forms is not active or its installer is unavailable.' );
}

// Finish host setup first: a later setup would mark the wizard pending again.
gf_upgrade()->maybe_upgrade();
if ( (string) get_option( 'rg_form_version' ) !== (string) GFForms::$version ) {
    $gpp_fail( 'Gravity Forms setup did not finish.' );
}
$gpp_pending = array( 'gform_pending_installation' );

if ( defined( 'GRAVITY_FLOW_VERSION' ) ) {
    if ( ! function_exists( 'gravity_flow' ) || ! is_callable( array( gravity_flow(), 'setup' ) ) ) {
        $gpp_fail( 'Gravity Flow is active but its installer is unavailable.' );
    }
    gravity_flow()->setup();
    if ( (string) get_option( 'gravityformsaddon_gravityflow_version' ) !== (string) GRAVITY_FLOW_VERSION ) {
        $gpp_fail( 'Gravity Flow setup did not finish.' );
    }
    $gpp_pending[] = 'gravityflow_pending_installation';
}

foreach ( $gpp_pending as $gpp_option ) {
    update_option( $gpp_option, false );
    if ( get_option( $gpp_option ) ) {
        $gpp_fail( "{$gpp_option} is still pending." );
    }
}

echo 'GPP_HOST_INSTALLATION_COMPLETE wizards=' . implode( ',', $gpp_pending ) . ' license=UNCHANGED' . PHP_EOL;
