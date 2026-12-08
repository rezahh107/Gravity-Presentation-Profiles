<?php
/** Included only by the existing guarded disposable WU21 diagnostics CLI. */
if ( ! defined( 'ABSPATH' ) || ! isset( $action, $backup, $state, $active, $ctx, $reader, $visual, $key ) || 'gpp18-growth' !== $action ) {
    throw new RuntimeException( 'GPP18 isolated option workload requires prepared WU21 control.' );
}
use GravityPresentationProfiles\Core\Lifecycle\BindingSetLifecycle;
use GravityPresentationProfiles\Core\Lifecycle\EvidenceReferenceGate;
use GravityPresentationProfiles\Core\Lifecycle\WordPressOptionStateStore;
use GravityPresentationProfiles\Core\Lifecycle\AdminBindingEvidenceStore;
use GravityPresentationProfiles\GravityForms\BindingRepairService;
use GravityPresentationProfiles\GravityForms\GravityFormsFieldInventory;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxPresentationModel;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxRuntimeEvidence;
use GravityPresentationProfiles\SRWF\GravityFlow\PrintDossierPresentationModel;

if ( WordPressOptionStateStore::isPreviewActive() || empty( $backup['prequalification'] ) ) {
    throw new RuntimeException( 'GPP18 real persistence and actual stale control required.' );
}

$check = static function ( $ok, $message ) { if ( ! $ok ) throw new RuntimeException( 'GPP18 growth: ' . $message ); };
$canonical_evidence = get_option( AdminBindingEvidenceStore::OPTION_NAME );
$check( is_array( $canonical_evidence ), 'canonical evidence unavailable' );
$package_state = $visual->snapshot();
$ip = $visual->resolve( 'gravity_flow.inbox' );
$pp = $visual->resolve( 'print.dossier' );
$entry = GFAPI::get_entry( $backup['entry_id'] );
$check( is_array( $entry ) && is_array( $ip ) && is_array( $pp ), 'consumer prerequisites' );
$inbox_package = $package_state['installed'][ $ip['package_id'] ][ $ip['package_version'] ]['artifact'];
$print_package = $package_state['installed'][ $pp['package_id'] ][ $pp['package_version'] ]['artifact'];
$inbox_profile = $visual->effectiveProfile( 'gravity_flow.inbox' );
$print_profile = $visual->effectiveProfile( 'print.dossier' );
$ready = static function ( $artifact ) use ( $entry, $inbox_profile, $inbox_package ) {
    return ( new InboxPresentationModel( $inbox_profile, array( $artifact ), $inbox_package['semantic_slots'] ) )->presentationReadiness( $entry )['ready'];
};
$print_map = static function ( $artifact ) use ( $entry, $print_profile, $print_package ) {
    return ( new PrintDossierPresentationModel( $print_profile, array( $artifact ), $print_package['semantic_slots'] ) )->printOptionMap( $entry, 'student.gender' );
};
$refs = static function ( $artifact ) {
    return array_values( array_filter( $artifact['provenance']['evidence_refs'], static function ( $ref ) {
        return 0 === strpos( $ref, 'gpp-inbox-availability:' ) || 0 === strpos( $ref, 'gpp-inbox-host-source:' );
    } ) );
};
$eligible = static function ( $artifact ) {
    $bindings = array_column( $artifact['bindings'], null, 'semantic_slot_key' );
    $count = 0;
    foreach ( $artifact['runtime_claims'] as $claim ) {
        $binding = $bindings[ $claim['semantic_slot_key'] ];
        if ( 'availability' === $claim['claim'] && 'PROVEN' === $claim['evidence_state'] && 'PROVEN' === $binding['state']
            && in_array( InboxRuntimeEvidence::availabilityRef( $artifact, $claim['semantic_slot_key'], $binding['source_ref'] ), $claim['evidence_refs'], true ) ) $count++;
    }
    return $count;
};
global $wpdb;
$measure = static function ( $name, $store, $snapshot ) use ( $wpdb, $check ) {
    $start = hrtime( true );
    $warm = $store->load();
    $warm_ms = ( hrtime( true ) - $start ) / 1000000;
    wp_cache_delete( $name, 'options' );
    $start = hrtime( true );
    $cold = $store->load();
    $cold_ms = ( hrtime( true ) - $start ) / 1000000;
    $start = hrtime( true );
    $raw = $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $name ) );
    $db_ms = ( hrtime( true ) - $start ) / 1000000;
    $check( is_string( $raw ) && maybe_unserialize( $raw ) === $snapshot && $warm === $snapshot && $cold === $snapshot, 'DB and cache readback disagree' );
    return array( 'bytes' => strlen( $raw ), 'warm_read_ms' => round( $warm_ms, 3 ), 'cold_read_ms' => round( $cold_ms, 3 ), 'db_read_ms' => round( $db_ms, 3 ) );
};
$rollback = static function ( $service, $lifecycle, $target, $from ) use ( $key ) {
    return $service->rollback( array(
        'context_key' => $key, 'binding_set_id' => $target['binding_set_id'], 'binding_set_version' => $target['binding_set_version'],
        'expected_binding_set_id' => $from['binding_set_id'], 'expected_binding_set_version' => $from['binding_set_version'],
    ), $lifecycle->snapshot()['revision'] );
};
$lanes = array();
foreach ( array( 'retained' => true, 'no_eligible' => false ) as $lane => $expected_ready ) {
    $prefix = 'gpp18_wu21_growth_' . $lane;
    $bn = $prefix . '_binding';
    $en = $prefix . '_evidence';
    $check( null === get_option( $bn, null ) && null === get_option( $en, null ), 'isolated option collision' );
    $bs = new WordPressOptionStateStore( $bn );
    $es = new WordPressOptionStateStore( $en );
    $service = new BindingRepairService( $bs, $es, new GravityFormsFieldInventory() );
    $lc = new BindingSetLifecycle( $bs, new EvidenceReferenceGate( array() ) );
    $lock_queries = array( 'acquire' => 0, 'release' => 0 );
    $observe_query = static function ( $query ) use ( &$lock_queries ) {
        if ( false !== strpos( $query, 'SELECT GET_LOCK(' ) ) $lock_queries['acquire']++;
        if ( false !== strpos( $query, 'SELECT RELEASE_LOCK(' ) ) $lock_queries['release']++;
        return $query;
    };
    try {
        $check( $bs->commit( 0, $state ) && $es->commit( 0, $canonical_evidence ), 'clone failed' );
        if ( ! $expected_ready ) $rollback( $service, $lc, $backup['prequalification'], $active );
        $initial = $lc->resolve( $ctx );
        $read_artifact = static function () use ( $lc, $ctx ) {
            $id = $lc->resolve( $ctx );
            return $lc->snapshot()['installed'][ $id['binding_set_id'] ][ $id['binding_set_version'] ]['artifact'];
        };
        $origin = $read_artifact();
        $check( $ready( $origin ) === $expected_ready && array() === $print_map( $origin ), 'lane baseline mismatch' );
        $check( $expected_ready ? $eligible( $origin ) > 0 : 0 === $eligible( $origin ), 'eligibility baseline mismatch' );
        $initial_json = $lc->export( $initial['binding_set_id'], $initial['binding_set_version'] );
        $original_records = $lc->snapshot()['installed'][ $initial['binding_set_id'] ];
        $before = $measure( $bn, $bs, $lc->snapshot() );
        $before_evidence = $measure( $en, $es, $es->load() );
        $samples = array();
        $artifact = $origin;
        $ref_ceiling = count( $refs( $origin ) );
        $current = $initial;
        add_filter( 'query', $observe_query );
        for ( $i = 0; $i < 20; $i++ ) {
            $req = array( 'context_key' => $key, 'binding_set_id' => $current['binding_set_id'], 'binding_set_version' => $current['binding_set_version'],
                'semantic_slot_key' => 'student.gender', 'canonical_option' => 'female' );
            $revision = $lc->snapshot()['revision'];
            $start = hrtime( true );
            $result = 0 === $i % 2 ? $service->confirmPrintOption( $req + array( 'host_raw_value' => 'GPP18-F-01' ), $revision ) : $service->clearPrintOption( $req, $revision );
            $samples[] = round( ( hrtime( true ) - $start ) / 1000000, 3 );
            $check( ( 0 === $i % 2 ? 'PRINT_OPTION_CONFIRMED' : 'PRINT_OPTION_CLEARED' ) === $result['status'], 'edit not committed' );
            $current = $lc->resolve( $ctx );
            $artifact = $read_artifact();
            $check( $ready( $artifact ) === $expected_ready && ( $expected_ready ? $eligible( $artifact ) > 0 : 0 === $eligible( $artifact ) ), 'consumer readiness changed' );
            $check( ( 0 === $i % 2 ? array( 'female' => 'GPP18-F-01' ) : array() ) === $print_map( $artifact ), 'consumer Print mapping differs' );
            $check( count( $refs( $artifact ) ) <= $ref_ceiling, 'current Inbox provenance grew' );
        }
        remove_filter( 'query', $observe_query );
        $final = $lc->snapshot();
        $records = $final['installed'][ $initial['binding_set_id'] ];
        $new_records = array_diff_key( $records, $original_records );
        $check( 20 === count( $new_records ), 'installed version delta differs' );
        $counts = array();
        $outer_inner_bytes = 0;
        foreach ( $new_records as $record ) {
            foreach ( array( $record['provenance']['evidence_refs'], $record['artifact']['provenance']['evidence_refs'] ) as $list ) {
                foreach ( $list as $ref ) {
                    if ( 0 === strpos( $ref, 'gpp-inbox-availability:' ) || 0 === strpos( $ref, 'gpp-inbox-host-source:' ) ) {
                        $counts[$ref] = ( $counts[$ref] ?? 0 ) + 1;
                        $outer_inner_bytes += strlen( serialize( $ref ) );
                    }
                }
            }
        }
        $after = $measure( $bn, $bs, $final );
        $after_evidence = $measure( $en, $es, $es->load() );
        $check( $lock_queries['acquire'] > 0 && $lock_queries['acquire'] === $lock_queries['release'], 'lock acquire/release query count mismatch' );
        $rollback( $service, $lc, $initial, $current );
        $check( $lc->resolve( $ctx ) === $initial && $lc->export( $initial['binding_set_id'], $initial['binding_set_version'] ) === $initial_json
            && $ready( $read_artifact() ) === $expected_ready, 'authoritative rollback/export/readiness mismatch' );
        foreach ( $original_records as $version => $record ) $check( $record === $lc->snapshot()['installed'][ $initial['binding_set_id'] ][ $version ], 'historical immutable record changed' );
        sort( $samples, SORT_NUMERIC );
        $lanes[$lane] = array( 'edits' => 20, 'before' => $before, 'after' => $after, 'binding_delta_bytes' => $after['bytes'] - $before['bytes'],
            'evidence_delta_bytes' => $after_evidence['bytes'] - $before_evidence['bytes'], 'current_refs_before' => $ref_ceiling, 'current_refs_after' => count( $refs( $artifact ) ),
            'new_installed_versions' => count( $new_records ), 'historical_inbox_ref_occurrences' => array_sum( $counts ),
            'distinct_historical_inbox_refs' => count( $counts ), 'historical_ref_serialized_string_bytes' => $outer_inner_bytes,
            'edit_min_ms' => $samples[0], 'edit_median_ms' => ( $samples[9] + $samples[10] ) / 2, 'edit_max_ms' => $samples[19],
            'lock_queries' => $lock_queries, 'ready' => $expected_ready, 'rollback_and_old_export' => 'PASS' );
    } finally {
        remove_filter( 'query', $observe_query );
        // Exclusively the two new isolated synthetic test options, not product state.
        delete_option( $bn );
        delete_option( $en );
    }
    $check( null === get_option( $bn, null ) && null === get_option( $en, null ), 'isolated options not removed' );
}
$check( $reader->snapshot() === $state && get_option( AdminBindingEvidenceStore::OPTION_NAME ) === $canonical_evidence && $visual->snapshot() === $package_state, 'canonical product state changed' );
gpp_diag_json( array( 'status' => 'PASS', 'same_host' => true, 'isolated_wp_options' => true, 'canonical_unchanged' => true,
    'scope' => '20 edits per lane; existing historical state differs only by legitimate rollback to prequalification for control; no contention/production SLA claim',
    'lanes' => $lanes ) );
