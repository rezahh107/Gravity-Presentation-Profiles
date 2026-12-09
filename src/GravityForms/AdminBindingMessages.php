<?php

namespace GravityPresentationProfiles\GravityForms;

use GravityPresentationProfiles\Core\Lifecycle\LifecycleException;

/** Native gettext at the admin boundary; core reason codes/messages remain stable. */
final class AdminBindingMessages {
    public static function message( LifecycleException $exception ) {
        switch ( $exception->getMessage() ) {
            case 'Binding settings changed after this action was prepared. Refresh the page and try again.':
                return __( 'Binding settings changed after this action was prepared. Refresh the page and try again.', 'gravity-presentation-profiles' );
            case 'Entry Detail binding revision is invalid. Refresh and try again.':
                return __( 'Entry Detail binding revision is invalid. Refresh and try again.', 'gravity-presentation-profiles' );
            case 'The active EnvironmentBindingSet changed after this page loaded. Reload before saving mappings.':
                return __( 'The active EnvironmentBindingSet changed after this page loaded. Reload before saving mappings.', 'gravity-presentation-profiles' );
            case 'The active binding changed after this action was prepared. Refresh the page and try again.':
                return __( 'The active binding changed after this action was prepared. Refresh the page and try again.', 'gravity-presentation-profiles' );
            case 'The active binding changed after this settings view loaded; refresh before repairing.':
                return __( 'The active binding changed after this settings view loaded; refresh before repairing.', 'gravity-presentation-profiles' );
            case 'The active Entry Detail binding context changed after this page loaded. Reload before saving mappings.':
                return __( 'The active Entry Detail binding context changed after this page loaded. Reload before saving mappings.', 'gravity-presentation-profiles' );
            case 'Entry Detail mapping identity is incomplete. Refresh and try again.':
                return __( 'Entry Detail mapping identity is incomplete. Refresh and try again.', 'gravity-presentation-profiles' );
            case 'Entry Detail mapping context identity is invalid. Refresh and try again.':
                return __( 'Entry Detail mapping context identity is invalid. Refresh and try again.', 'gravity-presentation-profiles' );
            case 'Entry Detail mapping context token is invalid. Refresh and try again.':
                return __( 'Entry Detail mapping context token is invalid. Refresh and try again.', 'gravity-presentation-profiles' );
            case 'Entry Detail mapping context payload is missing. Refresh and try again.':
                return __( 'Entry Detail mapping context payload is missing. Refresh and try again.', 'gravity-presentation-profiles' );
            case 'The active Entry Detail profile changed after this page loaded. Reload before saving mappings.':
                return __( 'The active Entry Detail profile changed after this page loaded. Reload before saving mappings.', 'gravity-presentation-profiles' );
            case 'The bound Gravity Forms form no longer exists.':
                return __( 'The bound Gravity Forms form no longer exists.', 'gravity-presentation-profiles' );
            case 'The bound Gravity Forms field no longer exists.':
                return __( 'The bound Gravity Forms field no longer exists.', 'gravity-presentation-profiles' );
            default:
                return $exception->getMessage();
        }
    }
}
