<?php
/** Actual selected P1-C host/installed product witness, never a release result. */
if (!defined('ABSPATH')) { exit(1); }
$root=getenv('GITHUB_WORKSPACE'); $dir=getenv('WU21_ARTIFACT_DIR'); $pkgdir=getenv('WU21_PACKAGE_DIR');
$check=static function($ok,string $why): void { if(!$ok)throw new RuntimeException('P1C_SELECTED_HOST_'.$why); };
$check($dir==='/tmp/p1c-artifacts' && $pkgdir==='/tmp/p1c-packages' && getenv('WU21_PACKAGE_INTENT')==='exploration','BOUNDARY');
require_once $root.'/tests/repro-evidence-lab/selected-package.php';
require_once ABSPATH.'wp-admin/includes/plugin.php';
$source=gpp_package_json($dir.'/p1c-exploration-source.json');
$check($source['lab_head']===getenv('GPP_WU21_REPOSITORY_SHA') && $source['product_head']===getenv('P1C_PRODUCT_HEAD') && $source['product_tree']===getenv('P1C_PRODUCT_TREE') && $source['run_id']===getenv('GITHUB_RUN_ID') && $source['run_attempt']===getenv('GITHUB_RUN_ATTEMPT'),'SOURCE_IDENTITY');
$check(class_exists('GFForms')&&class_exists('GFAPI')&&defined('GRAVITY_FLOW_VERSION'),'NATIVE_CLASSES');
$versions=['gravityforms'=>GFForms::$version,'gravityflow'=>GRAVITY_FLOW_VERSION];
$packages=[];
foreach($versions as $id=>$version){
    $check(is_plugin_active($id.'/'.$id.'.php'),'PLUGIN_NOT_ACTIVE');
    $receipt=gpp_package_json($dir.'/'.$id.'-acquisition.json');
    $identity=gpp_package_runtime_identity($root,$id,$pkgdir.'/'.$id.'.zip',$version,$receipt);
    $tree=gpp_package_json($dir.'/'.$id.'-installed-tree.json');
    $check(($tree['status']??null)==='PASS' && ($tree['plugin']??null)===$id && ($tree['archive_sha256']??null)===$identity['zip_sha256'] && ($tree['profile_sha256']??null)===$identity['profile_sha256'] && ($tree['scope']??null)==='ALL_REGULAR_FILES_AT_CAPTURE' && is_int($tree['file_count']??null) && $tree['file_count']>0 && preg_match('/^[a-f0-9]{64}$/D',$tree['tree_sha256']??''),'TREE_IDENTITY');
    $identity['installed_tree']=$tree; $packages[$id]=$identity;
}
foreach(['GFForms'=>'gravityforms/gravityforms.php','GFAPI'=>'gravityforms/includes/api.php','Gravity_Flow_API'=>'gravityflow/includes/class-api.php',\GravityPresentationProfiles\SRWF\GravityFlow\Inbox2Shortcode::class=>'gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php'] as $class=>$relative){
    $check(class_exists($class)&&realpath((new ReflectionClass($class))->getFileName())===realpath(WP_PLUGIN_DIR.'/'.$relative),'CLASS_ORIGIN');
}
$class_file=(new ReflectionClass(\GravityPresentationProfiles\SRWF\GravityFlow\Inbox2Shortcode::class))->getFileName();
$check(!is_link(WP_PLUGIN_DIR.'/gravity-presentation-profiles')&&is_plugin_active('gravity-presentation-profiles/gravity-presentation-profiles.php')&&hash_file('sha256',$class_file)===$source['product_class_sha256']&&$source['product_class_sha256']===getenv('P1C_PRODUCT_CLASS_SHA256'),'PRODUCT_BYTES');
$gpp=get_file_data(GPP_PLUGIN_FILE,['version'=>'Version']);
$addon=\GravityPresentationProfiles\GravityForms\AddOn::get_instance();
$property=new ReflectionProperty($addon,'_version');
$check($gpp['version']===getenv('P1C_EXPECTED_GPP_VERSION')&&$property->getValue($addon)===$gpp['version'],'PRODUCT_VERSION');
$witness=['status'=>'PASS','scope'=>'ACTUAL_P1C_SELECTED_HOST_AND_INSTALLED_PRODUCT_AT_CAPTURE','source'=>$source,'packages'=>$packages,'wordpress'=>get_bloginfo('version'),'php'=>PHP_VERSION,'gpp_version'=>$gpp['version'],'workflow'=>['path'=>'.github/workflows/p1c-atomic-qualification.yml','sha256'=>hash_file('sha256',$root.'/.github/workflows/p1c-atomic-qualification.yml'),'run_id'=>getenv('GITHUB_RUN_ID'),'attempt'=>getenv('GITHUB_RUN_ATTEMPT'),'job'=>getenv('GITHUB_JOB')]];
$bytes=json_encode($witness,JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES)."\n";
$file=$dir.'/p1c-selected-host-runtime.json';
$fp=fopen($file,'xb');$check($fp&&fwrite($fp,$bytes)===strlen($bytes)&&fclose($fp)&&file_get_contents($file)===$bytes,'WRITE_READBACK');
echo "P1C_SELECTED_HOST_RUNTIME_IDENTITY_PASS\n";
