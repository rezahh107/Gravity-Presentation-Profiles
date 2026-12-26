<?php
// Synthetic host doubles only: proves ordering and fail-closed behavior, not a real host.
$script = __DIR__ . '/complete-host-installation.php';
if ( isset( $argv[1] ) ) {
    $scenario = $argv[1];
    $options  = array();
    function get_option( $name ) { return $GLOBALS['options'][ $name ] ?? false; }
    function update_option( $name, $value ) {
        if ( 'stuck' === $GLOBALS['scenario'] && false === $value ) { return false; }
        $GLOBALS['options'][ $name ] = $value;
        return true;
    }
    if ( 'no-host' !== $scenario ) {
        class GFForms { public static $version = '3.1.1.1'; }
        class GPP_Test_Forms_Upgrade {
            public function maybe_upgrade() {
                if ( 'forms-setup-incomplete' === $GLOBALS['scenario'] ) { return; }
                update_option( 'rg_form_version', GFForms::$version );
                update_option( 'gform_pending_installation', true );
            }
        }
        function gf_upgrade() { static $u; return $u ??= new GPP_Test_Forms_Upgrade(); }
    }
    if ( 'forms-only' !== $scenario ) {
        define( 'GRAVITY_FLOW_VERSION', '3.1.0' );
        class GPP_Test_Flow {
            public function setup() {
                if ( 'flow-setup-incomplete' === $GLOBALS['scenario'] || get_option( 'gravityformsaddon_gravityflow_version' ) ) { return; }
                update_option( 'gravityflow_pending_installation', true );
                update_option( 'gravityformsaddon_gravityflow_version', GRAVITY_FLOW_VERSION );
            }
        }
        function gravity_flow() { static $f; return $f ??= new GPP_Test_Flow(); }
    }
    require $script;
    if ( 'forms-only' !== $scenario ) { gravity_flow()->setup(); }
    echo json_encode( $options );
    exit( 0 );
}

$run = static function ( $scenario ) {
    exec( escapeshellarg( PHP_BINARY ) . ' ' . escapeshellarg( __FILE__ ) . ' ' . escapeshellarg( $scenario ) . ' 2>&1', $lines, $status );
    return array( $status, implode( "\n", $lines ) );
};
$check = static function ( $ok, $message ) { if ( ! $ok ) { fwrite( STDERR, "FAIL {$message}\n" ); exit( 1 ); } };

list( $status, $output ) = $run( 'pair' );
$check( 0 === $status && str_contains( $output, '"gform_pending_installation":false' ) && str_contains( $output, '"gravityflow_pending_installation":false' ), 'both wizards complete and stay complete: ' . $output );
$check( ! preg_match( '/_key|license_details/', $output ), 'no license state is written' );
list( $status, $output ) = $run( 'forms-only' );
$check( 0 === $status && ! str_contains( $output, 'gravityflow' ), 'Forms-only host: ' . $output );
foreach ( array( 'no-host' => 'not active', 'forms-setup-incomplete' => 'Forms setup did not finish', 'flow-setup-incomplete' => 'Flow setup did not finish', 'stuck' => 'still pending' ) as $scenario => $needle ) {
    list( $status, $output ) = $run( $scenario );
    $check( 1 === $status && str_contains( $output, $needle ), "{$scenario}: {$output}" );
}
echo "GPP_HOST_INSTALLATION_CONTRACT_PASS scenarios=6 synthetic_host=true\n";
