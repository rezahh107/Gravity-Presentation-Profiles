<?php
/** Same-database previous-code → candidate qualification, disposable WU21 only. */
if ( ! defined( 'ABSPATH' ) ) exit( 1 );

use GravityPresentationProfiles\Core\Lifecycle\BindingSetLifecycle;
use GravityPresentationProfiles\Core\Lifecycle\EvidenceReferenceGate;
use GravityPresentationProfiles\Core\Lifecycle\VisualPackageLifecycle;
use GravityPresentationProfiles\Core\Lifecycle\WordPressOptionStateStore;
use GravityPresentationProfiles\Core\Lifecycle\AdminBindingEvidenceStore;
use GravityPresentationProfiles\GravityForms\BindingRepairService;
use GravityPresentationProfiles\GravityForms\InboxSetupService;
use GravityPresentationProfiles\GravityForms\OperationsSetupService;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxPresentationModel;
use GravityPresentationProfiles\SRWF\GravityFlow\PrintDossierPresentationModel;

$check = static function ( $ok, $reason ) { if ( ! $ok ) throw new RuntimeException( 'GPP18_UPGRADE: ' . $reason ); };
$phase = getenv( 'GPP18_UPGRADE_PHASE' );
$manifest = get_option( 'gpp_wu21_fixture_manifest', false );
$check( '/tmp/wu21-wordpress' === getenv( 'WU21_WP_PATH' )
    && '127.0.0.1' === wp_parse_url( home_url(), PHP_URL_HOST )
    && is_array( $manifest ) && 'SYNTHETIC_NON_PII' === $manifest['data_class']
    && in_array( $phase, array( 'prior', 'candidate', 'restore' ), true ), 'disposable host required' );
$key = 'gpp18_wu21_upgrade_backup';
$backup = get_option( $key, false );
if ( 'restore' === $phase && false === $backup ) { echo "GPP18_UPGRADE_RESTORE_NOT_NEEDED\n"; return; }
$lc = new BindingSetLifecycle( new WordPressOptionStateStore( BindingSetLifecycle::OPTION_NAME ), new EvidenceReferenceGate( array() ) );
$visual = new VisualPackageLifecycle( new WordPressOptionStateStore( VisualPackageLifecycle::OPTION_NAME ) );
$repair = BindingRepairService::forWordPress();
$context = static function ( $id ) { return OperationsSetupService::forWordPress()->bindingContext( $id ); };
$active = static function ( $id ) use ( $lc, $context, $check ) {
    $result = $lc->resolve( $context( $id ) );
    $check( is_array( $result ), 'missing active context' );
    return $result;
};
$request = static function ( $id, $slot ) use ( $lc, $context, $active ) {
    $a = $active( $id );
    return array( 'context_key' => $lc->contextKey( $context( $id ) ),
        'binding_set_id' => $a['binding_set_id'], 'binding_set_version' => $a['binding_set_version'],
        'semantic_slot_key' => $slot );
};
$export_hash = static function ( $a ) use ( $lc ) { return hash( 'sha256', $lc->export( $a['binding_set_id'], $a['binding_set_version'] ) ); };
$observe = static function ( $fid ) use ( $check, $lc, $active, $visual, $manifest, $export_hash ) {
    $a = $active( $fid );
    $s = $lc->snapshot();
    $artifact = $s['installed'][ $a['binding_set_id'] ][ $a['binding_set_version'] ]['artifact'];
    $vs = $visual->snapshot();
    $ip = $visual->resolve( 'gravity_flow.inbox' );
    $pp = $visual->resolve( 'print.dossier' );
    $check( is_array( $ip ) && is_array( $pp ), 'visual profile missing' );
    $slots = static function ( $p ) use ( $vs ) { return $vs['installed'][ $p['package_id'] ][ $p['package_version'] ]['artifact']['semantic_slots']; };
    $entry = null;
    foreach ( $manifest['entry_records'] as $record ) {
        if ( $fid === (int) $record['form_id'] ) { $entry = GFAPI::get_entry( (int) $record['entry_id'] ); break; }
    }
    $check( is_array( $entry ) && $fid === (int) $entry['form_id'], 'native synthetic entry missing' );
    $inbox = new InboxPresentationModel( $visual->effectiveProfile( 'gravity_flow.inbox' ), array( $artifact ), $slots( $ip ) );
    $print = new PrintDossierPresentationModel( $visual->effectiveProfile( 'print.dossier' ), array( $artifact ), $slots( $pp ) );
    $member = static function ( $uid ) use ( $check, $fid ) {
        $total = 0;
        $rows = Gravity_Flow_API::get_inbox_entries( array( 'filter_key' => 'workflow_user_id_' . (int) $uid,
            'user_id' => (int) $uid, 'form_id' => $fid, 'paging' => array( 'page_size' => 100 ) ), $total );
        $check( is_array( $rows ) && count( $rows ) === (int) $total, 'native membership oracle incomplete' );
        $ids = array_map( 'intval', array_column( $rows, 'id' ) ); sort( $ids, SORT_NUMERIC ); return $ids;
    };
    $step = ( new Gravity_Flow_API( $fid ) )->get_current_step( $entry );
    $operator = $member( $manifest['operator']['id'] );
    $viewer = $member( $manifest['viewer']['id'] );
    $check( $step && in_array( (int) $entry['id'], $operator, true ) && ! in_array( (int) $entry['id'], $viewer, true ), 'native authorization fixture changed' );
    return array( 'active' => $a, 'hash' => $export_hash( $a ), 'ready' => $inbox->presentationReadiness( $entry )['ready'],
        'print_map' => $print->printOptionMap( $entry, 'student.gender' ), 'native_operator_ids' => $operator,
        'native_viewer_ids' => $viewer, 'step' => (int) $step->get_id(), 'visual_activations' => $vs['activations'] );
};
$qualify = static function ( $id ) use ( $check, $observe ) {
    $result = InboxSetupService::forWordPress()->initialize( array( 'form_id' => $id ) );
    $check( InboxSetupService::STATUS_COMPLETED === $result['status'] && $observe( $id )['ready'], 'explicit requalification failed' );
};
$print_edit = static function ( $id, $confirm ) use ( $request, $lc, $repair, $check, $observe ) {
    $req = $request( $id, 'student.gender' ) + array( 'canonical_option' => 'female' );
    if ( 'prior' === getenv( 'GPP18_UPGRADE_PHASE' ) ) {
        $result = $confirm ? $repair->confirmPrintOption( $req + array( 'host_raw_value' => 'UPGRADE-F' ) ) : $repair->clearPrintOption( $req );
    } else {
        $rev = $lc->snapshot()['revision'];
        $result = $confirm ? $repair->confirmPrintOption( $req + array( 'host_raw_value' => 'UPGRADE-F' ), $rev ) : $repair->clearPrintOption( $req, $rev );
    }
    $check( ( $confirm ? 'PRINT_OPTION_CONFIRMED' : 'PRINT_OPTION_CLEARED' ) === $result['status'], 'print edit not committed' );
    $o = $observe( $id );
    $check( ( $confirm ? array( 'female' => 'UPGRADE-F' ) : array() ) === $o['print_map'], 'print consumer map mismatch' );
    return $o;
};
if ( 'restore' === $phase ) {
    foreach ( $backup['original'] as $fid => $record ) {
        $now = $active( $fid );
        $old = $record['active'];
        if ( $now !== $old ) $repair->rollback( array( 'context_key' => $lc->contextKey( $context( $fid ) ),
            'binding_set_id' => $old['binding_set_id'], 'binding_set_version' => $old['binding_set_version'],
            'expected_binding_set_id' => $now['binding_set_id'], 'expected_binding_set_version' => $now['binding_set_version'] ),
            $lc->snapshot()['revision'] );
        $check( $active( $fid ) === $old && $export_hash( $old ) === $record['hash'], 'original immutable authority not restored' );
        $updated = GFAPI::update_form( $record['form'] );
        $check( false !== $updated && ! is_wp_error( $updated ), 'form restore failed' );
        $form = GFAPI::get_form( $fid );
        $check( is_array( $form ) && array_map( static function ( $f ) { return (int) $f->id; }, $form['fields'] )
            === array_map( static function ( $f ) { return (int) $f->id; }, $record['form']['fields'] ), 'form restoration not observed' );
    }
    delete_option( $key );
    $check( false === get_option( $key, false ), 'backup cleanup failed' );
    echo "GPP18_UPGRADE_RESTORE_PASS\n";
    return;
}
$plugin = WP_PLUGIN_DIR . '/gravity-presentation-profiles';
$expected_version = 'prior' === $phase ? '9998.0.0' : '9999.0.0';
$header = get_file_data( $plugin . '/gravity-presentation-profiles.php', array( 'version' => 'Version' ) );
$addon = \GravityPresentationProfiles\GravityForms\AddOn::get_instance();
$version = new ReflectionProperty( $addon, '_version' );
$check( ! is_link( $plugin ) && $expected_version === $header['version'] && $expected_version === $version->getValue( $addon )
    && ! file_exists( WPMU_PLUGIN_DIR . '/wu21-lab-plugin.php' ), 'installed runtime identity mismatch' );
$alpha = (int) $manifest['forms'][0]['form_id'];
$beta = (int) $manifest['forms'][1]['form_id'];
if ( 'prior' === $phase ) {
    $check( false === $backup && '27db1d3fee504338b5877d38877dce24828c2f42' === getenv( 'GPP18_UPGRADE_PRIOR_HEAD' ), 'exact previous code identity required' );
    $backup = array( 'original' => array() );
    foreach ( array( $alpha => 'WU21 Alpha Form', $beta => 'WU21 Beta Form' ) as $fid => $title ) {
        $form = GFAPI::get_form( $fid );
        $check( is_array( $form ) && $title === $form['title'] && $observe( $fid )['ready'], 'prior fixture was not qualified' );
        $a = $active( $fid );
        $backup['original'][$fid] = array( 'active' => $a, 'hash' => $export_hash( $a ), 'form' => $form );
    }
    $check( add_option( $key, $backup, '', false ), 'backup creation failed' );
    foreach ( $backup['original'] as $fid => $record ) {
        $form = $record['form'];
        $field_id = 1 + max( array_map( static function ( $f ) { return (int) $f->id; }, $form['fields'] ) );
        $field = GF_Fields::create( array( 'id' => $field_id, 'type' => 'radio', 'label' => 'GPP18 Upgrade Synthetic Gender',
            'enableChoiceValue' => true, 'choices' => array( array( 'text' => 'Synthetic F', 'value' => 'UPGRADE-F' ), array( 'text' => 'Synthetic M', 'value' => 'UPGRADE-M' ) ) ) );
        $check( is_object( $field ), 'native synthetic field unavailable' );
        $form['fields'][] = $field;
        $updated = GFAPI::update_form( $form );
        $check( false !== $updated && ! is_wp_error( $updated ), 'native form update failed' );
        $repair->repairField( $request( $fid, 'student.gender' ) + array( 'field_id' => $field_id ) );
        $check( ! $observe( $fid )['ready'], 'previous-code field mapping did not create expected stale proof' );
        $qualify( $fid );
        $check( $active( $fid ) !== $record['active'], 'previous-code explicit setup did not create prior state' );
    }
    $stale = $print_edit( $beta, true );
    $check( ! $stale['ready'], 'previous-code defect not reproduced; do not assume stale' );
    $backup['prior'] = array( 'qualified' => $observe( $alpha ), 'stale' => $stale,
        'binding_hash' => hash( 'sha256', serialize( $lc->snapshot() ) ),
        'evidence_hash' => hash( 'sha256', serialize( get_option( AdminBindingEvidenceStore::OPTION_NAME ) ) ) );
    $check( $backup['prior']['qualified']['ready'] && update_option( $key, $backup, false ), 'prior snapshot not recorded' );
    echo 'GPP18_PRIOR_STATE_PASS ' . wp_json_encode( $backup['prior'] ) . "\n";
    return;
}
$check( is_array( $backup ) && isset( $backup['prior'] ), 'prior persisted state unavailable' );
$prior = $backup['prior'];
$after_install = array( 'qualified' => $observe( $alpha ), 'stale' => $observe( $beta ),
    'binding_hash' => hash( 'sha256', serialize( $lc->snapshot() ) ),
    'evidence_hash' => hash( 'sha256', serialize( get_option( AdminBindingEvidenceStore::OPTION_NAME ) ) ) );
$check( $after_install === $prior, 'installation changed authoritative state or blessed stale proof' );
echo 'GPP18_UPGRADE_PERSISTED_STATE_PASS ' . wp_json_encode( $after_install ) . "\n";
$stages = array();
$stages['qualified_confirm'] = $print_edit( $alpha, true );
$stages['qualified_clear'] = $print_edit( $alpha, false );
$stages['stale_clear'] = $print_edit( $beta, false );
$check( $stages['qualified_confirm']['ready'] && $stages['qualified_clear']['ready'] && ! $stages['stale_clear']['ready'], 'retained versus stale distinction failed' );
$qualify( $beta );
$stages['explicit_requalification'] = $observe( $beta );
$stages['recovered_confirm'] = $print_edit( $beta, true );
$stages['recovered_clear'] = $print_edit( $beta, false );
$check( $stages['recovered_confirm']['ready'] && $stages['recovered_clear']['ready'], 'recovered proof not preserved' );
foreach ( $stages as $name => $o ) {
    $expected = 0 === strpos( $name, 'qualified_' ) ? $prior['qualified'] : $prior['stale'];
    foreach ( array( 'native_operator_ids', 'native_viewer_ids', 'step', 'visual_activations' ) as $fact ) $check( $expected[$fact] === $o[$fact], 'unrelated native/visual fact changed: ' . $fact );
}
foreach ( $backup['original'] as $fid => $record ) $check( $export_hash( $record['active'] ) === $record['hash'], 'historical immutable export changed' );
$report = array( 'status' => 'PASS', 'prior_head' => getenv( 'GPP18_UPGRADE_PRIOR_HEAD' ), 'candidate_head' => getenv( 'GPP_INBOX2_TESTED_HEAD' ),
    'prior_zip_sha256' => getenv( 'GPP18_UPGRADE_PRIOR_SHA' ), 'candidate_zip_sha256' => getenv( 'GPP18_UPGRADE_CANDIDATE_SHA' ),
    'version_overlay' => array( 'prior' => '9998.0.0', 'candidate' => '9999.0.0' ),
    'runtime' => array( 'wordpress' => get_bloginfo( 'version' ), 'php' => PHP_VERSION, 'gf' => GFForms::$version, 'flow' => GRAVITY_FLOW_VERSION ),
    'prior' => $prior, 'after_install' => $after_install, 'recovery_stages' => $stages,
    'scope' => 'actual same-database WP-CLI installed upgrade and native consumer models; no prior-code browser or production claim' );
$check( false !== file_put_contents( getenv( 'WU21_ARTIFACT_DIR' ) . '/gpp-inbox2-gpp18-upgrade.json', wp_json_encode( $report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) ), 'report write failed' );
echo 'GPP18_UPGRADE_RECOVERY_PASS ' . wp_json_encode( $report ) . "\n";
