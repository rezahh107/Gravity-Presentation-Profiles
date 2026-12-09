<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit( 1 );
}

use GravityPresentationProfiles\Core\Diagnostics\RuntimeIncidentStore;
use GravityPresentationProfiles\GravityForms\BindingHealthService;
use GravityPresentationProfiles\Core\Lifecycle\BindingSetLifecycle;
use GravityPresentationProfiles\Core\Lifecycle\EvidenceReferenceGate;
use GravityPresentationProfiles\Core\Lifecycle\VisualPackageLifecycle;
use GravityPresentationProfiles\Core\Lifecycle\WordPressOptionStateStore;
use GravityPresentationProfiles\GravityForms\BindingRepairService;
use GravityPresentationProfiles\GravityForms\InboxSetupService;
use GravityPresentationProfiles\GravityForms\OperationsSetupService;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxPresentationModel;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxRuntimeEvidence;

$action = getenv( 'GPP_DIAGNOSTICS_CONTROL' );
$manifest = get_option( 'gpp_wu21_fixture_manifest' );
if ( ! is_array( $manifest ) || empty( $manifest['forms'][1]['form_id'] ) ) {
    throw new RuntimeException( 'WU21 fixture manifest is unavailable for Diagnostics admin evidence.' );
}
$form_id = (int) $manifest['forms'][1]['form_id'];
$backup_option = 'gpp_diagnostics_admin_form_backup';

function gpp_diag_json( $value ) {
    echo wp_json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
}

if ( 'reset-diagnostics' === $action ) {
    RuntimeIncidentStore::forWordPress()->reset();
    gpp_diag_json( array( 'status' => 'reset' ) );
    return;
}

if ( 'stale-on' === $action ) {
    if ( false !== get_option( $backup_option, false ) ) {
        throw new RuntimeException( 'Diagnostics stale-form backup already exists.' );
    }
    $form = GFAPI::get_form( $form_id );
    if ( ! is_array( $form ) ) {
        throw new RuntimeException( 'Diagnostics synthetic form is unavailable.' );
    }
    $form_title = isset( $form['title'] ) && is_string( $form['title'] ) ? trim( $form['title'] ) : '';
    if ( '' === $form_title ) {
        throw new RuntimeException( 'Diagnostics synthetic form title is unavailable.' );
    }
    update_option( $backup_option, $form, false );

    $fields = array();
    foreach ( $form['fields'] as $field ) {
        if ( is_object( $field ) && isset( $field->id ) && 11 === (int) $field->id ) {
            continue;
        }
        $fields[] = $field;
    }
    if ( ! class_exists( 'GF_Fields' ) ) {
        throw new RuntimeException( 'Gravity Forms field factory is unavailable.' );
    }
    $replacement = GF_Fields::create(
        array(
            'type' => 'text',
            'id' => 12,
            'label' => 'Synthetic Replacement National ID',
            'isRequired' => true,
        )
    );
    if ( ! is_object( $replacement ) ) {
        throw new RuntimeException( 'Unable to create the synthetic replacement field.' );
    }
    $fields[] = $replacement;
    $form['fields'] = $fields;
    $updated = GFAPI::update_form( $form );
    if ( is_wp_error( $updated ) || false === $updated ) {
        throw new RuntimeException( is_wp_error( $updated ) ? $updated->get_error_message() : 'Gravity Forms rejected the synthetic drift mutation.' );
    }

    $facts = BindingHealthService::forWordPress()->diagnosticFacts();
    $status = null;
    foreach ( $facts['contexts'] as $context ) {
        if ( (int) $context['form_id'] !== $form_id ) {
            continue;
        }
        foreach ( $context['facts'] as $fact ) {
            if ( 'student.national_id' === $fact['semantic_slot_key'] ) {
                $status = $fact['status'];
                break 2;
            }
        }
    }
    if ( 'stale_source_missing' !== $status ) {
        throw new RuntimeException( 'Synthetic schema drift did not produce the existing stale binding-health fact.' );
    }

    gpp_diag_json(
        array(
            'status' => 'stale',
            'form_id' => $form_id,
            'form_title' => $form_title,
            'replacement_field_id' => 12,
            'binding_health' => $status,
        )
    );
    return;
}

if ( 'stale-off' === $action ) {
    $backup = get_option( $backup_option, false );
    if ( ! is_array( $backup ) ) {
        throw new RuntimeException( 'Diagnostics stale-form backup is missing.' );
    }
    $updated = GFAPI::update_form( $backup );
    if ( is_wp_error( $updated ) || false === $updated ) {
        throw new RuntimeException( is_wp_error( $updated ) ? $updated->get_error_message() : 'Unable to restore the synthetic form.' );
    }
    delete_option( $backup_option );
    gpp_diag_json( array( 'status' => 'restored', 'form_id' => $form_id ) );
    return;
}

if ( 'health' === $action ) {
    gpp_diag_json( BindingHealthService::forWordPress()->diagnosticFacts() );
    return;
}

// GPP-18: connected evidence uses the same existing disposable WU21 host
// and its genuine admin settings form. Only synthetic host data is prepared;
// authoritative GPP changes use the existing product lifecycle.
if ( in_array( $action, array( 'gpp18-prepare', 'gpp18-prepare-installed', 'gpp18-qualify', 'gpp18-observe', 'gpp18-growth', 'gpp18-fault-arm-confirm', 'gpp18-fault-arm-clear', 'gpp18-fault-disarm', 'gpp18-s02-setup', 'gpp18-s02-locale-en', 'gpp18-s02-locale-fa', 'gpp18-s02-snapshot', 'gpp18-restore' ), true ) ) {
    if ( 'SYNTHETIC_NON_PII' !== $manifest['data_class'] || ! getenv( 'WU21_ARTIFACT_DIR' )
        || ! in_array( wp_parse_url( home_url(), PHP_URL_HOST ), array( '127.0.0.1', 'localhost' ), true ) ) {
        throw new RuntimeException( 'Connected GPP18 evidence requires the disposable WU21 fixture.' );
    }
    $alpha = $manifest['forms'][0];
    $fid = (int) $alpha['form_id'];
    $ctx = OperationsSetupService::forWordPress()->bindingContext( $fid );
    $reader = new BindingSetLifecycle( new WordPressOptionStateStore( BindingSetLifecycle::OPTION_NAME ), new EvidenceReferenceGate( array() ) );
    $visual = new VisualPackageLifecycle( new WordPressOptionStateStore( VisualPackageLifecycle::OPTION_NAME ) );
    $key = $reader->contextKey( $ctx );
    $state = $reader->snapshot();
    $active = $reader->resolve( $ctx );
    if ( ! is_array( $active ) ) throw new RuntimeException( 'Connected fixture has no authoritative binding.' );
    $backup_key = 'gpp18_wu21_connected_host_backup';
    $backup = get_option( $backup_key, false );
    $native_ids = static function ( $uid ) use ( $fid ) {
        $total = 0;
        $entries = Gravity_Flow_API::get_inbox_entries(
            array( 'filter_key' => 'workflow_user_id_' . (int) $uid, 'user_id' => (int) $uid, 'form_id' => $fid, 'paging' => array( 'page_size' => 100 ) ), $total
        );
        if ( ! is_array( $entries ) || (int) $total !== count( $entries ) ) throw new RuntimeException( 'Connected native membership oracle is incomplete.' );
        $ids = array_map( static function ( $e ) { return (int) $e['id']; }, $entries );
        sort( $ids, SORT_NUMERIC );
        return $ids;
    };
    if ( in_array( $action, array( 'gpp18-prepare', 'gpp18-prepare-installed' ), true ) ) {
        if ( false !== $backup ) throw new RuntimeException( 'Connected synthetic form backup already exists.' );
        $original = $state['installed'][ $active['binding_set_id'] ][ $active['binding_set_version'] ];
        $eligible = false;
        // Reserve room for the bounded preparation/confirm/clear audit events.
        foreach ( array_slice( $state['audit'], -180 ) as $audit ) {
            if ( 'ACTIVATED' === ( $audit['outcome'] ?? null ) && $key === ( $audit['context_key'] ?? null )
                && $active['binding_set_id'] === ( $audit['binding_set_id'] ?? null )
                && $active['binding_set_version'] === ( $audit['binding_set_version'] ?? null )
                && $original['content_hash'] === ( $audit['content_hash'] ?? null ) ) $eligible = true;
        }
        if ( ! $eligible ) throw new RuntimeException( 'Connected preparation would exceed the supported rollback contract.' );
        $form = GFAPI::get_form( $fid );
        if ( ! is_array( $form ) || (int) $form['id'] !== $fid || 'WU21 Alpha Form' !== $form['title'] ) throw new RuntimeException( 'Unexpected connected synthetic form.' );
        $member_ids = $native_ids( $manifest['operator']['id'] );
        $eid = null;
        // Prefer a recent original entry so the native browser row is visible.
        foreach ( array_reverse( $manifest['entry_records'] ) as $record ) {
            if ( $fid === (int) $record['form_id'] && in_array( (int) $record['entry_id'], $member_ids, true ) ) {
                $eid = (int) $record['entry_id'];
                break;
            }
        }
        if ( 'gpp18-prepare-installed' === $action ) {
            $installed = json_decode( file_get_contents( getenv( 'WU21_ARTIFACT_DIR' ) . '/gpp-inbox2-installed-fixture.json' ), true );
            $root = WP_PLUGIN_DIR . '/gravity-presentation-profiles';
            if ( is_link( $root ) || ! is_array( $installed ) || $fid !== (int) $installed['form_id']
                || 'SETUP_PASS' !== $installed['status'] || $installed['version'] !== getenv( 'GPP_INBOX2_EXPECTED_VERSION' ) ) {
                throw new RuntimeException( 'Connected installed package precondition mismatch.' );
            }
            $allowed = array_values( array_intersect( $member_ids, array_map( 'intval', $installed['expected_native_ids'] ) ) );
            if ( ! $allowed ) throw new RuntimeException( 'Connected installed synthetic member unavailable.' );
            $eid = max( $allowed );
        }
        if ( ! $eid ) throw new RuntimeException( 'Connected synthetic assigned entry unavailable.' );
        $max = 0;
        foreach ( $form['fields'] as $field ) $max = max( $max, (int) $field->id );
        $field_id = $max + 1;
        $backup = array( 'form' => $form, 'active' => $active, 'entry_id' => $eid, 'field_id' => $field_id,
            'original_hash' => hash( 'sha256', $reader->export( $active['binding_set_id'], $active['binding_set_version'] ) ) );
        if ( ! add_option( $backup_key, $backup, '', false ) ) throw new RuntimeException( 'Connected backup could not be recorded.' );
        $field = GF_Fields::create( array( 'id' => $field_id, 'type' => 'radio', 'label' => 'GPP18 Synthetic Gender',
            'enableChoiceValue' => true, 'choices' => array(
                array( 'text' => 'Synthetic choice F', 'value' => 'GPP18-F-01' ),
                array( 'text' => 'Synthetic choice M', 'value' => 'GPP18-M-02' )
            ) ) );
        if ( ! is_object( $field ) ) throw new RuntimeException( 'Connected host field creation failed.' );
        $form['fields'][] = $field;
        $updated = GFAPI::update_form( $form );
        if ( is_wp_error( $updated ) || false === $updated ) throw new RuntimeException( 'Connected host form update failed.' );
        $updated = GFAPI::update_entry_field( $eid, $field_id, 'GPP18-F-01' );
        if ( is_wp_error( $updated ) || false === $updated ) throw new RuntimeException( 'Connected host entry update failed.' );
        gpp_diag_json( array( 'form_id' => $fid, 'form_title' => $form['title'], 'entry_id' => $eid, 'field_id' => $field_id, 'raw' => 'GPP18-F-01' ) );
        return;
    }
    if ( 'gpp18-restore' === $action ) {
        if ( false === $backup ) { gpp_diag_json( array( 'status' => 'not_prepared' ) ); return; }
        if ( $active !== $backup['active'] ) {
            BindingRepairService::forWordPress()->rollback( array(
                'context_key' => $key,
                'binding_set_id' => $backup['active']['binding_set_id'], 'binding_set_version' => $backup['active']['binding_set_version'],
                'expected_binding_set_id' => $active['binding_set_id'], 'expected_binding_set_version' => $active['binding_set_version'],
            ), $state['revision'] );
        }
        if ( $reader->resolve( $ctx ) !== $backup['active']
            || hash( 'sha256', $reader->export( $backup['active']['binding_set_id'], $backup['active']['binding_set_version'] ) ) !== $backup['original_hash'] ) {
            throw new RuntimeException( 'Connected original immutable authority was not restored.' );
        }
        if ( isset( $backup['s02'] ) ) {
            $locale = $backup['s02'];
            $uid = (int) $manifest['operator']['id'];
            if ( $locale['had_locale'] ) update_user_meta( $uid, 'locale', $locale['old_locale'] );
            else delete_user_meta( $uid, 'locale' );
            if ( metadata_exists( 'user', $uid, 'locale' ) !== $locale['had_locale']
                || get_user_meta( $uid, 'locale', true ) !== $locale['old_locale'] ) {
                throw new RuntimeException( 'S02 native locale restoration failed.' );
            }
            $surface = 'gravity_flow.entry_detail';
            $initial = $locale['activations'][ $surface ] ?? null;
            $current = $visual->resolve( $surface );
            if ( null === $initial && null !== $current ) {
                if ( $current !== \GravityPresentationProfiles\GravityForms\EntryDetailSetupService::forWordPress()->entryDetailProfileIdentity() ) {
                    throw new RuntimeException( 'Unexpected S02 Entry Detail activation; refusing cleanup.' );
                }
                $visual->deactivate( array( 'surface' => $surface ) );
            }
            if ( $visual->snapshot()['activations'] !== $locale['activations'] ) {
                throw new RuntimeException( 'S02 visual activation restoration failed.' );
            }
        }
        $entry = GFAPI::get_entry( $backup['entry_id'] );
        if ( is_array( $entry ) && isset( $entry[ (string) $backup['field_id'] ] ) ) {
            $cleared = GFAPI::update_entry_field( $backup['entry_id'], $backup['field_id'], '' );
            if ( is_wp_error( $cleared ) || false === $cleared ) throw new RuntimeException( 'Connected synthetic added field value could not be cleared.' );
        }
        $restored = GFAPI::update_form( $backup['form'] );
        if ( is_wp_error( $restored ) || false === $restored ) throw new RuntimeException( 'Connected synthetic form restoration failed.' );
        $form = GFAPI::get_form( $fid );
        foreach ( $form['fields'] as $field ) if ( (int) $field->id === $backup['field_id'] ) throw new RuntimeException( 'Connected added field still exists after restoration.' );
        delete_option( $backup_key );
        gpp_diag_json( array( 'status' => 'restored', 'binding' => $backup['active'], 'original_hash' => $backup['original_hash'] ) );
        return;
    }
    if ( ! is_array( $backup ) ) throw new RuntimeException( 'Connected fixture was not prepared.' );
    if ( in_array( $action, array( 'gpp18-s02-setup', 'gpp18-s02-locale-en', 'gpp18-s02-locale-fa', 'gpp18-s02-snapshot' ), true ) ) {
        $root = WP_PLUGIN_DIR . '/gravity-presentation-profiles';
        if ( '/tmp/wu21-wordpress' !== getenv( 'WU21_WP_PATH' ) || is_link( $root )
            || ! is_file( $root . '/gravity-presentation-profiles.php' )
            || is_file( WPMU_PLUGIN_DIR . '/wu21-lab-plugin.php' ) ) throw new RuntimeException( 'S02 requires the installed disposable product without the lab adapter.' );
        $uid = (int) $manifest['operator']['id'];
        if ( 'gpp18-s02-setup' === $action ) {
            if ( isset( $backup['s02'] ) ) throw new RuntimeException( 'S02 setup already present.' );
            $backup['s02'] = array( 'had_locale' => metadata_exists( 'user', $uid, 'locale' ),
                'old_locale' => get_user_meta( $uid, 'locale', true ), 'activations' => $visual->snapshot()['activations'] );
            if ( ! update_option( $backup_key, $backup, false ) ) throw new RuntimeException( 'Cannot retain S02 restoration identity.' );
            $setup = \GravityPresentationProfiles\GravityForms\EntryDetailSetupService::forWordPress()->initialize( array( 'form_id' => $fid ) );
            if ( 'COMPLETED' !== $setup['status'] ) throw new RuntimeException( 'S02 Entry Detail setup failed: ' . $setup['status'] );
            gpp_diag_json( array( 'status' => 'prepared' ) );
            return;
        }
        if ( ! isset( $backup['s02'] ) ) throw new RuntimeException( 'S02 setup required.' );
        if ( 'gpp18-s02-snapshot' !== $action ) {
            $locale = 'gpp18-s02-locale-fa' === $action ? 'fa_IR' : 'en_US';
            update_user_meta( $uid, 'locale', $locale );
            if ( get_user_locale( $uid ) !== $locale ) throw new RuntimeException( 'S02 native locale mismatch.' );
            gpp_diag_json( array( 'locale' => $locale ) );
            return;
        }
        gpp_diag_json( array( 'binding' => hash( 'sha256', serialize( $reader->snapshot() ) ),
            'evidence' => hash( 'sha256', serialize( get_option( \GravityPresentationProfiles\Core\Lifecycle\AdminBindingEvidenceStore::OPTION_NAME ) ) ),
            'visual' => hash( 'sha256', serialize( $visual->snapshot() ) ),
            'active' => $active, 'revision' => $state['revision'], 'locale' => get_user_locale( $uid ) ) );
        return;
    }
    if ( in_array( $action, array( 'gpp18-fault-arm-confirm', 'gpp18-fault-arm-clear', 'gpp18-fault-disarm' ), true ) ) {
        // Test-only fault fixture; actual product state remains read-only here.
        $fault_key = 'gpp18_wu21_host_fault';
        $fault = get_option( $fault_key, false );
        $user_id = (int) $manifest['operator']['id'];
        $fingerprints = static function () use ( $reader, $visual ) {
            return array(
                'binding' => hash( 'sha256', serialize( $reader->snapshot() ) ),
                'evidence' => hash( 'sha256', serialize( get_option( \GravityPresentationProfiles\Core\Lifecycle\AdminBindingEvidenceStore::OPTION_NAME ) ) ),
                'visual' => hash( 'sha256', serialize( $visual->snapshot() ) ),
            );
        };
        if ( 'gpp18-fault-disarm' === $action ) {
            if ( false === $fault ) { gpp_diag_json( array( 'status' => 'not_armed' ) ); return; }
            delete_option( $fault_key );
            if ( $fault['had_locale'] ) update_user_meta( $user_id, 'locale', $fault['old_locale'] );
            else delete_user_meta( $user_id, 'locale' );
            if ( false !== get_option( $fault_key, false ) ) throw new RuntimeException( 'Synthetic fault could not be disarmed.' );
            gpp_diag_json( array( 'status' => 'disarmed', 'hit' => $fault['hit'], 'action' => $fault['action'],
                'locale' => $fault['locale'], 'unchanged' => $fingerprints() === $fault['fingerprints'],
                'native_read_observed' => $fault['native_read_observed'] ?? false, 'model' => $fault['model'] ?? null ) );
            return;
        }
        if ( false !== $fault || ! is_file( WPMU_PLUGIN_DIR . '/wu21-lab-plugin.php' ) ) throw new RuntimeException( 'Synthetic host fault already armed or lab observer unavailable.' );
        $confirm = 'gpp18-fault-arm-confirm' === $action;
        $locale = $confirm ? 'en_US' : 'fa_IR';
        $fault = array( 'form_id' => $fid, 'user_id' => $user_id, 'action' => $confirm ? 'confirmPrintOption' : 'clearPrintOption',
            'locale' => $locale, 'hit' => 0, 'fingerprints' => $fingerprints(),
            'had_locale' => metadata_exists( 'user', $user_id, 'locale' ), 'old_locale' => get_user_meta( $user_id, 'locale', true ) );
        if ( ! add_option( $fault_key, $fault, '', false ) ) throw new RuntimeException( 'Synthetic fault could not be armed.' );
        update_user_meta( $user_id, 'locale', $locale );
        if ( get_user_locale( $user_id ) !== $locale ) throw new RuntimeException( 'Synthetic fault locale setup failed.' );
        gpp_diag_json( array( 'status' => 'armed', 'locale' => $locale ) );
        return;
    }
    if ( 'gpp18-qualify' === $action ) {
        $backup['prequalification'] = $active;
        if ( ! update_option( $backup_key, $backup, false ) ) throw new RuntimeException( 'Cannot record actual prequalification identity.' );
        $result = InboxSetupService::forWordPress()->initialize( array( 'form_id' => $fid ) );
        if ( InboxSetupService::STATUS_COMPLETED !== $result['status'] ) throw new RuntimeException( 'Connected precondition qualification failed.' );
        gpp_diag_json( array( 'status' => $result['status'] ) );
        return;
    }
    if ( 'gpp18-growth' === $action ) {
        // Real WordPress options and DB locks, isolated names: never replace
        // the authoritative product option or rewrite immutable history.
        require __DIR__ . '/gpp18-option-growth.php';
        return;
    }
    // Independent fresh process reads the actual persisted artifact, native
    // assignment/entry and visual activations. No writes or setup in observe.
    $artifact = $state['installed'][ $active['binding_set_id'] ][ $active['binding_set_version'] ]['artifact'];
    $entry = GFAPI::get_entry( $backup['entry_id'] );
    if ( ! is_array( $entry ) || (int) $entry['form_id'] !== $fid ) throw new RuntimeException( 'Connected native entry missing.' );
    $profile = $visual->effectiveProfile( 'gravity_flow.inbox' );
    $inbox_activation = $visual->resolve( 'gravity_flow.inbox' );
    $vs = $visual->snapshot();
    $package = $vs['installed'][ $inbox_activation['package_id'] ][ $inbox_activation['package_version'] ]['artifact'];
    $model = new InboxPresentationModel( $profile, array( $artifact ), $package['semantic_slots'] );
    $required = array( 'student.photo', 'student.first_name', 'student.last_name', 'student.national_id', 'education.grade_group', 'school.name', 'entry.created_at', 'workflow.current_step' );
    $bindings = array_column( $artifact['bindings'], null, 'semantic_slot_key' );
    $matches = array();
    $map = array();
    foreach ( $artifact['runtime_claims'] as $claim ) {
        $slot = $claim['semantic_slot_key'];
        if ( 'availability' === $claim['claim'] && in_array( $slot, $required, true ) ) {
            $matches[ $slot ] = 'PROVEN' === $claim['evidence_state']
                && in_array( InboxRuntimeEvidence::availabilityRef( $artifact, $slot, $bindings[ $slot ]['source_ref'] ), $claim['evidence_refs'], true );
        }
        if ( 'student.gender' === $slot && 'print_mapping' === $claim['claim'] ) {
            foreach ( $claim['print_option_map'] ?? array() as $pair ) $map[ $pair['canonical_option'] ] = $pair['host_raw_value'];
        }
    }
    ksort( $matches );
    $step = ( new Gravity_Flow_API( $fid ) )->get_current_step( $entry );
    global $wpdb;
    $start = microtime( true );
    $db_bytes = $wpdb->get_var( $wpdb->prepare( "SELECT OCTET_LENGTH(option_value) FROM {$wpdb->options} WHERE option_name = %s", BindingSetLifecycle::OPTION_NAME ) );
    if ( ! is_numeric( $db_bytes ) || (int) $db_bytes <= 0 ) throw new RuntimeException( 'Connected persisted option size unavailable.' );
    gpp_diag_json( array(
        'active' => $active, 'revision' => $state['revision'], 'artifact_hash' => hash( 'sha256', $reader->export( $active['binding_set_id'], $active['binding_set_version'] ) ),
        'gender_source' => $bindings['student.gender']['source_ref'], 'print_map' => $map, 'required_refs' => $matches, 'readiness' => $model->presentationReadiness( $entry ),
        'entry_id' => (int) $entry['id'], 'raw' => (string) ( $entry[ (string) $backup['field_id'] ] ?? '' ),
        'step_id' => $step ? (int) $step->get_id() : null,
        'operator_ids' => $native_ids( $manifest['operator']['id'] ), 'viewer_ids' => $native_ids( $manifest['viewer']['id'] ),
        'visual_activations' => $vs['activations'],
        'original_hash' => hash( 'sha256', $reader->export( $backup['active']['binding_set_id'], $backup['active']['binding_set_version'] ) ),
        'option_bytes' => (int) $db_bytes, 'option_size_query_ms' => round( ( microtime( true ) - $start ) * 1000, 3 ),
        'installed_versions' => count( $state['installed'][ $active['binding_set_id'] ] ),
        'runtime' => array( 'wordpress' => get_bloginfo( 'version' ), 'php' => PHP_VERSION, 'gf' => GFForms::$version, 'flow' => GRAVITY_FLOW_VERSION ),
    ) );
    return;
}

throw new RuntimeException( 'Unknown GPP_DIAGNOSTICS_CONTROL action.' );
