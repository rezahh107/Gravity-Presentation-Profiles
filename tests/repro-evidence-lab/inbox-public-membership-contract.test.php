<?php
// Standalone PHP unit controls, synthetic host responses; NOT WordPress/Flow qualification.
// Default loads the real repository class. Optional source argument is for an exact method-slice run.
if ( PHP_SAPI !== 'cli' ) { exit( 1 ); }
$source = $argv[1] ?? __DIR__ . '/../../src/SRWF/GravityFlow/Inbox2Shortcode.php';
define( 'GRAVITY_FLOW_VERSION', $argv[2] ?? '3.1.2' );
class WP_Error {
    public function __construct( public string $code ) {}
}
function is_wp_error( $value ) { return $value instanceof WP_Error; }
function is_user_logged_in() { return $GLOBALS['logged_in']; }
function apply_filters( $name, $value ) { return $GLOBALS['filter_result'] ?? $value; }
class Gravity_Flow_Inbox {
    public static function get_defaults() { return $GLOBALS['defaults']; }
}
class Gravity_Flow_API {
    public static function get_inbox_entries( $args, &$total ) {
        $GLOBALS['calls'][] = $args;
        $reply = array_shift( $GLOBALS['replies'] );
        if ( null === $reply ) { throw new RuntimeException( 'Unexpected native call' ); }
        if ( array_key_exists( 'total', $reply ) ) { $total = $reply['total']; }
        if ( ! empty( $reply['throw'] ) ) { throw new RuntimeException( 'Synthetic host failure' ); }
        return $reply['page'];
    }
}
require $source;
$ref = new ReflectionClass( \GravityPresentationProfiles\SRWF\GravityFlow\Inbox2Shortcode::class );
$entries = $ref->getMethod( 'entries' );
$project = $ref->getMethod( 'projectNative' );
$passes = $fails = 0;
$case = static function ( $name, $replies, $check, $options = array() ) use ( $entries, $project, &$passes, &$fails ) {
    $GLOBALS['logged_in'] = $options['logged_in'] ?? true;
    $GLOBALS['defaults'] = $options['defaults'] ?? array( 'filter_key' => 'host-owned-actor' );
    $GLOBALS['filter_result'] = $options['filter_result'] ?? null;
    $GLOBALS['replies'] = $replies;
    $GLOBALS['calls'] = array();
    try {
        $value = $entries->invoke( null, array( 'form_id' => 17, 'user_id' => 999, 'filter_key' => 'untrusted' ), 2 );
        $check( $value, $GLOBALS['calls'], $project );
        ++$passes; echo "PASS $name\n";
    } catch ( Throwable $error ) {
        ++$fails; echo "FAIL $name: {$error->getMessage()}\n";
    }
};
$assert = static function ( $ok, $message = 'contract mismatch' ) { if ( ! $ok ) throw new RuntimeException( $message ); };
$entry = static fn( $id, $form = 17 ) => array( 'id' => $id, 'form_id' => $form, 'workflow_step' => 4 );
$reject = static function ( $code ) use ( $assert ) { return static function ( $v ) use ( $assert, $code ) { $assert( is_wp_error( $v ) && $v->code === $code, 'expected ' . $code ); }; };
$case( 'complete paged authorized membership, canonical numeric count', array(
    array( 'total' => '3', 'page' => array( $entry( 1 ), $entry( '2' ) ) ),
    array( 'total' => 3, 'page' => array( $entry( 3 ) ) ),
), static function ( $v, $calls, $project ) use ( $assert ) {
    $assert( is_array( $v ) && array_column( $v, 'id' ) === array( 1, '2', 3 ) );
    $assert( array_column( $calls, 'form_id' ) === array( 17, 17 ) );
    $assert( array_column( $calls, 'filter_key' ) === array( 'host-owned-actor', 'host-owned-actor' ) );
    $assert( ! isset( $calls[0]['user_id'] ) && $calls[1]['paging'] === array( 'offset' => 2, 'page_size' => 2 ) );
    $assert( array_column( $project->invoke( null, $v, 17 ), 'id' ) === array( 1, 2, 3 ) );
});
foreach ( array( 0, '0' ) as $zero ) {
    $case( 'explicit empty count ' . gettype( $zero ), array( array( 'total' => $zero, 'page' => array() ) ), static function ( $v, $calls ) use ( $assert ) { $assert( $v === array() && count( $calls ) === 1 ); } );
}
$case( 'missing count must not become empty success', array( array( 'page' => array() ) ), $reject( 'host_query_failed' ) );
foreach ( array( null, false, 'unknown', 0.0, '00', -1, '9999999999999999999999999999' ) as $bad ) {
    $case( 'invalid count ' . var_export( $bad, true ), array( array( 'total' => $bad, 'page' => array() ) ), $reject( 'host_query_failed' ) );
}
$case( 'native exception fails closed', array( array( 'throw' => true ) ), $reject( 'host_query_failed' ) );
$case( 'native WP_Error fails closed', array( array( 'total' => 0, 'page' => new WP_Error( 'native_failure' ) ) ), $reject( 'host_query_failed' ) );
$case( 'invalid defaults', array(), $reject( 'host_query_failed' ), array( 'defaults' => 'not-array' ) );
$case( 'invalid filtered args', array(), $reject( 'host_query_failed' ), array( 'filter_result' => 'not-array' ) );
$case( 'reduced page rejected', array( array( 'total' => 3, 'page' => array( $entry( 1 ) ) ) ), $reject( 'host_page_size_reduced' ) );
$case( 'excess row rejected', array( array( 'total' => 1, 'page' => array( $entry( 1 ), $entry( 2 ) ) ) ), $reject( 'unstable_or_incomplete_task_set' ) );
$case( 'changing total rejected', array( array( 'total' => 3, 'page' => array( $entry( 1 ), $entry( 2 ) ) ), array( 'total' => 4, 'page' => array( $entry( 3 ), $entry( 4 ) ) ) ), $reject( 'unstable_or_incomplete_task_set' ) );
$case( 'duplicate membership rejected', array( array( 'total' => 2, 'page' => array( $entry( 1 ), $entry( '1' ) ) ) ), $reject( 'invalid_identity' ) );
$case( 'foreign-form projection rejected', array( array( 'total' => 1, 'page' => array( $entry( 1, 19 ) ) ) ), static function ( $v, $calls, $project ) use ( $assert ) { $p = $project->invoke( null, $v, 17 ); $assert( is_wp_error( $p ) && $p->code === 'invalid_identity' ); } );
$case( 'safety bound retained', array( array( 'total' => 2001, 'page' => array( $entry( 1 ), $entry( 2 ) ) ) ), $reject( 'task_set_bound_exceeded' ) );
$case( 'no native call when unauthenticated', array(), static function ( $v, $calls ) use ( $assert ) { $assert( is_wp_error( $v ) && $v->code === 'authentication_required' && $calls === array() ); }, array( 'logged_in' => false ) );
// Additional isolated controls for the same combined consumer's actual rows()
// method. The native model below is a synthetic dependency, not integration.
if ( $ref->hasMethod( 'rows' ) ) {
    class SyntheticTaskProvider { const TASK_MODEL = 'task_model'; }
    class SyntheticTaskModel {
        public function get_table_header_defs( $args ) {
            if ( $GLOBALS['headers'] instanceof Throwable ) { throw $GLOBALS['headers']; }
            return $GLOBALS['headers'];
        }
        public function get_inbox_tasks( $args ) {
            if ( $GLOBALS['tasks'] instanceof Throwable ) { throw $GLOBALS['tasks']; }
            return $GLOBALS['tasks'];
        }
    }
    class SyntheticInboxHeader {
        public static function initialGeometryContract( $scope ) {
            return array( 'column_ids' => array( 'id', 'name', 'nid', 'grade', 'date' ) );
        }
    }
    class SyntheticTaskContainer {
        public function get( $key ) {
            if ( $GLOBALS['model'] instanceof Throwable ) { throw $GLOBALS['model']; }
            return $GLOBALS['model'];
        }
    }
    class SyntheticFlow { public function container() { return new SyntheticTaskContainer(); } }
    function gravity_flow() { return new SyntheticFlow(); }
    function get_permalink( $page ) { return 'https://example.invalid/inbox/'; }
    function add_query_arg( $query, $url ) { return $url . '?' . http_build_query( $query ); }
    class_alias( SyntheticTaskProvider::class, 'Gravity_Flow\Gravity_Flow\Inbox\Inbox_Service_Provider' );
    class_alias( SyntheticTaskModel::class, 'Gravity_Flow\Gravity_Flow\Inbox\Models\Task' );
    class_alias( SyntheticInboxHeader::class, 'GravityPresentationProfiles\SRWF\GravityFlow\InboxTableHeaderPresentation' );
    $rows = $ref->getMethod( 'rows' );
    $row_case = static function ( $name, $change, $check ) use ( $rows, $entry, &$passes, &$fails ) {
        $GLOBALS['logged_in'] = true;
        $GLOBALS['defaults'] = array();
        $GLOBALS['filter_result'] = null;
        $GLOBALS['calls'] = array();
        $GLOBALS['replies'] = array( array( 'total' => 1, 'page' => array( $entry( 7 ) + array( 'date_created' => '2026-01-01 00:00:00' ) ) ) );
        $GLOBALS['model'] = new SyntheticTaskModel();
        $GLOBALS['headers'] = array(
            array( 'field' => 'name', 'displayKey' => 'native_name' ),
            array( 'field' => 'nid', 'displayKey' => 'native_nid' ),
            array( 'field' => 'grade', 'displayKey' => 'native_grade' ),
        );
        $GLOBALS['tasks'] = array( array( 'id' => '7', 'native_name' => 'Synthetic &amp; Name', 'native_nid' => 'TEST-7', 'native_grade' => 'Grade', 'url_entry' => 'https://example.invalid/inbox/?page=gravityflow-inbox&view=entry&id=17&lid=7' ) );
        try {
            $change();
            $result = $rows->invoke( null, array( 'form_id' => 17, 'native_page_id' => 8 ) );
            $check( $result );
            ++$passes; echo "PASS $name\n";
        } catch ( Throwable $error ) {
            ++$fails; echo "FAIL $name: {$error->getMessage()}\n";
        }
    };
    $row_case( 'combined model exact native set and cell projection', static function () {}, static function ( $v ) use ( $assert ) {
        $assert( is_array( $v ) && count( $v ) === 1 && $v[0]['id'] === 7 );
        $assert( $v[0]['cells']['student_name']['text'] === 'Synthetic & Name' );
        $assert( $v[0]['cells']['national_id']['text'] === 'TEST-7' );
        $assert( $v[0]['native_url'] === $GLOBALS['tasks'][0]['url_entry'] );
    } );
    $row_case( 'unavailable private service', static function () { $GLOBALS['model'] = new RuntimeException( 'missing' ); }, $reject( 'ciq2_native_task_service_unavailable' ) );
    $row_case( 'wrong private service type', static function () { $GLOBALS['model'] = new stdClass(); }, $reject( 'ciq2_native_task_contract_changed' ) );
    $row_case( 'native header failure', static function () { $GLOBALS['headers'] = new RuntimeException( 'broken' ); }, $reject( 'ciq2_native_header_contract_changed' ) );
    $row_case( 'duplicate required native header', static function () { $GLOBALS['headers'][] = $GLOBALS['headers'][0]; }, $reject( 'ciq2_native_header_contract_changed' ) );
    $row_case( 'duplicate native display key', static function () { $GLOBALS['headers'][1]['displayKey'] = 'native_name'; }, $reject( 'ciq2_native_header_contract_changed' ) );
    $row_case( 'absent required display mapping', static function () { array_pop( $GLOBALS['headers'] ); }, $reject( 'ciq2_native_header_contract_changed' ) );
    $row_case( 'native task failure', static function () { $GLOBALS['tasks'] = new RuntimeException( 'broken' ); }, $reject( 'ciq2_native_task_contract_changed' ) );
    $row_case( 'native task identity not canonical', static function () { $GLOBALS['tasks'][0]['id'] = '07'; }, $reject( 'native_cell_identity_invalid' ) );
    $row_case( 'wrong native task membership', static function () { $GLOBALS['tasks'][0]['id'] = '8'; }, $reject( 'native_cell_task_set_changed' ) );
    $row_case( 'duplicate native task identity', static function () { $GLOBALS['tasks'][] = $GLOBALS['tasks'][0]; }, $reject( 'native_cell_identity_invalid' ) );
    $row_case( 'ambiguous public form identity', static function () { $GLOBALS['replies'][0]['page'][0]['form_id'] = '17bad'; }, $reject( 'invalid_identity' ) );
    $row_case( 'explicit empty public and native sets', static function () {
        $GLOBALS['replies'] = array( array( 'total' => 0, 'page' => array() ) );
        $GLOBALS['tasks'] = array();
    }, static function ( $v ) use ( $assert ) { $assert( $v === array() ); } );
    $row_case( 'empty public set cannot conceal extra native row', static function () {
        $GLOBALS['replies'] = array( array( 'total' => 0, 'page' => array() ) );
    }, $reject( 'native_cell_task_set_changed' ) );
}
echo 'RESULT ' . json_encode( array( 'version_label' => GRAVITY_FLOW_VERSION, 'scope' => 'synthetic public membership and native model contract', 'pass' => $passes, 'fail' => $fails ) ) . "\n";
exit( $fails ? 1 : 0 );
