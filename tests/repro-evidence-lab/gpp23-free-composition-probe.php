<?php
// Isolated composition discriminator only, not a GPP/Gravity integration PASS.
require_once ABSPATH . 'wp-admin/includes/plugin.php';
$check = static function ($condition, $why) { if (!$condition) throw new RuntimeException($why); };
$check(is_plugin_active('elementor/elementor.php'), 'Free plugin not active');
$check(!isset(get_plugins()['elementor-pro/elementor-pro.php']), 'Pro must be absent');
$check(get_option('stylesheet') === 'hello-elementor', 'Wrong theme');
$fixture = json_decode(file_get_contents(getenv('GPP_COMPOSITION_FIXTURE')), true, 512, JSON_THROW_ON_ERROR);
$export = $fixture['elementor_export'];
$token = $fixture['mount']['token'];
$check($fixture['mount']['widget_type'] === 'shortcode', 'Unexpected mount type');
$replace = static function ($v) use (&$replace, $token) {
    if (is_array($v)) return array_map($replace, $v);
    return is_string($v) ? str_replace($token, '[gpp_free_composition_probe]', $v) : $v;
};
$elements = $replace($export['content']);
$kit = (int) get_option('elementor_active_kit');
$check($kit > 0 && get_post($kit), 'Missing active kit');
update_post_meta($kit, '_elementor_page_settings', $fixture['site_settings']['active_kit_page_settings']);
$id = wp_insert_post(['post_type'=>'page','post_status'=>'publish','post_title'=>'Free composition probe','post_content'=>''], true);
$check(is_int($id) && $id > 0, 'Page creation failed');
$settings=$export['page_settings'];unset($settings['template']);
update_post_meta($id,'_wp_page_template',$export['page_settings']['template']);
update_post_meta($id,'_elementor_edit_mode','builder');
update_post_meta($id,'_elementor_template_type',$export['document_type']);
update_post_meta($id,'_elementor_version','4.3.1');
update_post_meta($id,'_elementor_page_settings',$settings);
update_post_meta($id,'_elementor_data',wp_slash(wp_json_encode($elements)));
$check(json_decode(get_post_meta($id,'_elementor_data',true),true)===$elements, 'Stored composition changed');
$check(get_page_template_slug($id)===$export['page_settings']['template'], 'Template not persisted');
$document=\Elementor\Plugin::$instance->documents->get($id);
$check($document && $document->is_built_with_elementor() && !empty($document->get_elements_data()), 'Native Elementor document not recognized');
$check(isset(\Elementor\Plugin::$instance->widgets_manager->get_widget_types()['shortcode']), 'Free shortcode widget missing');
echo wp_json_encode(['id'=>$id,'container'=>$elements[0]['id'],'widget'=>$elements[0]['elements'][0]['id'],'template'=>get_page_template_slug($id),'pro_present'=>false,'scope'=>'composition_only']) . PHP_EOL;
