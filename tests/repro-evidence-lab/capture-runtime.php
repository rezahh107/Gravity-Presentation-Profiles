<?php
if ( ! defined( 'ABSPATH' ) ) { exit( 1 ); }
global $wpdb;
$artifact_dir = getenv( 'WU21_ARTIFACT_DIR' );
$repo = getenv( 'GITHUB_WORKSPACE' );
$config_path = $repo . '/tests/repro-evidence-lab/lab-config.json';
$workflow_path = $repo . '/.github/workflows/wu21-repro-evidence-lab.yml';
$gf_zip = getenv( 'WU21_GF_ZIP' );
$flow_zip = getenv( 'WU21_FLOW_ZIP' );
$gf = get_file_data( WP_PLUGIN_DIR . '/gravityforms/gravityforms.php', array( 'Version' => 'Version' ) );
$flow = get_file_data( WP_PLUGIN_DIR . '/gravityflow/gravityflow.php', array( 'Version' => 'Version' ) );
require_once $repo . '/tests/repro-evidence-lab/selected-package.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
if (!is_plugin_active('gravityforms/gravityforms.php') || !is_plugin_active('gravityflow/gravityflow.php') || !class_exists('GFAPI') || !class_exists('GFForms') || GFForms::$version !== $gf['Version'] || !defined('GRAVITY_FLOW_VERSION') || GRAVITY_FLOW_VERSION !== $flow['Version']) { throw new RuntimeException('Selected Gravity packages are not active with the observed runtime identity.'); }
$gf_identity = gpp_package_runtime_identity($repo, 'gravityforms', $gf_zip, $gf['Version'], gpp_package_json($artifact_dir . '/gravityforms-acquisition.json'));
$flow_identity = gpp_package_runtime_identity($repo, 'gravityflow', $flow_zip, $flow['Version'], gpp_package_json($artifact_dir . '/gravityflow-acquisition.json'));
// Bind the loaded public API classes to the verified installed directory.
foreach (['GFForms'=>'gravityforms/gravityforms.php','GFAPI'=>'gravityforms/includes/api.php','Gravity_Flow_API'=>'gravityflow/includes/class-api.php'] as $class=>$relative) {
    if (!class_exists($class) || realpath((new ReflectionClass($class))->getFileName()) !== realpath(WP_PLUGIN_DIR.'/'.$relative)) {
        throw new RuntimeException('Loaded Gravity class origin mismatch: '.$class);
    }
}
foreach (['gravityforms'=>&$gf_identity,'gravityflow'=>&$flow_identity] as $id=>&$identity) {
    $tree = gpp_package_json($artifact_dir.'/'.$id.'-installed-tree.json');
    if (($tree['status'] ?? null) !== 'PASS' || ($tree['plugin'] ?? null) !== $id ||
        ($tree['archive_sha256'] ?? null) !== $identity['zip_sha256'] ||
        ($tree['profile_sha256'] ?? null) !== $identity['profile_sha256'] ||
        ($tree['scope'] ?? null) !== 'ALL_REGULAR_FILES_AT_CAPTURE' ||
        !is_int($tree['file_count'] ?? null) || $tree['file_count'] < 1 ||
        !preg_match('/^[a-f0-9]{64}$/D', $tree['tree_sha256'] ?? '')) {
        throw new RuntimeException('Installed package tree identity mismatch: '.$id);
    }
    $identity['installed_tree'] = $tree;
}
unset($identity);
$runtime = array(
    'package_intent' => gpp_package_intent(),
    'captured_at_utc' => gmdate( 'c' ),
    'wordpress' => array(
        'version' => get_bloginfo( 'version' ),
        'permalink_structure' => (string) get_option( 'permalink_structure' ),
        'rest_route_prefix' => rest_get_url_prefix(),
        'template' => (string) get_option( 'template' ),
        'stylesheet' => (string) get_option( 'stylesheet' ),
    ),
    'php' => array( 'version' => PHP_VERSION ),
    'database' => array( 'reported_version' => $wpdb->db_version() ),
    'plugins' => array(
        'gravity_forms' => $gf_identity,
        'gravity_flow' => $flow_identity,
    ),
    'repository' => array(
        'full_name' => getenv( 'GITHUB_REPOSITORY' ),
        'commit_sha' => getenv( 'GPP_WU21_REPOSITORY_SHA' ),
    ),
    'workflow' => array(
        'job' => getenv('GITHUB_JOB'),
        'path' => '.github/workflows/wu21-repro-evidence-lab.yml',
        'definition_sha256' => hash_file( 'sha256', $workflow_path ),
        'run_id' => getenv( 'GITHUB_RUN_ID' ),
        'run_attempt' => getenv( 'GITHUB_RUN_ATTEMPT' ),
        'event_name' => getenv( 'GITHUB_EVENT_NAME' ),
        'ref' => getenv( 'GITHUB_REF' ),
        'server_url' => getenv( 'GITHUB_SERVER_URL' ),
    ),
    'configuration' => array(
        'path' => 'tests/repro-evidence-lab/lab-config.json',
        'sha256' => hash_file( 'sha256', $config_path ),
    ),
);
$encoded = json_encode($runtime, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n";
if (file_put_contents($artifact_dir.'/runtime.json', $encoded) !== strlen($encoded)) {
    throw new RuntimeException('Runtime evidence write failed.');
}
echo json_encode( $runtime, JSON_UNESCAPED_SLASHES ) . "\n";
