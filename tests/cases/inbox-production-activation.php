<?php
/**
 * PR4 unit/integration boundary for explicit Inbox production setup.
 *
 * Host objects are synthetic, but every GPP state mutation is made through the
 * same production lifecycle/services used by the administrator surface.
 */

require_once __DIR__ . '/../helpers.php';
require_once __DIR__ . '/../../src/Autoloader.php';

use GravityPresentationProfiles\Autoloader;
use GravityPresentationProfiles\Core\Lifecycle\BindingSetLifecycle;
use GravityPresentationProfiles\Core\Lifecycle\EvidenceReferenceGate;
use GravityPresentationProfiles\Core\Lifecycle\StateStore;
use GravityPresentationProfiles\Core\Lifecycle\VisualPackageLifecycle;
use GravityPresentationProfiles\GravityForms\BindingRepairService;
use GravityPresentationProfiles\GravityForms\GravityFormsFieldInventory;
use GravityPresentationProfiles\GravityForms\InboxSetupService;
use GravityPresentationProfiles\GravityForms\EntryDetailSetupService;
use GravityPresentationProfiles\GravityForms\OperationsSetupService;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxPresentationModel;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxRuntimeEvidence;
use GravityPresentationProfiles\SRWF\GravityFlow\InboxRuntimeReadinessService;
use GravityPresentationProfiles\SRWF\GravityFlow\EntryDetailRuntimeReadinessService;

Autoloader::register();

final class Pr4MemoryStateStore implements StateStore {
    private $state = null;
    public $before_commit = null;
    public $fail_revision = null;
    public function load() { return $this->state; }
    public function commit( $expected_revision, $next_state ) {
        $revision = is_array( $this->state ) && isset( $this->state['revision'] ) ? $this->state['revision'] : 0;
        if ( $revision !== $expected_revision || $revision === $this->fail_revision ) {
            return false;
        }
        if ( is_callable( $this->before_commit ) ) {
            $callback = $this->before_commit;
            $this->before_commit = null;
            $callback();
        }
        $this->state = $next_state;
        return true;
    }
}

final class Pr4Field {
    public $id;
    public $label;
    public $type;
    public $choices = array();
    public $inputs = null;
    public function __construct( $id, $label, $type = 'text' ) {
        $this->id = $id;
        $this->label = $label;
        $this->type = $type;
    }
}

final class GFAPI {
    public static $form;
    public static $form_reads = 0;
    public static $throw_on_form_read = null;
    public static $force_false = false;
    public static $form_exists = true;
    public static function form_id_exists( $form_id ) { return self::$form_exists && (int) $form_id === (int) self::$form['id']; }
    public static function get_form( $form_id ) {
        self::$form_reads++;
        if ( self::$form_reads === self::$throw_on_form_read ) {
            throw new \RuntimeException( 'Synthetic host read failure.' );
        }
        return ! self::$force_false && self::$form_exists && (int) $form_id === (int) self::$form['id'] ? self::$form : false;
    }
    public static function get_field( $form, $field_id ) {
        $parent = is_string( $field_id ) && false !== strpos( $field_id, '.' ) ? strstr( $field_id, '.', true ) : $field_id;
        foreach ( $form['fields'] as $field ) {
            if ( (string) $field->id === (string) $parent ) {
                return $field;
            }
        }
        return null;
    }
    public static function get_entry( $entry_id ) {
        return array( 'id' => (int) $entry_id, 'form_id' => (int) self::$form['id'], 'date_created' => '2026-01-01 00:00:00' );
    }
}

final class Gravity_Flow_API {
    public function __construct( $form_id = 0 ) { unset( $form_id ); }
    public function get_current_step( $entry ) { unset( $entry ); return null; }
    public function get_status( $entry ) { unset( $entry ); return 'pending'; }
}

function wp_strip_all_tags( $value ) { return strip_tags( (string) $value ); }

GFAPI::$form = array(
    'id' => 77,
    'title' => 'PR4 Synthetic Operations Form',
    'fields' => array(
        new Pr4Field( 1, 'Photo', 'fileupload' ),
        new Pr4Field( 2, 'First name' ),
        new Pr4Field( 3, 'Last name' ),
        new Pr4Field( 4, 'National ID' ),
        new Pr4Field( 5, 'Grade / group' ),
        new Pr4Field( 6, 'School' ),
        new Pr4Field( 7, 'National ID replacement' ),
        new Pr4Field( 8, 'Synthetic gender', 'radio' ),
    ),
);

GFAPI::$form['fields'][7]->choices = array( array( 'text' => 'Synthetic F', 'value' => 'F-01' ), array( 'text' => 'Synthetic M', 'value' => 'M-02' ) );

function pr4_operations_service( $visual_store, $binding_store ) {
    return new OperationsSetupService(
        new VisualPackageLifecycle( $visual_store ),
        new BindingSetLifecycle( $binding_store, new EvidenceReferenceGate( array() ) ),
        __DIR__ . '/../../profiles/srwf/operations/operations-package-v1.json',
        'fixture.example'
    );
}

function pr4_inbox_service( $visual_store, $binding_store, $evidence_store ) {
    return new InboxSetupService(
        pr4_operations_service( $visual_store, $binding_store ),
        new VisualPackageLifecycle( $visual_store ),
        new InboxRuntimeReadinessService( $binding_store, $evidence_store, new GravityFormsFieldInventory() )
    );
}

function pr4_active_binding( $binding_store, $context ) {
    $lifecycle = new BindingSetLifecycle( $binding_store, new EvidenceReferenceGate( array() ) );
    $active = $lifecycle->resolve( $context );
    $snapshot = $lifecycle->snapshot();
    return array( $active, $snapshot['installed'][ $active['binding_set_id'] ][ $active['binding_set_version'] ]['artifact'] );
}

function pr4_map_field( BindingRepairService $repair, $binding_store, $context, $slot, $field_id ) {
    $lifecycle = new BindingSetLifecycle( $binding_store, new EvidenceReferenceGate( array() ) );
    $active = $lifecycle->resolve( $context );
    return $repair->repairField(
        array(
            'context_key' => $lifecycle->contextKey( $context ),
            'binding_set_id' => $active['binding_set_id'],
            'binding_set_version' => $active['binding_set_version'],
            'semantic_slot_key' => $slot,
            'field_id' => (string) $field_id,
        )
    );
}

$visual_store = new Pr4MemoryStateStore();
$binding_store = new Pr4MemoryStateStore();
$evidence_store = new Pr4MemoryStateStore();
$operations = pr4_operations_service( $visual_store, $binding_store );

$print_setup = $operations->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( OperationsSetupService::STATUS_COMPLETED, $print_setup['status'], 'Current Print setup must complete before Inbox adoption.' );
$visual = new VisualPackageLifecycle( $visual_store );
$fresh_print = $visual->resolve( 'print.dossier' );
gpp_assert_same( '1.0.1', $fresh_print['package_version'], 'Fresh Operations setup uses the current shipped package version.' );

// Model an upgraded installation that already had the immutable 1.0.0 Print
// package active. The legacy artifact is reconstructed through the production
// lifecycle from the exact predecessor semantic delta: version 1.0.0 and Due
// required for Inbox. PR4 must not migrate this existing Print activation.
$legacy_package = $operations->packageArtifact();
$legacy_package['package_version'] = '1.0.0';
foreach ( $legacy_package['semantic_slots'] as &$slot ) {
    if ( 'workflow.due_at' !== $slot['semantic_slot_key'] ) {
        continue;
    }
    foreach ( $slot['surface_usage'] as &$usage ) {
        if ( 'gravity_flow.inbox' === $usage['surface'] ) {
            $usage['required'] = true;
        }
    }
    unset( $usage );
}
unset( $slot );
$visual->import( $legacy_package );
$visual->activateIfCurrent(
    array(
        'surface' => 'print.dossier',
        'package_id' => $legacy_package['package_id'],
        'package_version' => $legacy_package['package_version'],
        'profile_id' => $fresh_print['profile_id'],
        'expected_current_activation' => $fresh_print,
    )
);
$print_before = $visual->resolve( 'print.dossier' );
gpp_assert_same( '1.0.0', $print_before['package_version'], 'Legacy Print activation is established as the upgrade precondition.' );
gpp_assert_same( null, $visual->resolve( 'gravity_flow.inbox' ), 'Inbox must be inactive before the explicit Inbox action.' );

$context = $operations->bindingContext( 77 );
$repair = new BindingRepairService( $binding_store, $evidence_store, new GravityFormsFieldInventory() );
foreach ( array(
    'student.photo' => 1,
    'student.first_name' => 2,
    'student.last_name' => 3,
    'student.national_id' => 4,
    'education.grade_group' => 5,
    'school.name' => 6,
    'student.gender' => 8,
) as $slot => $field_id ) {
    $result = pr4_map_field( $repair, $binding_store, $context, $slot, $field_id );
    gpp_assert_same( 'REPAIRED_AND_ACTIVATED', $result['status'], 'Required mapped field must move through the existing repair lifecycle: ' . $slot );
}

list( $mapped_activation, $mapped_artifact ) = pr4_active_binding( $binding_store, $context );
$full_name_binding = null;
foreach ( $mapped_artifact['bindings'] as $binding ) {
    if ( 'student.full_name' === $binding['semantic_slot_key'] ) {
        $full_name_binding = $binding;
        break;
    }
}
gpp_assert_same( 'UNBOUND', $full_name_binding['state'], 'student.full_name must never become a second mapped host source.' );
gpp_assert_same( null, $full_name_binding['source_ref'], 'student.full_name must remain source-less in the authoritative binding artifact.' );

$inbox = pr4_inbox_service( $visual_store, $binding_store, $evidence_store );
$inbox_package = $inbox->packageArtifact();
gpp_assert_same( '1.0.1', $inbox_package['package_version'], 'Inbox must consume the current shipped Operations Package.' );
$due_required = null;
foreach ( $inbox_package['semantic_slots'] as $slot ) {
    if ( 'workflow.due_at' !== $slot['semantic_slot_key'] ) {
        continue;
    }
    foreach ( $slot['surface_usage'] as $usage ) {
        if ( 'gravity_flow.inbox' === $usage['surface'] ) {
            $due_required = $usage['required'];
        }
    }
}
gpp_assert_same( false, $due_required, 'Owner clarification must make workflow.due_at optional in the executable Inbox package contract.' );
$first = $inbox->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( InboxSetupService::STATUS_COMPLETED, $first['status'], 'Explicit Inbox setup should complete against the existing mapped environment.' );
gpp_assert_same( 'reused', $first['steps']['binding_context']['outcome'], 'Inbox must reuse the existing EnvironmentBindingSet instead of seeding another mapping state.' );
gpp_assert_same( 'activated', $first['steps']['inbox_activation']['outcome'], 'Explicit action activates the shipped Inbox profile.' );
gpp_assert_true( in_array( $first['steps']['runtime_readiness']['outcome'], array( 'qualified', 'already_qualified' ), true ), 'Explicit setup establishes source-bound runtime readiness.' );

$inbox_activation = $visual->resolve( 'gravity_flow.inbox' );
gpp_assert_same( 'srwf.operations.presentation', $inbox_activation['package_id'], 'Inbox uses the same Operations Package identity.' );
gpp_assert_same( '1.0.1', $inbox_activation['package_version'], 'Inbox uses the due-optional successor package version.' );
gpp_assert_same( 'srwf.operations.inbox.v1', $inbox_activation['profile_id'], 'Inbox adopts the admitted shipped profile.' );
gpp_assert_same( $print_before, $visual->resolve( 'print.dossier' ), 'Explicit Inbox setup must not modify the existing Print activation.' );

list( $qualified_activation, $qualified ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( $mapped_activation['binding_set_id'], $qualified_activation['binding_set_id'], 'Inbox qualification reuses the existing binding-set identity.' );
gpp_assert_true( $mapped_activation['binding_set_version'] !== $qualified_activation['binding_set_version'], 'Runtime proof publishes an immutable successor binding version.' );

$binding_by_slot = array();
foreach ( $qualified['bindings'] as $binding ) {
    $binding_by_slot[ $binding['semantic_slot_key'] ] = $binding;
}
gpp_assert_same( 'gravity_forms.entry_meta', $binding_by_slot['entry.created_at']['source_ref']['type'], 'entry.created_at uses the Gravity Forms entry-metadata adapter.' );
gpp_assert_same( 'date_created', $binding_by_slot['entry.created_at']['source_ref']['meta_key'], 'entry.created_at binds to authentic date_created metadata.' );
gpp_assert_same( 'gravity_flow.state', $binding_by_slot['workflow.current_step']['source_ref']['type'], 'workflow.current_step uses the Gravity Flow state adapter.' );
gpp_assert_same( 'current_step', $binding_by_slot['workflow.current_step']['source_ref']['state_key'], 'workflow.current_step binds to the admitted current-step seam.' );
gpp_assert_same( 'UNBOUND', $binding_by_slot['workflow.due_at']['state'], 'Optional Due remains unresolved when no authoritative source exists.' );
gpp_assert_same( null, $binding_by_slot['workflow.due_at']['source_ref'], 'Optional Due must not be fabricated.' );
gpp_assert_same( 'UNBOUND', $binding_by_slot['student.full_name']['state'], 'Full name remains a presentation derivation after qualification.' );

$claims = array();
foreach ( $qualified['runtime_claims'] as $claim ) {
    if ( 'availability' === $claim['claim'] ) {
        $claims[ $claim['semantic_slot_key'] ] = $claim;
    }
    gpp_assert_true( 'authorization' !== $claim['claim'], 'Inbox runtime proof must never grant request authorization.' );
}
foreach ( array( 'student.photo', 'student.first_name', 'student.last_name', 'student.national_id', 'education.grade_group', 'school.name', 'entry.created_at', 'workflow.current_step' ) as $slot ) {
    gpp_assert_same( 'PROVEN', $claims[ $slot ]['evidence_state'], 'Required source availability must be PROVEN after qualification: ' . $slot );
    $expected = InboxRuntimeEvidence::availabilityRef( $qualified, $slot, $binding_by_slot[ $slot ]['source_ref'] );
    gpp_assert_true( in_array( $expected, $claims[ $slot ]['evidence_refs'], true ), 'Availability proof must be bound to exact source and binding version: ' . $slot );
}
gpp_assert_true( ! isset( $claims['workflow.due_at'] ), 'Optional unresolved Due must not receive invented availability proof.' );
gpp_assert_true( ! isset( $claims['student.full_name'] ), 'Derived full name must not receive duplicate direct-source availability proof.' );

$second = $inbox->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( InboxSetupService::STATUS_COMPLETED, $second['status'], 'Compatible Inbox setup rerun must be idempotent.' );
gpp_assert_same( 'already_active', $second['steps']['inbox_activation']['outcome'], 'Compatible Inbox activation is preserved.' );
gpp_assert_same( 'already_qualified', $second['steps']['runtime_readiness']['outcome'], 'Source-bound runtime evidence is not republished when still exact.' );
gpp_assert_same( $print_before, $visual->resolve( 'print.dossier' ), 'Idempotent Inbox rerun still leaves Print unchanged.' );

$remap = pr4_map_field( $repair, $binding_store, $context, 'student.national_id', 7 );
gpp_assert_same( 'REPAIRED_AND_ACTIVATED', $remap['status'], 'A source remap must use the existing mapping lifecycle.' );
list( $remapped_activation, $remapped ) = pr4_active_binding( $binding_store, $context );
$national_claim = null;
foreach ( $remapped['runtime_claims'] as $claim ) {
    if ( 'student.national_id' === $claim['semantic_slot_key'] && 'availability' === $claim['claim'] ) {
        $national_claim = $claim;
        break;
    }
}
gpp_assert_same( 'NOT_PROVEN', $national_claim['evidence_state'], 'Changing the mapped source invalidates its previous runtime availability proof.' );

$successor = $inbox->packageArtifact();
$profile = null;
foreach ( $successor['surface_profiles'] as $candidate ) {
    if ( 'gravity_flow.inbox' === $candidate['surface'] ) {
        $profile = $candidate;
        break;
    }
}
$stale_model = new InboxPresentationModel( $profile, array( $remapped ), $successor['semantic_slots'] );
$stale_decision = $stale_model->presentationReadiness( array( 'id' => 9001, 'form_id' => 77 ) );
gpp_assert_true( ! $stale_decision['ready'], 'A binding-version change must make copied old runtime evidence stale until requalification.' );

$requalified = $inbox->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( InboxSetupService::STATUS_COMPLETED, $requalified['status'], 'Explicit Inbox rerun requalifies the remapped source.' );
gpp_assert_same( 'qualified', $requalified['steps']['runtime_readiness']['outcome'], 'Source change requires a new exact runtime qualification.' );
list( $requalified_activation, $requalified_artifact ) = pr4_active_binding( $binding_store, $context );
$ready_model = new InboxPresentationModel( $profile, array( $requalified_artifact ), $successor['semantic_slots'] );
gpp_assert_true( $ready_model->isPresentationReady( array( 'id' => 9001, 'form_id' => 77 ) ), 'Requalified exact source/version evidence restores configuration readiness.' );


// GPP-22: a separate Entry Detail setup must not invalidate a working Inbox
// merely because it introduces another stable source and binding version.
$detail_setup = new EntryDetailSetupService(
    $operations, $visual, new EntryDetailRuntimeReadinessService( $binding_store, $evidence_store )
);
$detail_result = $detail_setup->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( EntryDetailSetupService::STATUS_COMPLETED, $detail_result['status'], 'Entry Detail setup after Inbox must complete.' );
list( $dual_activation, $dual_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_true( $dual_activation['binding_set_version'] !== $requalified_activation['binding_set_version'], 'Adding Entry Detail sources must really create a successor.' );
gpp_assert_same( $inbox_activation, $visual->resolve( 'gravity_flow.inbox' ), 'Existing Inbox activation remains unchanged.' );
gpp_assert_same( $print_before, $visual->resolve( 'print.dossier' ), 'Print activation remains unchanged.' );
$dual_model = new InboxPresentationModel( $profile, array( $dual_artifact ), $successor['semantic_slots'] );
gpp_assert_true( $dual_model->isPresentationReady( array( 'id' => 9001, 'form_id' => 77 ) ), 'Already qualified Inbox remains ready on the Entry Detail successor without a second setup action.' );
$again = $inbox->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( 'already_qualified', $again['steps']['runtime_readiness']['outcome'], 'Fresh retained Inbox evidence must not require a redundant version on explicit rerun.' );
list( $after_dual_activation, $after_dual_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( $dual_activation, $after_dual_activation, 'Idempotent Inbox rerun leaves the dual-surface binding version unchanged.' );
gpp_assert_same( $dual_artifact, $after_dual_artifact, 'Idempotent Inbox rerun preserves the exact artifact.' );

// Falsify unsafe proof copying: stale references must not be renewed, and
// a removed host source cannot acquire fresh availability on a successor.
$preserver = new InboxRuntimeReadinessService( $binding_store, $evidence_store, new GravityFormsFieldInventory() );
$stale_previous = $dual_artifact;
$stale_previous['binding_set_version'] = '998.0.0';
$next_candidate = $stale_previous;
$next_candidate['binding_set_version'] = '999.0.0';
$refs = array();
$stale_candidate = $preserver->requalifyRetainedAvailability( $stale_previous, $next_candidate, $refs );
gpp_assert_same( $next_candidate, $stale_candidate, 'A copied, version-stale proof must not be renewed.' );
gpp_assert_same( array(), $refs, 'Stale claims do not emit binding proof.' );
$next_candidate = $dual_artifact;
$next_candidate['binding_set_version'] = '999.0.0';
$saved_form = GFAPI::$form;
try {
    GFAPI::$form['fields'] = array_values( array_filter( GFAPI::$form['fields'], static function ( $field ) { return 7 !== (int) $field->id; } ) );
    $refs = array();
    $missing_candidate = $preserver->requalifyRetainedAvailability( $dual_artifact, $next_candidate, $refs );
    $missing_claim = null;
    foreach ( $missing_candidate['runtime_claims'] as $claim ) {
        if ( 'student.national_id' === $claim['semantic_slot_key'] && 'availability' === $claim['claim'] ) {
            $missing_claim = $claim;
        }
    }
    gpp_assert_same( 'NOT_PROVEN', $missing_claim['evidence_state'], 'Deleted host field must not receive renewed availability proof.' );
    gpp_assert_same( array(), $missing_claim['evidence_refs'], 'Unavailable field must have no claimed availability reference.' );
    $missing_model = new InboxPresentationModel( $profile, array( $missing_candidate ), $successor['semantic_slots'] );
    gpp_assert_true( ! $missing_model->isPresentationReady( array( 'id' => 9001, 'form_id' => 77 ) ), 'Source loss still fails closed.' );
} finally {
    GFAPI::$form = $saved_form;
}

$conflict_visual_store = new Pr4MemoryStateStore();
$conflict_binding_store = new Pr4MemoryStateStore();
$conflict_evidence_store = new Pr4MemoryStateStore();
$conflict_operations = pr4_operations_service( $conflict_visual_store, $conflict_binding_store );
$conflict_operations->initialize( array( 'form_id' => 77 ) );
$foreign = json_decode( file_get_contents( __DIR__ . '/../fixtures/wu09-visual-package.json' ), true );
$foreign_visual = new VisualPackageLifecycle( $conflict_visual_store );
$foreign_visual->import( $foreign );
$foreign_visual->activate(
    array(
        'surface' => 'gravity_flow.inbox',
        'package_id' => $foreign['package_id'],
        'package_version' => $foreign['package_version'],
        'profile_id' => 'shared.inbox.v1',
    )
);
$conflict_before = ( new BindingSetLifecycle( $conflict_binding_store, new EvidenceReferenceGate( array() ) ) )->snapshot();
$conflict_service = pr4_inbox_service( $conflict_visual_store, $conflict_binding_store, $conflict_evidence_store );
$conflicted = $conflict_service->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( InboxSetupService::STATUS_CONFLICT, $conflicted['status'], 'A different active Inbox profile must fail closed.' );
gpp_assert_same( 'shared.inbox.v1', $foreign_visual->resolve( 'gravity_flow.inbox' )['profile_id'], 'Conflicting Inbox activation remains untouched.' );
$conflict_after = ( new BindingSetLifecycle( $conflict_binding_store, new EvidenceReferenceGate( array() ) ) )->snapshot();
gpp_assert_same( $conflict_before, $conflict_after, 'Conflict preflight must not mutate EnvironmentBindingSet state.' );

gpp_assert_same( '1.0.0', $print_before['package_version'], 'PR4 must not silently migrate existing Print activation.' );

// GPP-18: Print-only successor transitions must preserve previously qualified Inbox.
// This case uses the existing synthetic host and real GPP lifecycle/service/model.
$gpp18_entry = array( 'id' => 9001, 'form_id' => 77 );
$gpp18_print_profile = null;
foreach ( $legacy_package['surface_profiles'] as $gpp18_profile ) {
    if ( 'print.dossier' === $gpp18_profile['surface'] ) {
        $gpp18_print_profile = $gpp18_profile;
        break;
    }
}
gpp_assert_true( is_array( $gpp18_print_profile ), 'GPP18: existing Print profile must be selected.' );
$gpp18_request = static function ( $active ) use ( $binding_store, $context ) {
    $lifecycle = new BindingSetLifecycle( $binding_store, new EvidenceReferenceGate( array() ) );
    return array(
        'context_key' => $lifecycle->contextKey( $context ),
        'binding_set_id' => $active['binding_set_id'],
        'binding_set_version' => $active['binding_set_version'],
        'semantic_slot_key' => 'student.gender',
        'canonical_option' => 'female',
    );
};
$gpp18_decision = static function ( $artifact ) use ( $profile, $successor, $gpp18_entry ) {
    $model = new InboxPresentationModel( $profile, array( $artifact ), $successor['semantic_slots'] );
    return $model->presentationReadiness( $gpp18_entry );
};
$gpp18_print_map = static function ( $artifact ) use ( $gpp18_print_profile, $legacy_package, $gpp18_entry ) {
    $model = new \GravityPresentationProfiles\SRWF\GravityFlow\PrintDossierPresentationModel(
        $gpp18_print_profile, array( $artifact ), $legacy_package['semantic_slots']
    );
    return $model->printOptionMap( $gpp18_entry, 'student.gender' );
};
list( $gpp18_before, $gpp18_before_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_true( $gpp18_decision( $gpp18_before_artifact )['ready'], 'GPP18: precondition requires qualified Inbox.' );
gpp_assert_same( array(), $gpp18_print_map( $gpp18_before_artifact ), 'GPP18: initial gender Print mapping is empty.' );
$gpp18_reads = GFAPI::$form_reads;
GFAPI::$throw_on_form_read = $gpp18_reads + 2;
try {
    $gpp18_confirm = $repair->confirmPrintOption( $gpp18_request( $gpp18_before ) + array( 'host_raw_value' => 'F-01' ) );
} finally {
    GFAPI::$throw_on_form_read = null;
}
gpp_assert_same( $gpp18_reads + 1, GFAPI::$form_reads, 'GPP18: Confirm uses one actual form observation for Print and retained Inbox.' );
list( $gpp18_after_confirm, $gpp18_confirm_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( 'PRINT_OPTION_CONFIRMED', $gpp18_confirm['status'], 'GPP18: confirm through production service.' );
gpp_assert_same( $gpp18_before['binding_set_id'], $gpp18_after_confirm['binding_set_id'], 'GPP18: confirm preserves binding identity.' );
gpp_assert_true( $gpp18_before['binding_set_version'] !== $gpp18_after_confirm['binding_set_version'], 'GPP18: confirmation creates an immutable successor.' );
gpp_assert_same( $gpp18_confirm['binding_set_version'], $gpp18_after_confirm['binding_set_version'], 'GPP18: confirm active persisted successor.' );
gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $gpp18_confirm_artifact ), 'GPP18: Print consumer reads the confirmed canonical mapping.' );
$gpp18_confirm_decision = $gpp18_decision( $gpp18_confirm_artifact );
echo 'GPP18_CONFIRM_WITNESS ' . json_encode( array( 'before' => $gpp18_before, 'after' => $gpp18_after_confirm, 'print_map' => $gpp18_print_map( $gpp18_confirm_artifact ), 'inbox' => $gpp18_confirm_decision ) ) . PHP_EOL;
$gpp18_repeat = $repair->confirmPrintOption( $gpp18_request( $gpp18_after_confirm ) + array( 'host_raw_value' => 'F-01' ) );
gpp_assert_same( 'UNCHANGED', $gpp18_repeat['status'], 'GPP18: repeated confirmation is a no-op.' );
gpp_assert_same( array( $gpp18_after_confirm, $gpp18_confirm_artifact ), pr4_active_binding( $binding_store, $context ), 'GPP18: no-op leaves exact active artifact unchanged.' );
// Isolate removal from a confirmation failure on the unmodified base. This
// explicit setup is test-fixture recovery only; the fixed path never needs it.
if ( ! $gpp18_confirm_decision['ready'] ) {
    $gpp18_fixture_setup = $inbox->initialize( array( 'form_id' => 77 ) );
    gpp_assert_same( InboxSetupService::STATUS_COMPLETED, $gpp18_fixture_setup['status'], 'GPP18: restore fixture before independent clear case.' );
}
list( $gpp18_before_clear, $gpp18_before_clear_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_true( $gpp18_decision( $gpp18_before_clear_artifact )['ready'], 'GPP18: clear precondition requires qualified Inbox.' );
gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $gpp18_before_clear_artifact ), 'GPP18: clear precondition requires confirmed mapping.' );
$gpp18_before_failed_clear = $binding_store->load();
$gpp18_before_failed_clear_evidence = $evidence_store->load();
GFAPI::$throw_on_form_read = GFAPI::$form_reads + 1;
$gpp18_clear_failed = false;
try {
    $repair->clearPrintOption( $gpp18_request( $gpp18_before_clear ) );
} catch ( \GravityPresentationProfiles\Core\Lifecycle\LifecycleException $exception ) {
    $gpp18_clear_failed = 'inbox_retained_availability_host_unavailable' === $exception->reasonCode();
} finally {
    GFAPI::$throw_on_form_read = null;
}
gpp_assert_true( $gpp18_clear_failed, 'GPP18: unexpected host failure does not report successful Clear.' );
gpp_assert_same( $gpp18_before_failed_clear, $binding_store->load(), 'GPP18: failed Clear does not change binding state.' );
gpp_assert_same( $gpp18_before_failed_clear_evidence, $evidence_store->load(), 'GPP18: failed Clear does not change confirmation evidence.' );
$gpp18_clear = $repair->clearPrintOption( $gpp18_request( $gpp18_before_clear ) );
list( $gpp18_after_clear, $gpp18_clear_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( 'PRINT_OPTION_CLEARED', $gpp18_clear['status'], 'GPP18: clear through production service.' );
gpp_assert_same( $gpp18_before_clear['binding_set_id'], $gpp18_after_clear['binding_set_id'], 'GPP18: clear preserves binding identity.' );
gpp_assert_true( $gpp18_before_clear['binding_set_version'] !== $gpp18_after_clear['binding_set_version'], 'GPP18: clearing creates an immutable successor.' );
gpp_assert_same( $gpp18_clear['binding_set_version'], $gpp18_after_clear['binding_set_version'], 'GPP18: clear active persisted successor.' );
gpp_assert_same( array(), $gpp18_print_map( $gpp18_clear_artifact ), 'GPP18: Print consumer reads no confirmed mapping after removal.' );
$gpp18_clear_decision = $gpp18_decision( $gpp18_clear_artifact );
echo 'GPP18_CLEAR_WITNESS ' . json_encode( array( 'before' => $gpp18_before_clear, 'after' => $gpp18_after_clear, 'print_map' => $gpp18_print_map( $gpp18_clear_artifact ), 'inbox' => $gpp18_clear_decision ) ) . PHP_EOL;
$gpp18_repeat_clear = $repair->clearPrintOption( $gpp18_request( $gpp18_after_clear ) );
gpp_assert_same( 'UNCHANGED', $gpp18_repeat_clear['status'], 'GPP18: repeated clear is a no-op.' );
gpp_assert_same( array( $gpp18_after_clear, $gpp18_clear_artifact ), pr4_active_binding( $binding_store, $context ), 'GPP18: repeated clear preserves exact artifact.' );
gpp_assert_same( $print_before, $visual->resolve( 'print.dossier' ), 'GPP18: Print profile activation is unchanged.' );
gpp_assert_same( $inbox_activation, $visual->resolve( 'gravity_flow.inbox' ), 'GPP18: Inbox profile activation is unchanged.' );
gpp_assert_true( $gpp18_confirm_decision['ready'] && $gpp18_clear_decision['ready'], 'GPP18: Print-only confirm and clear must preserve previously qualified Inbox readiness without Setup.' );

// Use isolated stores so the existing regression sequence is unchanged.
$gpp18_growth_binding = new Pr4MemoryStateStore();
$gpp18_growth_evidence = new Pr4MemoryStateStore();
gpp_assert_true( $gpp18_growth_binding->commit( 0, $binding_store->load() ), 'GPP18: copy binding fixture.' );
gpp_assert_true( $gpp18_growth_evidence->commit( 0, $evidence_store->load() ), 'GPP18: copy evidence fixture.' );
$gpp18_growth_repair = new BindingRepairService( $gpp18_growth_binding, $gpp18_growth_evidence, new GravityFormsFieldInventory() );
$gpp18_growth_lifecycle = new BindingSetLifecycle( $gpp18_growth_binding, new EvidenceReferenceGate( array() ) );
$gpp18_growth_origin = $gpp18_growth_lifecycle->export( $gpp18_after_clear['binding_set_id'], $gpp18_after_clear['binding_set_version'] );
$gpp18_inbox_refs = static function ( $artifact ) {
    return array_values( array_filter( $artifact['provenance']['evidence_refs'], static function ( $ref ) {
        return is_string( $ref ) && ( 0 === strpos( $ref, 'gpp-inbox-availability:' ) || 0 === strpos( $ref, 'gpp-inbox-host-source:' ) );
    } ) );
};
$gpp18_growth_bound = count( $gpp18_inbox_refs( $gpp18_clear_artifact ) );
$gpp18_growth_bytes = strlen( serialize( $gpp18_growth_binding->load() ) );
$gpp18_growth_active = $gpp18_after_clear;
$gpp18_growth_artifact = $gpp18_clear_artifact;
for ( $gpp18_i = 0; $gpp18_i < 100; $gpp18_i++ ) {
    $gpp18_growth_request = $gpp18_request( $gpp18_growth_active );
    if ( 0 === $gpp18_i % 2 ) {
        $gpp18_growth_repair->confirmPrintOption( $gpp18_growth_request + array( 'host_raw_value' => 'F-01' ) );
    } else {
        $gpp18_growth_repair->clearPrintOption( $gpp18_growth_request );
    }
    list( $gpp18_growth_active, $gpp18_growth_artifact ) = pr4_active_binding( $gpp18_growth_binding, $context );
    gpp_assert_true( $gpp18_decision( $gpp18_growth_artifact )['ready'], 'GPP18: growth sequence preserves current exact Inbox proof.' );
    gpp_assert_true( count( $gpp18_inbox_refs( $gpp18_growth_artifact ) ) <= $gpp18_growth_bound, 'GPP18: superseded Inbox provenance does not accumulate.' );
    gpp_assert_same( 0 === $gpp18_i % 2 ? array( 'female' => 'F-01' ) : array(), $gpp18_print_map( $gpp18_growth_artifact ), 'GPP18: growth sequence Print mapping.' );
}
gpp_assert_same( $gpp18_growth_origin, $gpp18_growth_lifecycle->export( $gpp18_after_clear['binding_set_id'], $gpp18_after_clear['binding_set_version'] ), 'GPP18: original immutable version remains exportable byte-for-byte.' );
echo 'GPP18_GROWTH_WITNESS ' . json_encode( array( 'edits' => 100, 'before_bytes' => $gpp18_growth_bytes, 'after_bytes' => strlen( serialize( $gpp18_growth_binding->load() ) ), 'before_inbox_refs' => $gpp18_growth_bound, 'after_inbox_refs' => count( $gpp18_inbox_refs( $gpp18_growth_artifact ) ) ) ) . PHP_EOL;


// GPP-18: Entry Detail structural and stable-source decisions on actual
// persisted successors. This is not a request-local authorization witness.
$gpp18_detail_profile = null;
foreach ( $successor['surface_profiles'] as $gpp18_surface ) {
    if ( 'gravity_flow.entry_detail' === $gpp18_surface['surface'] ) {
        $gpp18_detail_profile = $gpp18_surface;
        break;
    }
}
gpp_assert_true( is_array( $gpp18_detail_profile ), 'GPP18: existing Entry Detail profile selected.' );
foreach ( array( $gpp18_before_artifact, $gpp18_confirm_artifact, $gpp18_clear_artifact ) as $gpp18_artifact ) {
    $gpp18_detail_model = new \GravityPresentationProfiles\SRWF\GravityFlow\EntryDetailPresentationModel(
        $gpp18_detail_profile, array( $gpp18_artifact ), $successor['semantic_slots']
    );
    $gpp18_detail_decision = $gpp18_detail_model->presentationReadiness( $gpp18_entry, array() );
    gpp_assert_true( $gpp18_detail_decision['ready'], 'GPP18: Entry Detail structural admission remains ready.' );
    gpp_assert_same( $gpp18_artifact['binding_set_version'], $gpp18_detail_decision['binding_set_version'], 'GPP18: Entry Detail selects the actual successor.' );
    foreach ( array( 'entry.created_at' => array( 'type' => 'gravity_forms.entry_meta', 'meta_key' => 'date_created' ), 'workflow.current_step' => array( 'type' => 'gravity_flow.state', 'state_key' => 'current_step' ), 'workflow.status' => array( 'type' => 'gravity_flow.state', 'state_key' => 'status' ) ) as $gpp18_slot => $gpp18_source ) {
        $gpp18_resolved = $gpp18_detail_model->resolve( $gpp18_entry, $gpp18_slot );
        gpp_assert_true( $gpp18_resolved['resolved'], 'GPP18: stable Entry Detail source remains resolved: ' . $gpp18_slot );
        gpp_assert_same( \GravityPresentationProfiles\Core\Portable\CanonicalJson::encode( $gpp18_source ), \GravityPresentationProfiles\Core\Portable\CanonicalJson::encode( $gpp18_resolved['source_ref'] ), 'GPP18: stable Entry Detail source identity unchanged.' );
    }
}
echo "GPP18_ENTRY_DETAIL_PRESERVATION_PASS\n";

// Stale requests and an interleaved management activation must fail closed.
$gpp18_state_before_stale = $binding_store->load();
$gpp18_evidence_before_stale = $evidence_store->load();
foreach ( array( 'confirmPrintOption', 'clearPrintOption' ) as $gpp18_method ) {
    $gpp18_stale_request = $gpp18_request( $gpp18_before );
    if ( 'confirmPrintOption' === $gpp18_method ) {
        $gpp18_stale_request['host_raw_value'] = 'F-01';
    }
    try {
        $repair->{$gpp18_method}( $gpp18_stale_request );
        gpp_fail( 'GPP18: stale Print management request was accepted.' );
    } catch ( \GravityPresentationProfiles\Core\Lifecycle\LifecycleException $exception ) {
        gpp_assert_same( 'repair_activation_changed', $exception->reasonCode(), 'GPP18: stale Print request fails closed.' );
    }
}
gpp_assert_same( $gpp18_state_before_stale, $binding_store->load(), 'GPP18: stale requests cannot change binding state.' );
gpp_assert_same( $gpp18_evidence_before_stale, $evidence_store->load(), 'GPP18: stale requests cannot record confirmation evidence.' );

$evidence_store->before_commit = static function () use ( $repair, $gpp18_request, $gpp18_before_clear, $gpp18_after_clear ) {
    $target = $gpp18_request( $gpp18_before_clear );
    $repair->rollback( array(
        'context_key' => $target['context_key'],
        'binding_set_id' => $target['binding_set_id'],
        'binding_set_version' => $target['binding_set_version'],
        'expected_binding_set_id' => $gpp18_after_clear['binding_set_id'],
        'expected_binding_set_version' => $gpp18_after_clear['binding_set_version'],
    ) );
};
try {
    $repair->confirmPrintOption( $gpp18_request( $gpp18_after_clear ) + array( 'host_raw_value' => 'F-01' ) );
    gpp_fail( 'GPP18: concurrent activation was overwritten.' );
} catch ( \GravityPresentationProfiles\Core\Lifecycle\LifecycleException $exception ) {
    gpp_assert_same( 'stale_binding_management_action', $exception->reasonCode(), 'GPP18: final activation CAS rejects interleaving change.' );
}
list( $gpp18_race_active, $gpp18_race_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( $gpp18_before_clear, $gpp18_race_active, 'GPP18: concurrent authoritative activation survives.' );
gpp_assert_same( $gpp18_before_clear_artifact, $gpp18_race_artifact, 'GPP18: concurrent immutable artifact survives.' );
gpp_assert_true( $gpp18_decision( $gpp18_race_artifact )['ready'], 'GPP18: concurrent previously qualified Inbox remains ready.' );
echo "GPP18_ACTIVATION_CONFLICT_PASS\n";

// Both branches of clearPrintOption: remove one of multiple mappings, then
// the last. Expected canonical/raw values come from the synthetic host facts.
$gpp18_male = array_replace( $gpp18_request( $gpp18_race_active ), array( 'canonical_option' => 'male', 'host_raw_value' => 'M-02' ) );
$repair->confirmPrintOption( $gpp18_male );
list( $gpp18_two_active, $gpp18_two_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( array( 'female' => 'F-01', 'male' => 'M-02' ), $gpp18_print_map( $gpp18_two_artifact ), 'GPP18: both explicit Print choices persisted.' );
gpp_assert_true( $gpp18_decision( $gpp18_two_artifact )['ready'], 'GPP18: second option preserves Inbox.' );
$repair->clearPrintOption( array_replace( $gpp18_request( $gpp18_two_active ), array( 'canonical_option' => 'male' ) ) );
list( $gpp18_partial_active, $gpp18_partial_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $gpp18_partial_artifact ), 'GPP18: partial removal preserves the other mapping.' );
gpp_assert_true( $gpp18_decision( $gpp18_partial_artifact )['ready'], 'GPP18: partial removal preserves Inbox.' );
$repair->clearPrintOption( $gpp18_request( $gpp18_partial_active ) );
list( $gpp18_empty_active, $gpp18_empty_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( array(), $gpp18_print_map( $gpp18_empty_artifact ), 'GPP18: last removal clears mapping.' );
gpp_assert_true( $gpp18_decision( $gpp18_empty_artifact )['ready'], 'GPP18: last removal preserves Inbox.' );
echo "GPP18_PARTIAL_AND_LAST_REMOVAL_PASS\n";

$gpp18_claim_for = static function ( $artifact, $slot ) {
    foreach ( $artifact['runtime_claims'] as $claim ) {
        if ( 'availability' === $claim['claim'] && $slot === $claim['semantic_slot_key'] ) {
            return $claim;
        }
    }
    gpp_fail( 'GPP18: expected availability claim missing for ' . $slot );
};
$gpp18_resolve = static function ( $artifact, $slot ) use ( $profile, $successor, $gpp18_entry ) {
    $model = new InboxPresentationModel( $profile, array( $artifact ), $successor['semantic_slots'] );
    return $model->resolve( $gpp18_entry, $slot );
};
$gpp18_assert_unproven = static function ( $artifact, $slot ) use ( $gpp18_claim_for, $gpp18_resolve ) {
    $claim = $gpp18_claim_for( $artifact, $slot );
    gpp_assert_same( 'NOT_PROVEN', $claim['evidence_state'], 'GPP18: source must remain unproven: ' . $slot );
    gpp_assert_same( array(), $claim['evidence_refs'], 'GPP18: unproven source gains no references.' );
    gpp_assert_true( ! $gpp18_resolve( $artifact, $slot )['resolved'], 'GPP18: unproven source fails closed at consumer.' );
};

// Missing previously qualified source through actual Print service.
$gpp18_saved_form = GFAPI::$form;
try {
    GFAPI::$form['fields'] = array_values( array_filter( GFAPI::$form['fields'], static function ( $field ) { return 7 !== (int) $field->id; } ) );
    $repair->confirmPrintOption( $gpp18_request( $gpp18_empty_active ) + array( 'host_raw_value' => 'F-01' ) );
    list( $gpp18_missing_active, $gpp18_missing_artifact ) = pr4_active_binding( $binding_store, $context );
    gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $gpp18_missing_artifact ), 'GPP18: valid Print mapping remains effective.' );
    $gpp18_assert_unproven( $gpp18_missing_artifact, 'student.national_id' );
    gpp_assert_true( ! $gpp18_decision( $gpp18_missing_artifact )['ready'], 'GPP18: missing required source fails closed.' );
    gpp_assert_true( $gpp18_resolve( $gpp18_missing_artifact, 'student.photo' )['resolved'], 'GPP18: unrelated valid source still proven.' );
} finally {
    GFAPI::$form = $gpp18_saved_form;
}

// Mere reappearance must not silently renew previously unproven evidence.
$repair->clearPrintOption( $gpp18_request( $gpp18_missing_active ) );
list( $gpp18_unproven_active, $gpp18_unproven_artifact ) = pr4_active_binding( $binding_store, $context );
$gpp18_assert_unproven( $gpp18_unproven_artifact, 'student.national_id' );
gpp_assert_true( ! $gpp18_decision( $gpp18_unproven_artifact )['ready'], 'GPP18: unproven source still fails closed.' );
$gpp18_explicit = $inbox->initialize( array( 'form_id' => 77 ) );
gpp_assert_same( InboxSetupService::STATUS_COMPLETED, $gpp18_explicit['status'], 'GPP18: explicit qualification remains available.' );
list( $gpp18_restored_active, $gpp18_restored_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_true( $gpp18_decision( $gpp18_restored_artifact )['ready'], 'GPP18: explicit qualification after actual restoration reestablishes readiness.' );
echo "GPP18_MISSING_AND_PREVIOUSLY_UNPROVEN_PASS\n";

// A real remap leaves old-version refs stale and the changed field unproven.
pr4_map_field( $repair, $binding_store, $context, 'student.national_id', 4 );
list( $gpp18_remap_active, $gpp18_remap_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_true( ! $gpp18_decision( $gpp18_remap_artifact )['ready'], 'GPP18: remap precondition has stale Inbox evidence.' );
$repair->confirmPrintOption( $gpp18_request( $gpp18_remap_active ) + array( 'host_raw_value' => 'F-01' ) );
list( $gpp18_stale_active, $gpp18_stale_artifact ) = pr4_active_binding( $binding_store, $context );
gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $gpp18_stale_artifact ), 'GPP18: valid Print operation persists after remap.' );
gpp_assert_true( ! $gpp18_decision( $gpp18_stale_artifact )['ready'], 'GPP18: stale evidence must not be renewed by Print.' );
gpp_assert_true( ! $gpp18_resolve( $gpp18_stale_artifact, 'student.photo' )['resolved'], 'GPP18: copied old-version reference has no admission power.' );
$gpp18_assert_unproven( $gpp18_stale_artifact, 'student.national_id' );
echo "GPP18_STALE_AND_CHANGED_SOURCE_PASS\n";

// Independently isolated failure matrix: use the exact qualified pre-Clear
// persisted state; never mutate the main regression fixture.
$gpp18_clone = static function ( $state ) {
    $store = new Pr4MemoryStateStore();
    gpp_assert_true( $store->commit( 0, $state ), 'GPP18: clone persisted fixture.' );
    return $store;
};
$gpp18_error = static function ( $reason, $fn ) {
    try {
        $fn();
        gpp_fail( 'GPP18: operation unexpectedly succeeded: ' . $reason );
    } catch ( \GravityPresentationProfiles\Core\Lifecycle\LifecycleException $exception ) {
        gpp_assert_same( $reason, $exception->reasonCode(), 'GPP18: exact failure category.' );
    }
};
$gpp18_fb = $gpp18_clone( $gpp18_before_failed_clear );
$gpp18_fe = $gpp18_clone( $gpp18_before_failed_clear_evidence );
$gpp18_fr = new BindingRepairService( $gpp18_fb, $gpp18_fe, new GravityFormsFieldInventory() );
$gpp18_clear_request = $gpp18_request( $gpp18_before_clear );
GFAPI::$force_false = true;
try {
    $gpp18_error( 'inbox_retained_availability_host_unavailable', static function () use ( $gpp18_fr, $gpp18_clear_request ) { $gpp18_fr->clearPrintOption( $gpp18_clear_request ); } );
    $gpp18_error( 'print_option_host_observation_failed', static function () use ( $gpp18_fr, $gpp18_clear_request ) { $gpp18_fr->confirmPrintOption( $gpp18_clear_request + array( 'host_raw_value' => 'F-01' ) ); } );
    gpp_assert_same( $gpp18_before_failed_clear, $gpp18_fb->load(), 'Ambiguous false must preserve authoritative binding state.' );
    gpp_assert_same( $gpp18_before_failed_clear_evidence, $gpp18_fe->load(), 'Ambiguous false must preserve evidence.' );
    GFAPI::$form_exists = false;
    $gpp18_error( 'repair_form_missing', static function () use ( $gpp18_fr, $gpp18_clear_request ) { $gpp18_fr->confirmPrintOption( $gpp18_clear_request + array( 'host_raw_value' => 'F-01' ) ); } );
    $gpp18_fr->clearPrintOption( $gpp18_clear_request );
    list( $absent_active, $absent_artifact ) = pr4_active_binding( $gpp18_fb, $context );
    gpp_assert_same( array(), $gpp18_print_map( $absent_artifact ), 'Known absence permits independent last-option removal.' );
    gpp_assert_true( ! $gpp18_decision( $absent_artifact )['ready'], 'Known absence never renews Inbox availability.' );
    $gpp18_assert_unproven( $absent_artifact, 'student.national_id' );
} finally {
    GFAPI::$force_false = false;
    GFAPI::$form_exists = true;
}
echo "GPP18_HOST_FALSE_VS_ABSENCE_PASS\n";

// Invalid requests and inconsistent successful host responses must never
// publish a new binding or confirmation, even when a prior mapping is valid.
$invalid_b = $gpp18_clone( $gpp18_before_failed_clear );
$invalid_e = $gpp18_clone( $gpp18_before_failed_clear_evidence );
$invalid_r = new BindingRepairService( $invalid_b, $invalid_e, new GravityFormsFieldInventory() );
$gpp18_error( 'print_option_value_not_in_form', static function () use ( $invalid_r, $gpp18_clear_request ) {
    $invalid_r->confirmPrintOption( $gpp18_clear_request + array( 'host_raw_value' => 'UNDEFINED-RAW' ) );
} );
$gpp18_error( 'print_option_canonical_not_admitted', static function () use ( $invalid_r, $gpp18_clear_request ) {
    $invalid_r->clearPrintOption( array_replace( $gpp18_clear_request, array( 'canonical_option' => 'UNDEFINED-CANONICAL' ) ) );
} );
$valid_form = GFAPI::$form;
try {
    GFAPI::$form['fields'] = null;
    $gpp18_error( 'print_option_host_observation_failed', static function () use ( $invalid_r, $gpp18_clear_request ) {
        $invalid_r->confirmPrintOption( $gpp18_clear_request + array( 'host_raw_value' => 'F-01' ) );
    } );
    $gpp18_error( 'inbox_retained_availability_host_unavailable', static function () use ( $invalid_r, $gpp18_clear_request ) {
        $invalid_r->clearPrintOption( $gpp18_clear_request );
    } );
    GFAPI::$form = $valid_form;
    GFAPI::$form['fields'] = array_values( array_filter( GFAPI::$form['fields'], static function ( $field ) { return 8 !== (int) $field->id; } ) );
    $gpp18_error( 'repair_field_missing', static function () use ( $invalid_r, $gpp18_clear_request ) {
        $invalid_r->confirmPrintOption( $gpp18_clear_request + array( 'host_raw_value' => 'F-01' ) );
    } );
} finally {
    GFAPI::$form = $valid_form;
}
gpp_assert_same( $gpp18_before_failed_clear, $invalid_b->load(), 'Invalid requests preserve full binding state.' );
gpp_assert_same( $gpp18_before_failed_clear_evidence, $invalid_e->load(), 'Invalid requests preserve full evidence state.' );

// Valid partial removal with a known missing unrelated source keeps the
// remaining administrator mapping but never renews the unavailable Inbox proof.
$invalid_r->confirmPrintOption( array_replace( $gpp18_clear_request, array( 'canonical_option' => 'male', 'host_raw_value' => 'M-02' ) ) );
list( $both, $both_artifact ) = pr4_active_binding( $invalid_b, $context );
try {
    GFAPI::$form['fields'] = array_values( array_filter( GFAPI::$form['fields'], static function ( $field ) { return 7 !== (int) $field->id; } ) );
    $invalid_r->clearPrintOption( array_replace( $gpp18_request( $both ), array( 'canonical_option' => 'male' ) ) );
    list( $part, $part_artifact ) = pr4_active_binding( $invalid_b, $context );
    gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $part_artifact ), 'Missing unrelated source does not revoke valid remaining Print choice.' );
    $gpp18_assert_unproven( $part_artifact, 'student.national_id' );
    gpp_assert_true( ! $gpp18_decision( $part_artifact )['ready'], 'Partial removal never renews missing Inbox proof.' );
} finally {
    GFAPI::$form = $valid_form;
}

// No exact eligible retained claim: a valid last removal requires no host read.
$no_eligible_b = $gpp18_clone( $binding_store->load() );
$no_eligible_e = $gpp18_clone( $evidence_store->load() );
$no_eligible_r = new BindingRepairService( $no_eligible_b, $no_eligible_e, new GravityFormsFieldInventory() );
$reads_before = GFAPI::$form_reads;
GFAPI::$throw_on_form_read = $reads_before + 1;
try {
    $no_eligible_r->clearPrintOption( $gpp18_request( $gpp18_stale_active ) );
} finally {
    GFAPI::$throw_on_form_read = null;
}
gpp_assert_same( $reads_before, GFAPI::$form_reads, 'Clear with no eligible retained evidence performs no host observation.' );
list( $no_eligible_active, $no_eligible_artifact ) = pr4_active_binding( $no_eligible_b, $context );
gpp_assert_same( array(), $gpp18_print_map( $no_eligible_artifact ), 'No-eligible Clear persists the independently valid removal.' );
gpp_assert_true( ! $gpp18_decision( $no_eligible_artifact )['ready'], 'No-eligible Clear does not revive stale evidence.' );
echo "GPP18_INVALID_AND_NO_ELIGIBLE_CONTROLS_PASS\n";

// Every failed staged commit preserves prior authority. Inactive installed
// versions and exact admin evidence can remain, but cannot be rolled back to
// as previously authoritative or borrowed by the retry.
foreach ( array( 'import', 'evidence', 'activate' ) as $stage ) {
    $bs = $gpp18_clone( $gpp18_state_before_stale );
    $es = $gpp18_clone( $gpp18_evidence_before_stale );
    $rs = new BindingRepairService( $bs, $es, new GravityFormsFieldInventory() );
    $reader = new BindingSetLifecycle( $bs, new EvidenceReferenceGate( array() ) );
    $req = $gpp18_request( $gpp18_after_clear ) + array( 'host_raw_value' => 'F-01' );
    $before_versions = $bs->load()['installed'][ $req['binding_set_id'] ];
    $before_evidence = $es->load();
    $before_export = $reader->export( $req['binding_set_id'], $req['binding_set_version'] );
    if ( 'evidence' === $stage ) {
        $es->fail_revision = $before_evidence['revision'];
    } else {
        $bs->fail_revision = $bs->load()['revision'] + ( 'activate' === $stage ? 1 : 0 );
    }
    $gpp18_error( 'evidence' === $stage ? 'admin_evidence_commit_failed' : 'state_commit_failed', static function () use ( $rs, $req ) { $rs->confirmPrintOption( $req ); } );
    $bs->fail_revision = null;
    $es->fail_revision = null;
    gpp_assert_same( $gpp18_after_clear, $reader->resolve( $context ), 'Failed stage preserves prior active version.' );
    gpp_assert_same( $before_export, $reader->export( $req['binding_set_id'], $req['binding_set_version'] ), 'Failed stage preserves immutable export.' );
    $orphans = array_diff_key( $bs->load()['installed'][ $req['binding_set_id'] ], $before_versions );
    gpp_assert_same( 'import' === $stage ? 0 : 1, count( $orphans ), 'Only successfully installed candidate may remain inert.' );
    $new_events = array_diff_key( $es->load()['events'], $before_evidence['events'] );
    gpp_assert_same( 'activate' === $stage ? 1 : 0, count( $new_events ), 'Only successfully recorded exact evidence may remain.' );
    foreach ( $orphans as $version => $record ) {
        $gpp18_error( 'rollback_version_not_previously_authoritative', static function () use ( $rs, $req, $version ) {
            $rs->rollback( array( 'context_key' => $req['context_key'], 'binding_set_id' => $req['binding_set_id'], 'binding_set_version' => $version, 'expected_binding_set_id' => $req['binding_set_id'], 'expected_binding_set_version' => $req['binding_set_version'] ) );
        } );
    }
    $retry = $rs->confirmPrintOption( $req, $bs->load()['revision'] );
    list( $retry_active, $retry_artifact ) = pr4_active_binding( $bs, $context );
    gpp_assert_same( 'PRINT_OPTION_CONFIRMED', $retry['status'], 'Fresh retry completes after failure removed.' );
    gpp_assert_true( ! isset( $orphans[ $retry_active['binding_set_version'] ] ), 'Retry never reuses inert identity.' );
    gpp_assert_same( array( 'female' => 'F-01' ), $gpp18_print_map( $retry_artifact ), 'Retry publishes expected Print mapping.' );
    gpp_assert_true( $gpp18_decision( $retry_artifact )['ready'], 'Retry preserves qualified Inbox.' );
    foreach ( $new_events as $event_ref => $event ) {
        gpp_assert_true( ! in_array( $event_ref, $retry_artifact['provenance']['evidence_refs'], true ), 'Orphan evidence cannot become retry proof.' );
    }
    echo 'GPP18_STAGED_RECOVERY_PASS ' . $stage . PHP_EOL;
}
echo "INBOX_PRODUCTION_ACTIVATION_PASS\n";