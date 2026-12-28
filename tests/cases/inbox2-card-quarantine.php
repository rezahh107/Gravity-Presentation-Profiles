<?php

namespace GravityPresentationProfiles\SRWF\GravityFlow {
	function headers_sent() {
		return false;
	}

	function header( $string, $replace = true ) {
		unset( $string, $replace );
	}
}

namespace Elementor\Modules\AtomicWidgets\Elements\Base {
	abstract class Atomic_Widget_Base {}
}

namespace Elementor {
	class GppTestExperiments {
		public function is_feature_active( $feature ) {
			return 'e_atomic_elements' === $feature;
		}
	}

	class Plugin {
		public $experiments;

		public function __construct() {
			$this->experiments = new GppTestExperiments();
		}

		public static function instance() {
			static $instance = null;
			if ( null === $instance ) {
				$instance = new self();
			}
			return $instance;
		}
	}
}

namespace {
	use GravityPresentationProfiles\Elementor\Inbox2AtomicIntegration;
	use GravityPresentationProfiles\SRWF\GravityFlow\Inbox2Shortcode;

	require_once __DIR__ . '/../helpers.php';
	require_once __DIR__ . '/../../src/Autoloader.php';

	class GppTestJsonResponse extends RuntimeException {
		public $payload;
		public $status;

		public function __construct( $payload, $status ) {
			parent::__construct( 'json_response' );
			$this->payload = $payload;
			$this->status  = $status;
		}
	}

	class WP_Error {
		public $code;

		public function __construct( $code ) {
			$this->code = $code;
		}

		public function get_error_code() {
			return $this->code;
		}
	}

	class WP_Post {
		public $ID;
		public $post_type;
		public $post_status;
		public $post_content;

		public function __construct( $id, $post_type, $post_content = '', $post_status = 'publish' ) {
			$this->ID           = $id;
			$this->post_type    = $post_type;
			$this->post_content = $post_content;
			$this->post_status  = $post_status;
		}
	}

	class GFAPI {
		public static function get_form( $form_id ) {
			return 17 === (int) $form_id ? array( 'id' => 17, 'title' => 'Synthetic Form' ) : false;
		}
	}

	class Gravity_Flow_Inbox {
		public static function get_defaults() {
			return array( 'filter_key' => 'assigned' );
		}
	}

	class Gravity_Flow_API {
		public static function get_inbox_entries( $args, &$total ) {
			unset( $args );
			$entries = $GLOBALS['gpp_q_entries'];
			$total   = $GLOBALS['gpp_q_total'] ?? count( $entries );
			return $entries;
		}
	}

	class GppQTaskProvider {
		const TASK_MODEL = 'task_model';
	}

	class GppQTaskModel {
		public function get_table_header_defs( $args ) {
			unset( $args );
			if ( $GLOBALS['gpp_q_headers'] instanceof Throwable ) {
				throw $GLOBALS['gpp_q_headers'];
			}
			return $GLOBALS['gpp_q_headers'];
		}

		public function get_inbox_tasks( $args ) {
			unset( $args );
			if ( $GLOBALS['gpp_q_tasks'] instanceof Throwable ) {
				throw $GLOBALS['gpp_q_tasks'];
			}
			return $GLOBALS['gpp_q_tasks'];
		}
	}

	class GppQContainer {
		public function get( $key ) {
			unset( $key );
			return $GLOBALS['gpp_q_model'];
		}
	}

	class GppQFlow {
		public function container() {
			return new GppQContainer();
		}
	}

	class GppQHeaderPresentation {
		public static function initialGeometryContract( $scope ) {
			unset( $scope );
			return $GLOBALS['gpp_q_contract'];
		}
	}

	class_alias( GppQTaskProvider::class, 'Gravity_Flow\Gravity_Flow\Inbox\Inbox_Service_Provider' );
	class_alias( GppQTaskModel::class, 'Gravity_Flow\Gravity_Flow\Inbox\Models\Task' );
	class_alias( GppQHeaderPresentation::class, 'GravityPresentationProfiles\SRWF\GravityFlow\InboxTableHeaderPresentation' );

	function gravity_flow() {
		return new GppQFlow();
	}

	function is_wp_error( $value ) {
		return $value instanceof WP_Error;
	}

	function is_user_logged_in() {
		return (bool) $GLOBALS['gpp_q_logged_in'];
	}

	function current_user_can( $capability, $object_id = null ) {
		unset( $capability, $object_id );
		return true;
	}

	function post_password_required( $post ) {
		unset( $post );
		return false;
	}

	function get_queried_object_id() {
		return (int) $GLOBALS['gpp_q_page_id'];
	}

	function get_post( $id ) {
		return $GLOBALS['gpp_q_posts'][ (int) $id ] ?? null;
	}

	function get_post_meta( $post_id, $key = '', $single = false ) {
		unset( $single );
		return $GLOBALS['gpp_q_meta'][ (int) $post_id ][ $key ] ?? '';
	}

	function get_permalink( $id ) {
		$id = (int) $id;
		if ( 8 === $id ) {
			return 'https://example.invalid/inbox/';
		}
		if ( 50 === $id ) {
			return 'https://example.invalid/my-tasks/';
		}
		if ( 60 === $id ) {
			return 'https://example.invalid/my-tasks-atomic/';
		}
		return false;
	}

	function home_url() {
		return 'https://example.invalid';
	}

	function admin_url( $path = '' ) {
		return 'https://example.invalid/wp-admin/' . ltrim( $path, '/' );
	}

	function add_query_arg( $args, $url ) {
		$sep = false === strpos( $url, '?' ) ? '?' : '&';
		return $url . $sep . http_build_query( $args );
	}

	function wp_parse_url( $url, $component = -1 ) {
		return parse_url( $url, $component );
	}

	function apply_filters( $tag, $value ) {
		unset( $tag );
		return $value;
	}

	function has_block( $block_name, $post ) {
		unset( $block_name, $post );
		return false;
	}

	function get_shortcode_regex( $tagnames ) {
		$tagregexp = implode( '|', array_map( 'preg_quote', $tagnames ) );
		return '\\[(\\[?)(' . $tagregexp . ')(?![\\w-])([^\\]\\/]*(?:\\/(?!\\])[^\\]\\/]*)*?)(?:(\\/)\\]|\\](?:([^\\[]*+(?:\\[(?!\\/\\2\\])[^\\[]*+)*+)\\[\\/\\2\\])?)(\\]?)';
	}

	function shortcode_parse_atts( $text ) {
		$atts = array();
		if ( preg_match_all( '/([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/', $text, $matches, PREG_SET_ORDER ) ) {
			foreach ( $matches as $match ) {
				$atts[ strtolower( $match[1] ) ] = $match[2];
			}
		}
		return $atts;
	}

	function shortcode_atts( $pairs, $atts, $shortcode = '' ) {
		unset( $shortcode );
		$atts = (array) $atts;
		$out  = array();
		foreach ( $pairs as $name => $default ) {
			$out[ $name ] = array_key_exists( $name, $atts ) ? $atts[ $name ] : $default;
		}
		return $out;
	}

	function wp_unslash( $value ) {
		return $value;
	}

	function sanitize_text_field( $str ) {
		return trim( strip_tags( (string) $str ) );
	}

	function wp_create_nonce( $action ) {
		return 'nonce-' . md5( $action );
	}

	function wp_verify_nonce( $nonce, $action ) {
		return $nonce === wp_create_nonce( $action );
	}

	function wp_date( $format ) {
		return 'H:i' === $format ? '12:34' : '2026-01-01 12:34:00';
	}

	function esc_html( $text ) {
		return htmlspecialchars( (string) $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	}

	function esc_attr( $text ) {
		return htmlspecialchars( (string) $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	}

	function esc_url( $url ) {
		return htmlspecialchars( (string) $url, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	}

	function nocache_headers() {}

	function wp_send_json_success( $data = null, $status_code = null ) {
		throw new GppTestJsonResponse(
			array( 'success' => true, 'data' => $data ),
			null === $status_code ? 200 : $status_code
		);
	}

	function wp_send_json_error( $data = null, $status_code = null ) {
		throw new GppTestJsonResponse(
			array( 'success' => false, 'data' => $data ),
			null === $status_code ? 400 : $status_code
		);
	}

	\GravityPresentationProfiles\Autoloader::register();

	$atomic_element_id = 'a1b2c3d4';
	$atomic_doc        = json_encode(
		array(
			array(
				'id'       => 'aabbccdd',
				'elType'   => 'container',
				'elements' => array(
					array(
						'id'         => $atomic_element_id,
						'elType'     => 'widget',
						'widgetType' => Inbox2AtomicIntegration::TYPE,
						'settings'   => array(
							'form_id'        => array( '$$type' => 'string', 'value' => '17' ),
							'native_page_id' => array( '$$type' => 'string', 'value' => '8' ),
						),
						'elements'   => array(),
					),
				),
			),
		)
	);

	$reset_fixtures = static function ( $entries, $tasks ) use ( $atomic_doc ) {
		$GLOBALS['gpp_q_logged_in'] = true;
		$GLOBALS['gpp_q_page_id']   = 50;
		$GLOBALS['gpp_q_posts']     = array(
			8  => new WP_Post( 8, 'page', '[gravityflow page="inbox" form="17"]' ),
			50 => new WP_Post( 50, 'page', '[gpp_inbox_2 form="17" native_page="8"]' ),
			60 => new WP_Post( 60, 'page', '' ),
		);
		$GLOBALS['gpp_q_meta'] = array(
			60 => array(
				'_elementor_edit_mode' => 'builder',
				'_elementor_data'      => $atomic_doc,
			),
		);
		$GLOBALS['gpp_q_entries']  = $entries;
		$GLOBALS['gpp_q_total']    = null;
		$GLOBALS['gpp_q_tasks']    = $tasks;
		$GLOBALS['gpp_q_model']    = new GppQTaskModel();
		$GLOBALS['gpp_q_contract'] = array( 'column_ids' => array( 'id', 'name', 'nid', 'grade', 'date' ) );
		$GLOBALS['gpp_q_headers']  = array(
			array( 'field' => 'name', 'displayKey' => 'native_name' ),
			array( 'field' => 'nid', 'displayKey' => 'native_nid' ),
			array( 'field' => 'grade', 'displayKey' => 'native_grade' ),
		);
	};

	$detail_url = static function ( $entry_id ) {
		return 'https://example.invalid/inbox/?page=gravityflow-inbox&view=entry&id=17&lid=' . $entry_id;
	};

	$make_entry = static function ( $id, $date ) {
		return array(
			'id'            => (string) $id,
			'form_id'       => '17',
			'workflow_step' => 4,
			'date_created'  => $date,
		);
	};

	$make_task = static function ( $id, $name, $nid, $grade, $url = null ) use ( $detail_url ) {
		return array(
			'id'           => (string) $id,
			'native_name'  => $name,
			'native_nid'   => $nid,
			'native_grade' => $grade,
			'url_entry'    => null === $url ? $detail_url( $id ) : $url,
		);
	};

	$call_ajax_read = static function ( $page_id, $element_id = '' ) {
		$action = ( '' === $element_id ? 'gpp_inbox2_read|' : 'gpp_inbox2_atomic_read|' )
			. $page_id . '|17|8'
			. ( '' === $element_id ? '' : '|' . $element_id );
		$_POST = array(
			'page_id'        => (string) $page_id,
			'form_id'        => '17',
			'native_page_id' => '8',
			'element_id'     => $element_id,
			'nonce'          => wp_create_nonce( $action ),
		);
		try {
			Inbox2Shortcode::ajaxRead();
		} catch ( GppTestJsonResponse $response ) {
			return $response;
		}
		gpp_fail( 'Expected ajaxRead() to send a JSON response.' );
	};

	$parse_cards = static function ( $html ) {
		$doc      = new DOMDocument();
		$previous = libxml_use_internal_errors( true );
		$doc->loadHTML( '<?xml encoding="utf-8" ?>' . $html );
		libxml_clear_errors();
		libxml_use_internal_errors( $previous );
		$xpath = new DOMXPath( $doc );
		$cards = array();
		foreach ( $xpath->query( '//li[@data-ciq2-entry]' ) as $li ) {
			$id      = (int) $li->getAttribute( 'data-ciq2-entry' );
			$warning = $xpath->query( './/*[@data-ciq2-warning]', $li )->item( 0 );
			$link    = $xpath->query( './/a[@data-ciq2-detail]', $li )->item( 0 );
			$name    = $xpath->query( './/*[@data-ciq2-name]', $li )->item( 0 );
			$nid     = $xpath->query( './/*[@data-ciq2-national-id]', $li )->item( 0 );
			$grade   = $xpath->query( './/*[@data-ciq2-school-grade]', $li )->item( 0 );
			$ordinal = $xpath->query( './/*[@data-ciq2-ordinal]', $li )->item( 0 );
			$cards[ $id ] = array(
				'class'          => $li->getAttribute( 'class' ),
				'quarantined'    => $li->getAttribute( 'data-ciq2-quarantined' ),
				'invalid_fields' => $li->getAttribute( 'data-ciq2-invalid-fields' ),
				'name'           => $name ? trim( $name->textContent ) : null,
				'national_id'    => $nid ? trim( $nid->textContent ) : null,
				'school_grade'   => $grade ? trim( $grade->textContent ) : null,
				'has_ordinal'    => null !== $ordinal,
				'href'           => $link ? $link->getAttribute( 'href' ) : null,
				'warning_text'   => $warning ? trim( $warning->textContent ) : null,
				'warning_role'   => $warning ? $warning->getAttribute( 'role' ) : null,
			);
		}
		return $cards;
	};

	$ref       = new ReflectionClass( Inbox2Shortcode::class );
	$read_once = $ref->getMethod( 'readOnce' );

	// 1. Mixed-queue positive cases across empty, dash, em-dash, null, and raw HTML.
	$single_field_cases = array(
		'empty_national_id' => array(
			'task'           => $make_task( 103, 'زهرا کریمی', '', 'دهم تجربی' ),
			'invalid_fields' => 'national_id',
			'expected_label' => 'کد ملی',
			'absent_labels'  => array( 'نام دانش‌آموز', 'مدرسه/پایه' ),
			'expected_name'  => 'زهرا کریمی',
			'expected_nid'   => 'نامشخص',
			'expected_grade' => 'دهم تجربی',
		),
		'dash_school_grade' => array(
			'task'           => $make_task( 103, 'زهرا کریمی', '0033333333', '-' ),
			'invalid_fields' => 'school_grade',
			'expected_label' => 'مدرسه/پایه',
			'absent_labels'  => array( 'نام دانش‌آموز', 'کد ملی' ),
			'expected_name'  => 'زهرا کریمی',
			'expected_nid'   => '0033333333',
			'expected_grade' => 'نامشخص',
		),
		'em_dash_student_name' => array(
			'task'           => $make_task( 103, '—', '0033333333', 'دهم تجربی' ),
			'invalid_fields' => 'student_name',
			'expected_label' => 'نام دانش‌آموز',
			'absent_labels'  => array( 'کد ملی', 'مدرسه/پایه' ),
			'expected_name'  => 'نام دانش‌آموز نامشخص',
			'expected_nid'   => '0033333333',
			'expected_grade' => 'دهم تجربی',
		),
		'raw_html_student_name' => array(
			'task'           => $make_task( 103, '<img src=x onerror=alert(1)>', '0033333333', 'دهم تجربی' ),
			'invalid_fields' => 'student_name',
			'expected_label' => 'نام دانش‌آموز',
			'absent_labels'  => array( 'کد ملی', 'مدرسه/پایه' ),
			'expected_name'  => 'نام دانش‌آموز نامشخص',
			'expected_nid'   => '0033333333',
			'expected_grade' => 'دهم تجربی',
		),
		'null_national_id' => array(
			'task'           => $make_task( 103, 'زهرا کریمی', null, 'دهم تجربی' ),
			'invalid_fields' => 'national_id',
			'expected_label' => 'کد ملی',
			'absent_labels'  => array( 'نام دانش‌آموز', 'مدرسه/پایه' ),
			'expected_name'  => 'زهرا کریمی',
			'expected_nid'   => 'نامشخص',
			'expected_grade' => 'دهم تجربی',
		),
	);

	foreach ( $single_field_cases as $label => $spec ) {
		$entries = array(
			$make_entry( 101, '2026-01-01 10:00:00' ),
			$make_entry( 102, '2026-01-01 10:05:00' ),
			$make_entry( 103, '2026-01-01 10:10:00' ),
		);
		$tasks = array(
			$make_task( 101, 'علی رضایی', '0011111111', 'نهم' ),
			$make_task( 102, 'سارا احمدی', '0022222222', 'دهم ریاضی' ),
			$spec['task'],
		);
		$reset_fixtures( $entries, $tasks );

		$shortcode_html = Inbox2Shortcode::render( array( 'form' => '17', 'native_page' => '8' ) );
		$shortcode_ajax = $call_ajax_read( 50 );
		$atomic_ajax    = $call_ajax_read( 60, $atomic_element_id );

		gpp_assert_same( 200, $shortcode_ajax->status, $label . ': shortcode ajaxRead must return 200.' );
		gpp_assert_same( true, $shortcode_ajax->payload['success'], $label . ': shortcode ajaxRead must succeed.' );
		gpp_assert_same( 3, $shortcode_ajax->payload['data']['count'], $label . ': shortcode ajaxRead count mismatch.' );

		gpp_assert_same( 200, $atomic_ajax->status, $label . ': atomic ajaxRead must return 200.' );
		gpp_assert_same( true, $atomic_ajax->payload['success'], $label . ': atomic ajaxRead must succeed.' );
		gpp_assert_same( 3, $atomic_ajax->payload['data']['count'], $label . ': atomic ajaxRead count mismatch.' );

		foreach ( array( 'shortcode_render' => $shortcode_html, 'shortcode_ajax' => $shortcode_ajax->payload['data']['html'], 'atomic_ajax' => $atomic_ajax->payload['data']['html'] ) as $surface => $html ) {
			gpp_assert_same( false, stripos( $html, '<img' ), $label . '/' . $surface . ': raw HTML must not be rendered.' );
			gpp_assert_same( false, stripos( $html, 'onerror' ), $label . '/' . $surface . ': raw HTML handler must not be rendered.' );
			$cards = $parse_cards( $html );
			gpp_assert_same( array( 101, 102, 103 ), array_keys( $cards ), $label . '/' . $surface . ': all 3 entries must remain rendered.' );

			foreach ( array( 101, 102 ) as $healthy_id ) {
				gpp_assert_same( 'ciq2-case', $cards[ $healthy_id ]['class'], $label . '/' . $surface . ': healthy card class must stay unchanged.' );
				gpp_assert_same( '', $cards[ $healthy_id ]['quarantined'], $label . '/' . $surface . ': healthy card must not be quarantined.' );
				gpp_assert_same( null, $cards[ $healthy_id ]['warning_text'], $label . '/' . $surface . ': healthy card must not render a warning.' );
			}

			$bad = $cards[103];
			gpp_assert_same( 'ciq2-case ciq2-case--quarantined', $bad['class'], $label . '/' . $surface . ': incomplete card must carry warning modifier class.' );
			gpp_assert_same( 'true', $bad['quarantined'], $label . '/' . $surface . ': incomplete card must mark data-ciq2-quarantined.' );
			gpp_assert_same( $spec['invalid_fields'], $bad['invalid_fields'], $label . '/' . $surface . ': invalid_fields attribute mismatch.' );
			gpp_assert_same( $spec['expected_name'], $bad['name'], $label . '/' . $surface . ': student name text mismatch.' );
			gpp_assert_same( $spec['expected_nid'], $bad['national_id'], $label . '/' . $surface . ': national id text mismatch.' );
			gpp_assert_same( $spec['expected_grade'], $bad['school_grade'], $label . '/' . $surface . ': school/grade text mismatch.' );
			gpp_assert_true( $bad['has_ordinal'], $label . '/' . $surface . ': quarantined card must keep ordinal hook.' );
			gpp_assert_true( is_string( $bad['href'] ) && false !== strpos( $bad['href'], 'page=gravityflow-inbox' ) && false !== strpos( $bad['href'], 'lid=103' ), $label . '/' . $surface . ': quarantined card must preserve valid native Detail link.' );
			gpp_assert_same( '', $bad['warning_role'], $label . '/' . $surface . ': per-card warning must not use role="alert".' );
			gpp_assert_true( false !== strpos( (string) $bad['warning_text'], 'فیلد ناقص یا نامعتبر: ' . $spec['expected_label'] ), $label . '/' . $surface . ': warning must name exact missing/invalid field.' );
			foreach ( $spec['absent_labels'] as $absent ) {
				gpp_assert_same( false, strpos( (string) $bad['warning_text'], $absent ), $label . '/' . $surface . ': warning must not list healthy field ' . $absent );
			}
		}
	}

	// 2. Multiple missing/invalid fields cases.
	$reset_fixtures(
		array( $make_entry( 201, '2026-01-01 10:00:00' ), $make_entry( 202, '2026-01-01 10:05:00' ) ),
		array(
			$make_task( 201, '', '-', 'یازدهم انسانی' ),
			$make_task( 202, '<b>raw</b>', '', '—' ),
		)
	);
	$multi_cards = $parse_cards( Inbox2Shortcode::render( array( 'form' => '17', 'native_page' => '8' ) ) );
	gpp_assert_same( 'student_name,national_id', $multi_cards[201]['invalid_fields'], 'Two missing fields must both be tracked.' );
	gpp_assert_true( false !== strpos( (string) $multi_cards[201]['warning_text'], 'فیلدهای ناقص یا نامعتبر: نام دانش‌آموز، کد ملی.' ), 'Two-field warning must use plural wording and list both fields.' );
	gpp_assert_same( false, strpos( (string) $multi_cards[201]['warning_text'], 'مدرسه/پایه' ), 'Two-field warning must not name valid school/grade.' );
	gpp_assert_same( 'یازدهم انسانی', $multi_cards[201]['school_grade'], 'Valid field on multi-invalid card must remain visible.' );

	$multi_html = Inbox2Shortcode::render( array( 'form' => '17', 'native_page' => '8' ) );
	gpp_assert_same( false, strpos( $multi_html, '<b>raw</b>' ), 'Raw HTML must never be emitted on three-field quarantined card.' );
	gpp_assert_same( 'student_name,national_id,school_grade', $multi_cards[202]['invalid_fields'], 'All three missing/invalid fields must be tracked.' );
	gpp_assert_true( false !== strpos( (string) $multi_cards[202]['warning_text'], 'فیلدهای ناقص یا نامعتبر: نام دانش‌آموز، کد ملی، مدرسه/پایه.' ), 'Three-field warning must list all three fields.' );

	// 3. Fail-closed negative cases must still reject the whole queue.
	$expect_fail_closed = static function ( $name, $setup, $expected_code ) use ( $read_once, $call_ajax_read ) {
		$setup();
		$result = $read_once->invoke( null, array( 'form_id' => 17, 'native_page_id' => 8 ) );
		gpp_assert_true( is_wp_error( $result ), $name . ': readOnce() must fail closed with WP_Error.' );
		gpp_assert_same( $expected_code, $result->get_error_code(), $name . ': unexpected WP_Error code.' );

		if ( 'authentication_required' === $expected_code ) {
			$ajax = $call_ajax_read( 50 );
			gpp_assert_same( 403, $ajax->status, $name . ': unauthenticated ajaxRead() must return 403.' );
			$html = Inbox2Shortcode::render( array( 'form' => '17', 'native_page' => '8' ) );
			gpp_assert_true( false !== strpos( $html, 'role="alert"' ), $name . ': unauthenticated render() must fail closed with an alert.' );
		} else {
			$ajax = $call_ajax_read( 50 );
			gpp_assert_same( 503, $ajax->status, $name . ': structural/contract failure must return HTTP 503.' );
			gpp_assert_same( 'incomplete_authorized_snapshot', $ajax->payload['data']['reason'], $name . ': expected incomplete_authorized_snapshot reason.' );
			$html = Inbox2Shortcode::render( array( 'form' => '17', 'native_page' => '8' ) );
			gpp_assert_true( false !== strpos( $html, 'role="alert"' ), $name . ': render() must fail closed with an alert.' );
		}
	};

	$expect_fail_closed( 'missing_native_display_key', static function () use ( $reset_fixtures, $make_entry, $make_task, $detail_url ) {
		$reset_fixtures(
			array(
				$make_entry( 1, '2026-01-01 10:00:00' ),
				$make_entry( 2, '2026-01-01 10:05:00' ),
			),
			array(
				$make_task( 1, 'علی', '0011111111', 'دهم' ),
				array(
					'id'           => '2',
					'native_name'  => 'سارا',
					'native_grade' => 'دهم',
					'url_entry'    => $detail_url( 2 ),
				),
			)
		);
	}, 'ciq2_native_row_contract_changed' );

	$expect_fail_closed( 'header_contract_mismatch', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures( array( $make_entry( 1, '2026-01-01 10:00:00' ) ), array( $make_task( 1, 'علی', '1', 'دهم' ) ) );
		$GLOBALS['gpp_q_headers'] = array();
	}, 'ciq2_native_header_contract_changed' );

	$expect_fail_closed( 'task_set_mismatch', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures( array( $make_entry( 1, '2026-01-01 10:00:00' ) ), array( $make_task( 2, 'علی', '1', 'دهم' ) ) );
	}, 'native_cell_task_set_changed' );

	$expect_fail_closed( 'invalid_native_detail_url_even_with_empty_field', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures(
			array( $make_entry( 1, '2026-01-01 10:00:00' ) ),
			array( $make_task( 1, '', '1', 'دهم', 'https://evil.invalid/phish' ) )
		);
	}, 'ciq2_unqualified_native_detail_url' );

	$expect_fail_closed( 'invalid_creation_timestamp', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures( array( $make_entry( 1, 'not-a-date' ) ), array( $make_task( 1, 'علی', '1', 'دهم' ) ) );
	}, 'ciq2_unqualified_creation_timestamp' );

	$expect_fail_closed( 'missing_qualified_binding', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures( array( $make_entry( 1, '2026-01-01 10:00:00' ) ), array( $make_task( 1, 'علی', '1', 'دهم' ) ) );
		$GLOBALS['gpp_q_contract'] = null;
	}, 'ciq2_unqualified_required_binding' );

	$expect_fail_closed( 'unauthenticated_access', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures( array( $make_entry( 1, '2026-01-01 10:00:00' ) ), array( $make_task( 1, 'علی', '1', 'دهم' ) ) );
		$GLOBALS['gpp_q_logged_in'] = false;
	}, 'authentication_required' );

	$expect_fail_closed( 'task_set_bound_exceeded', static function () use ( $reset_fixtures, $make_entry, $make_task ) {
		$reset_fixtures( array( $make_entry( 1, '2026-01-01 10:00:00' ) ), array( $make_task( 1, 'علی', '1', 'دهم' ) ) );
		$GLOBALS['gpp_q_total'] = 2001;
	}, 'task_set_bound_exceeded' );

	// 4. Atomic Twig template must remain free of entry/user data, nonces, and DB calls.
	$twig = file_get_contents( __DIR__ . '/../../templates/inbox2-atomic.html.twig' );
	gpp_assert_true( is_string( $twig ) && '' !== $twig, 'Atomic Twig template must be readable.' );
	$twig_code = preg_replace( '/\{#.*?#\}/s', '', $twig );
	gpp_assert_true( is_string( $twig_code ), 'Atomic Twig comment stripping must succeed.' );
	foreach ( array( 'nonce', 'ciq2-entry', 'student_name', 'national_id', 'school_grade', 'wpdb', 'GFAPI', 'get_inbox_entries' ) as $forbidden ) {
		gpp_assert_same( false, stripos( $twig_code, $forbidden ), 'Atomic Twig template must not contain ' . $forbidden );
	}

	echo "INBOX2_CARD_QUARANTINE_PASS\n";
}
