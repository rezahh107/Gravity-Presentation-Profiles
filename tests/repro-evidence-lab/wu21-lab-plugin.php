<?php
/**
 * WU21 diagnostics-only MU plugin.
 *
 * PR4 provisions and renders Inbox semantics through the real GPP product path.
 * This test-only plugin therefore observes Gravity Flow's native Live Refresh
 * transport only; it does not add columns, values, bindings, profiles or task
 * behavior.
 */
if ( ! defined( 'ABSPATH' ) ) {
    exit( 1 );
}

final class GPP_WU21_Polling_Diagnostics {
    const ROUTE = '/gravityflow/internal/inbox/changes';
    const REQUEST_PATH = '/wp-json/gravityflow/internal/inbox/changes';

    private static $active = false;
    private static $wp_die_delegate = null;

    public static function boot() {
        add_filter( 'rest_pre_dispatch', array( __CLASS__, 'before_dispatch' ), 10, 3 );
        add_filter( 'rest_request_after_callbacks', array( __CLASS__, 'after_callbacks' ), 10, 3 );
        add_filter( 'wp_die_handler', array( __CLASS__, 'filter_wp_die_handler' ), 999, 1 );
        register_shutdown_function( array( __CLASS__, 'shutdown' ) );
    }

    public static function filter_wp_die_handler( $handler ) {
        if ( ! self::is_polling_request_uri() ) {
            return $handler;
        }
        self::$wp_die_delegate = $handler;
        return array( __CLASS__, 'handle_wp_die' );
    }

    public static function handle_wp_die( $message, $title = '', $args = array() ) {
        $template = get_option( 'template' );
        $stylesheet = get_option( 'stylesheet' );
        $template_path = WP_CONTENT_DIR . '/themes/' . $template;
        $stylesheet_path = WP_CONTENT_DIR . '/themes/' . $stylesheet;
        $trace = array();
        foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 40 ) as $frame ) {
            $trace[] = array(
                'file' => isset( $frame['file'] ) ? $frame['file'] : null,
                'line' => isset( $frame['line'] ) ? $frame['line'] : null,
                'function' => isset( $frame['function'] ) ? $frame['function'] : null,
                'class' => isset( $frame['class'] ) ? $frame['class'] : null,
                'type' => isset( $frame['type'] ) ? $frame['type'] : null,
            );
        }

        self::write_event(
            array(
                'event' => 'wp_die_polling_request',
                'request_uri' => isset( $_SERVER['REQUEST_URI'] ) ? $_SERVER['REQUEST_URI'] : null,
                'message' => self::bounded_value( $message ),
                'title' => self::bounded_value( $title ),
                'template_option' => $template,
                'stylesheet_option' => $stylesheet,
                'template_path' => $template_path,
                'template_path_exists' => is_dir( $template_path ),
                'stylesheet_path' => $stylesheet_path,
                'stylesheet_path_exists' => is_dir( $stylesheet_path ),
                'trace' => $trace,
            )
        );

        $delegate = self::$wp_die_delegate;
        if ( ! is_callable( $delegate ) || array( __CLASS__, 'handle_wp_die' ) === $delegate ) {
            $delegate = '_default_wp_die_handler';
        }
        return call_user_func( $delegate, $message, $title, $args );
    }

    public static function before_dispatch( $result, $server, $request ) {
        if ( ! $request instanceof WP_REST_Request || self::ROUTE !== $request->get_route() ) {
            return $result;
        }

        self::$active = true;
        $token = $request->get_param( 'gflow_access_token' );
        $decoded = false;
        if ( is_string( $token ) && '' !== $token && function_exists( 'gravity_flow' ) ) {
            $decoded = gravity_flow()->decode_access_token( $token );
        }

        $search_args = $request->get_param( 'search_args' );
        if ( is_string( $search_args ) ) {
            $decoded_search_args = json_decode( $search_args, true );
            if ( is_array( $decoded_search_args ) ) {
                $search_args = $decoded_search_args;
            }
        }

        self::write_event(
            array(
                'event' => 'rest_pre_dispatch',
                'route' => $request->get_route(),
                'method' => $request->get_method(),
                'current_user_id' => get_current_user_id(),
                'is_user_logged_in' => is_user_logged_in(),
                'token_present' => is_string( $token ) && '' !== $token,
                'token_sha256' => is_string( $token ) && '' !== $token ? hash( 'sha256', $token ) : null,
                'token_subject' => is_array( $decoded ) && isset( $decoded['sub'] ) ? sanitize_text_field( $decoded['sub'] ) : null,
                'current_ids' => $request->get_param( 'current_ids' ),
                'search_args' => $search_args,
            )
        );

        return $result;
    }

    public static function after_callbacks( $response, $handler, $request ) {
        if ( ! $request instanceof WP_REST_Request || self::ROUTE !== $request->get_route() ) {
            return $response;
        }

        $normalized = is_wp_error( $response ) ? rest_convert_error_to_response( $response ) : rest_ensure_response( $response );
        self::write_event(
            array(
                'event' => 'rest_request_after_callbacks',
                'route' => $request->get_route(),
                'status' => $normalized instanceof WP_REST_Response ? $normalized->get_status() : null,
                'response_data' => self::bounded_value( $normalized instanceof WP_REST_Response ? $normalized->get_data() : $response ),
            )
        );
        self::$active = false;

        return $response;
    }

    public static function shutdown() {
        if ( ! self::$active ) {
            return;
        }
        $error = error_get_last();
        self::write_event(
            array(
                'event' => 'shutdown_after_polling_request',
                'fatal' => is_array( $error ) ? array(
                    'type' => isset( $error['type'] ) ? $error['type'] : null,
                    'message' => isset( $error['message'] ) ? self::bounded_text( $error['message'], 12000 ) : null,
                    'file' => isset( $error['file'] ) ? $error['file'] : null,
                    'line' => isset( $error['line'] ) ? $error['line'] : null,
                ) : null,
            )
        );
    }

    private static function is_polling_request_uri() {
        return isset( $_SERVER['REQUEST_URI'] ) && false !== strpos( $_SERVER['REQUEST_URI'], self::REQUEST_PATH );
    }

    private static function bounded_value( $value ) {
        if ( is_wp_error( $value ) ) {
            return array( 'codes' => $value->get_error_codes(), 'messages' => $value->get_error_messages() );
        }
        if ( is_scalar( $value ) || null === $value ) {
            return self::bounded_text( $value, 4000 );
        }
        return self::bounded_text( wp_json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ), 8000 );
    }

    private static function bounded_text( $value, $limit ) {
        $text = (string) $value;
        return strlen( $text ) > $limit ? substr( $text, 0, $limit ) . '…' : $text;
    }

    private static function write_event( $event ) {
        $artifact_dir = getenv( 'WU21_ARTIFACT_DIR' );
        if ( ! $artifact_dir ) {
            return;
        }
        $event['observed_at_utc'] = gmdate( 'c' );
        file_put_contents(
            trailingslashit( $artifact_dir ) . 'polling-server-events.jsonl',
            wp_json_encode( $event, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n",
            FILE_APPEND
        );
    }
}

add_action( 'plugins_loaded', array( 'GPP_WU21_Polling_Diagnostics', 'boot' ), 31 );

/**
 * Render an existing synthetic Inbox fixture through a real Elementor shortcode
 * widget by re-entering the same queried page's normal WordPress content pipeline.
 * Elementor removes its own the_content callback while rendering elements, so
 * this exercises native block/shortcode processing without an out-of-content
 * do_blocks() admission or builder recursion.
 */
function gpp_wu21_elementor_inbox_content( $attributes ) {
    $attributes = shortcode_atts( array( 'page_id' => 0 ), $attributes, 'gpp_wu21_elementor_inbox' );
    $page_id    = absint( $attributes['page_id'] );

    if (
        ! is_singular()
        || $page_id <= 0
        || $page_id !== (int) get_queried_object_id()
        || $page_id !== (int) get_the_ID()
    ) {
        return '';
    }

    $content = get_post_field( 'post_content', $page_id );
    if ( ! $content ) {
        return '';
    }

    return apply_filters( 'the_content', $content );
}
add_shortcode( 'gpp_wu21_elementor_inbox', 'gpp_wu21_elementor_inbox_content' );

// Keep the Raw Native bypass as a separate WU21-only module. The repository is
// symlinked into the ephemeral plugin directory by the existing lab workflow,
// so this adds no production bootstrap or workflow-owned runtime mode.
$gpp_wu21_native_baseline_module = WP_PLUGIN_DIR . '/gravity-presentation-profiles/tests/repro-evidence-lab/wu21-native-inbox-baseline-mode.php';
if ( is_file( $gpp_wu21_native_baseline_module ) ) {
    require_once $gpp_wu21_native_baseline_module;
}


// Lab-only request-local provenance: record when the GF Add-On Framework
// resolves translated headings relative to native user-locale activation.
if ( isset( $_GET['page'] ) && 'gf_settings' === $_GET['page'] ) {
    $gpp_wu21_locale_trace = static function ( $phase, $original, $translated ) {
        $dir = getenv( 'WU21_ARTIFACT_DIR' );
        if ( ! is_string( $dir ) || ! is_dir( $dir ) ) {
            return;
        }
        $event = array(
            'phase' => $phase,
            'original' => $original,
            'translated' => $translated,
            'determine_locale' => determine_locale(),
            'user_locale' => get_user_locale(),
            'init_completed' => did_action( 'init' ),
            'current_hook' => current_filter(),
            'domain_loaded' => is_textdomain_loaded( 'gravity-presentation-profiles' ),
            'registry_has' => $GLOBALS['wp_textdomain_registry']->has( 'gravity-presentation-profiles' ),
            'registry_path' => $GLOBALS['wp_textdomain_registry']->get( 'gravity-presentation-profiles', determine_locale() ),
            'unloaded_marker' => isset( $GLOBALS['l10n_unloaded']['gravity-presentation-profiles'] ),
            'l10n_entry_class' => isset( $GLOBALS['l10n']['gravity-presentation-profiles'] ) ? get_class( $GLOBALS['l10n']['gravity-presentation-profiles'] ) : null,
            'target_mo_readable' => is_readable( WP_PLUGIN_DIR . '/gravity-presentation-profiles/languages/gravity-presentation-profiles-fa_IR.mo' ),
        );
        file_put_contents( $dir . '/gpp-wu21-locale-trace.jsonl', wp_json_encode( $event, JSON_UNESCAPED_UNICODE ) . "\n", FILE_APPEND | LOCK_EX );
    };
    add_filter(
        'gettext',
        static function ( $translated, $original, $domain ) use ( $gpp_wu21_locale_trace ) {
            if ( 'gravity-presentation-profiles' === $domain
                && in_array( $original, array( 'Declarative Profile Packages', 'Product Guide' ), true ) ) {
                $gpp_wu21_locale_trace( 'gettext', $original, $translated );
            }
            return $translated;
        },
        100,
        3
    );
    add_action(
        'admin_head',
        static function () use ( $gpp_wu21_locale_trace ) {
            $original = 'Declarative Profile Packages';
            $gpp_wu21_locale_trace( 'admin_head_probe', $original, __( $original, 'gravity-presentation-profiles' ) );
        },
        5
    );
}

// GPP18: an armed, single synthetic host-observation exception inside an actual
// authorized settings POST. This is a laboratory fault model, not an actual
// outage, no product state injection and no replacement of the GF API.
// Public host seam: https://docs.gravityforms.com/gform_form_post_get_meta/
add_filter( 'gform_form_post_get_meta', static function ( $form ) {
    if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! is_admin()
        || 'gf_settings' !== ( $_GET['page'] ?? '' )
        || 'gravity-presentation-profiles' !== ( $_GET['subview'] ?? '' )
        || ! isset( $_POST['gpp_binding_row_action'] )
        || ! in_array( wp_parse_url( home_url(), PHP_URL_HOST ), array( '127.0.0.1', 'localhost' ), true ) ) return $form;
    $fault = get_option( 'gpp18_wu21_host_fault', false );
    $manifest = get_option( 'gpp_wu21_fixture_manifest', false );
    if ( ! is_array( $fault ) || 0 !== $fault['hit'] || ! is_array( $manifest )
        || 'SYNTHETIC_NON_PII' !== ( $manifest['data_class'] ?? null )
        || ! is_array( get_option( 'gpp18_wu21_connected_host_backup', false ) )
        || (int) $fault['form_id'] !== (int) $manifest['forms'][0]['form_id']
        || (int) $fault['user_id'] !== (int) $manifest['operator']['id']
        || get_current_user_id() !== (int) $fault['user_id']
        || ! is_array( $form ) || (int) ( $form['id'] ?? 0 ) !== (int) $fault['form_id'] ) return $form;
    $inventory = false;
    $repair = false;
    $native_api = false;
    foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 32 ) as $frame ) {
        $class = $frame['class'] ?? '';
        $method = $frame['function'] ?? '';
        if ( 'GravityPresentationProfiles\\GravityForms\\GravityFormsFieldInventory' === $class && 'load' === $method ) $inventory = true;
        if ( 'GravityPresentationProfiles\\GravityForms\\BindingRepairService' === $class && $fault['action'] === $method ) $repair = true;
        if ( 'GFAPI' === $class && 'get_form' === $method ) $native_api = true;
    }
    if ( ! $inventory || ! $repair || ! $native_api ) return $form;
    $fault['hit'] = 1;
    if ( ! update_option( 'gpp18_wu21_host_fault', $fault, false ) ) throw new RuntimeException( 'GPP18 test fault witness could not be stored.' );
    throw new RuntimeException( 'GPP18_SYNTHETIC_HOST_READ_EXCEPTION' );
}, 999, 1 );
