<?php

namespace GravityPresentationProfiles\SRWF\GravityFlow {
	function headers_sent() {
		return false;
	}

	function header( $string, $replace = true ) {
		$GLOBALS['gpp_cache_parity_headers'][] = array(
			'header'  => $string,
			'replace' => (bool) $replace,
		);
	}
}

namespace {
	use GravityPresentationProfiles\Elementor\Inbox2AtomicIntegration;
	use GravityPresentationProfiles\SRWF\GravityFlow\Inbox2Shortcode;

	require_once __DIR__ . '/../helpers.php';
	require_once __DIR__ . '/../../src/Autoloader.php';

	$GLOBALS['gpp_cache_parity_post'] = null;
	$GLOBALS['gpp_cache_parity_meta'] = array();
	$GLOBALS['gpp_cache_parity_nocache_calls'] = 0;
	$GLOBALS['gpp_cache_parity_headers'] = array();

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

	function get_queried_object() {
		return $GLOBALS['gpp_cache_parity_post'];
	}

	function has_shortcode( $content, $tag ) {
		return is_string( $content ) && false !== strpos( $content, '[' . $tag );
	}

	function get_post_meta( $post_id, $key = '', $single = false ) {
		unset( $single );
		return $GLOBALS['gpp_cache_parity_meta'][ $post_id ][ $key ] ?? '';
	}

	function nocache_headers() {
		++$GLOBALS['gpp_cache_parity_nocache_calls'];
	}

	\GravityPresentationProfiles\Autoloader::register();

	// 1. Unrelated page negative case (must run before DONOTCACHEPAGE can be defined).
	$GLOBALS['gpp_cache_parity_post'] = new WP_Post( 101, 'page', '<p>Regular content</p>' );
	$GLOBALS['gpp_cache_parity_meta'] = array(
		101 => array( '_elementor_data' => '[{"id":"aabbccdd","elType":"widget","widgetType":"heading","elements":[]}]' ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( false, defined( 'DONOTCACHEPAGE' ), 'Unrelated page must not define DONOTCACHEPAGE.' );
	gpp_assert_same( 0, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Unrelated page must not invoke nocache_headers().' );
	gpp_assert_same( array(), $GLOBALS['gpp_cache_parity_headers'], 'Unrelated page must not emit Inbox 2 no-cache headers.' );

	// 2. Non-WP_Post queried object negative case.
	$GLOBALS['gpp_cache_parity_post'] = null;
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( false, defined( 'DONOTCACHEPAGE' ), 'Non-WP_Post object must not define DONOTCACHEPAGE.' );
	gpp_assert_same( 0, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Non-WP_Post object must not invoke nocache_headers().' );
	gpp_assert_same( array(), $GLOBALS['gpp_cache_parity_headers'], 'Non-WP_Post object must not emit Inbox 2 no-cache headers.' );

	// 3. Non-page post containing Atomic widget type without shortcode negative case.
	$GLOBALS['gpp_cache_parity_post'] = new WP_Post( 102, 'post', '<p>Blog post</p>' );
	$GLOBALS['gpp_cache_parity_meta'] = array(
		102 => array( '_elementor_data' => '[{"id":"a1b2c3d4","elType":"widget","widgetType":"' . Inbox2AtomicIntegration::TYPE . '","elements":[]}]' ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( false, defined( 'DONOTCACHEPAGE' ), 'Non-page post without shortcode must not define DONOTCACHEPAGE.' );
	gpp_assert_same( 0, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Non-page post without shortcode must not invoke nocache_headers().' );
	gpp_assert_same( array(), $GLOBALS['gpp_cache_parity_headers'], 'Non-page post without shortcode must not emit Inbox 2 no-cache headers.' );

	// 3b. Elementor page with unrelated widget text/settings mentioning Atomic widget type.
	$unrelated_text_doc = json_encode(
		array(
			array(
				'id'       => 'ccddeeff',
				'elType'   => 'container',
				'elements' => array(
					array(
						'id'         => '11223344',
						'elType'     => 'widget',
						'widgetType' => 'text-editor',
						'settings'   => array(
							'editor' => 'Do not cache {"elType":"widget","widgetType":"' . Inbox2AtomicIntegration::TYPE . '"}',
						),
						'elements'   => array(),
					),
				),
			),
		)
	);
	$GLOBALS['gpp_cache_parity_post'] = new WP_Post( 105, 'page', '<p>Guide</p>' );
	$GLOBALS['gpp_cache_parity_meta'] = array(
		105 => array( '_elementor_data' => $unrelated_text_doc ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( false, defined( 'DONOTCACHEPAGE' ), 'Unrelated widget mentioning Atomic type in text/settings must not define DONOTCACHEPAGE.' );
	gpp_assert_same( 0, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Unrelated widget mentioning Atomic type must not invoke nocache_headers().' );
	gpp_assert_same( array(), $GLOBALS['gpp_cache_parity_headers'], 'Unrelated widget mentioning Atomic type must not emit Inbox 2 no-cache headers.' );

	// 3c. Elementor page with malformed JSON mentioning Atomic widget type.
	$GLOBALS['gpp_cache_parity_post'] = new WP_Post( 106, 'page', '' );
	$GLOBALS['gpp_cache_parity_meta'] = array(
		106 => array( '_elementor_data' => '{malformed "' . Inbox2AtomicIntegration::TYPE . '"' ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( false, defined( 'DONOTCACHEPAGE' ), 'Malformed Elementor JSON must not define DONOTCACHEPAGE.' );
	gpp_assert_same( 0, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Malformed Elementor JSON must not invoke nocache_headers().' );
	gpp_assert_same( array(), $GLOBALS['gpp_cache_parity_headers'], 'Malformed Elementor JSON must not emit Inbox 2 no-cache headers.' );

	// 4. Atomic-only page positive case.
	$GLOBALS['gpp_cache_parity_post'] = new WP_Post( 103, 'page', '' );
	$GLOBALS['gpp_cache_parity_meta'] = array(
		103 => array( '_elementor_data' => '[{"id":"a1b2c3d4","elType":"widget","widgetType":"' . Inbox2AtomicIntegration::TYPE . '","elements":[]}]' ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_true( defined( 'DONOTCACHEPAGE' ) && true === DONOTCACHEPAGE, 'Atomic-only page must define DONOTCACHEPAGE as true.' );
	$atomic_nocache_calls = $GLOBALS['gpp_cache_parity_nocache_calls'];
	$atomic_headers       = $GLOBALS['gpp_cache_parity_headers'];
	$expected_headers     = array(
		array(
			'header'  => 'Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0',
			'replace' => true,
		),
		array(
			'header'  => 'Vary: Cookie',
			'replace' => false,
		),
	);
	gpp_assert_same( 1, $atomic_nocache_calls, 'Atomic-only page must invoke nocache_headers() once.' );
	gpp_assert_same( $expected_headers, $atomic_headers, 'Atomic-only page must emit exact Inbox 2 private no-cache headers.' );

	// 4b. Nested Atomic widget positive case (section -> column -> container -> e-flexbox -> widget).
	$nested_atomic_doc = json_encode(
		array(
			array(
				'id'       => 'sec00001',
				'elType'   => 'section',
				'elements' => array(
					array(
						'id'       => 'col00001',
						'elType'   => 'column',
						'elements' => array(
							array(
								'id'       => 'con00001',
								'elType'   => 'container',
								'elements' => array(
									array(
										'id'       => 'flx00001',
										'elType'   => 'e-flexbox',
										'elements' => array(
											array(
												'id'         => 'a1b2c3d4',
												'elType'     => 'widget',
												'widgetType' => Inbox2AtomicIntegration::TYPE,
												'elements'   => array(),
											),
										),
									),
								),
							),
						),
					),
				),
			),
		)
	);
	$GLOBALS['gpp_cache_parity_nocache_calls'] = 0;
	$GLOBALS['gpp_cache_parity_headers']       = array();
	$GLOBALS['gpp_cache_parity_post']          = new WP_Post( 107, 'page', '' );
	$GLOBALS['gpp_cache_parity_meta']          = array(
		107 => array( '_elementor_data' => $nested_atomic_doc ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( 1, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Nested Atomic widget page must invoke nocache_headers() once.' );
	gpp_assert_same( $expected_headers, $GLOBALS['gpp_cache_parity_headers'], 'Nested Atomic widget page must emit exact Inbox 2 private no-cache headers.' );

	// 5. Shortcode-only page parity check.
	$GLOBALS['gpp_cache_parity_nocache_calls'] = 0;
	$GLOBALS['gpp_cache_parity_headers']       = array();
	$GLOBALS['gpp_cache_parity_post']          = new WP_Post( 104, 'page', '[gpp_inbox_2 form="17" native_page="8"]' );
	$GLOBALS['gpp_cache_parity_meta']          = array(
		104 => array( '_elementor_data' => '' ),
	);
	Inbox2Shortcode::noCachePage();
	gpp_assert_same( 1, $GLOBALS['gpp_cache_parity_nocache_calls'], 'Shortcode-only page must invoke nocache_headers() once.' );
	gpp_assert_same( $atomic_headers, $GLOBALS['gpp_cache_parity_headers'], 'Atomic-only and Shortcode-only pages must emit identical no-cache headers.' );

	echo "INBOX2_CACHE_PARITY_PASS\n";
}
