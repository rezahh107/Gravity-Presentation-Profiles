<?php
/** Selected host identity at the pre-fixture boundary; not a compatibility result. */
if (!defined('ABSPATH')) { exit(1); }
$root=getenv('GPP_SELECTED_CONSUMER_ROOT');
$dir=getenv('GPP_SELECTED_CONSUMER_ARTIFACTS');
$pkgdir=getenv('GPP_SELECTED_CONSUMER_PACKAGES');
$ids=getenv('GPP_SELECTED_CONSUMER_IDS');
$head=getenv('GPP_SELECTED_CONSUMER_HEAD');
$check=static function($ok,string $why): void { if(!$ok)throw new RuntimeException('SELECTED_CONSUMER_'.$why); };
$check(is_string($root)&&is_dir($root)&&is_string($dir)&&is_dir($dir)&&is_string($pkgdir)&&is_dir($pkgdir),'DIRECTORIES');
$check(in_array($ids,['gravityforms','gravityforms gravityflow'],true),'PACKAGE_SET');
$context=getenv('GPP_SELECTED_CONSUMER_CONTEXT') ?: 'qualification';
$check(in_array($context,['qualification','release-smoke'],true),'CONTEXT');
$check(is_string($head)&&(preg_match('/^[0-9a-f]{40}$/D',$head)||($context==='release-smoke'&&$head==='')),'HEAD');
$check($context!=='release-smoke'||($ids==='gravityforms gravityflow'&&getenv('WU21_PACKAGE_INTENT')==='baseline'),'RELEASE_BASELINE_SUBSET');
$check(in_array(getenv('WU21_PACKAGE_INTENT'),['baseline','exploration'],true),'INTENT');
require_once $root.'/tests/repro-evidence-lab/selected-package.php';
require_once ABSPATH.'wp-admin/includes/plugin.php';
$packages=[];
foreach(explode(' ',$ids) as $id){
    $check(is_plugin_active($id.'/'.$id.'.php'),'PLUGIN_NOT_ACTIVE:'.$id);
    if($id==='gravityforms'){
        $check(class_exists('GFForms')&&class_exists('GFAPI'),'GF_CLASSES');
        $version=GFForms::$version;
        $classes=['GFForms'=>'gravityforms/gravityforms.php','GFAPI'=>'gravityforms/includes/api.php'];
    }else{
        $check(defined('GRAVITY_FLOW_VERSION')&&class_exists('Gravity_Flow_API'),'FLOW_CLASSES');
        $version=GRAVITY_FLOW_VERSION;
        $classes=['Gravity_Flow_API'=>'gravityflow/includes/class-api.php'];
    }
    foreach($classes as $class=>$relative){
        $expected=realpath(WP_PLUGIN_DIR.'/'.$relative);
        $check($expected!==false&&realpath((new ReflectionClass($class))->getFileName())===$expected,'CLASS_ORIGIN:'.$class);
    }
    $header=get_file_data(WP_PLUGIN_DIR.'/'.$id.'/'.$id.'.php',['version'=>'Version']);
    $check(is_string($version)&&$header['version']===$version,'HEADER_RUNTIME_VERSION:'.$id);
    $receipt=gpp_package_json($dir.'/'.$id.'-acquisition.json');
    $identity=gpp_package_runtime_identity($root,$id,$pkgdir.'/'.$id.'.zip',$version,$receipt);
    $tree=gpp_package_json($dir.'/'.$id.'-installed-tree.json');
    $check($tree===gpp_package_json($dir.'/'.$id.'-install-tree.json'),'INSTALL_TREE_CHANGED:'.$id);
    $check(($tree['status']??null)==='PASS'&&($tree['plugin']??null)===$id&&($tree['archive_sha256']??null)===$identity['zip_sha256']&&($tree['profile_sha256']??null)===$identity['profile_sha256']&&($tree['scope']??null)==='ALL_REGULAR_FILES_AT_CAPTURE'&&is_int($tree['file_count']??null)&&$tree['file_count']>0&&preg_match('/^[a-f0-9]{64}$/D',$tree['tree_sha256']??''),'TREE_IDENTITY:'.$id);
    $identity['installed_tree']=$tree;
    $packages[$id]=$identity;
}
$run=[];
foreach(['GITHUB_REPOSITORY','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','GITHUB_JOB','GITHUB_WORKFLOW_REF'] as $name){
    $value=getenv($name);
    if($context==='release-smoke'&&getenv('GITHUB_ACTIONS')!=='true'&&($value===false||$value==='')){ continue; }
    $check(is_string($value)&&$value!=='','RUN_IDENTITY:'.$name);
    $run[$name]=$value;
}
$check(count($run)===5||($context==='release-smoke'&&count($run)===0),'COMPLETE_RUN_IDENTITY');
$record=['status'=>'PASS','scope'=>'SELECTED_HOST_IDENTITY_AFTER_ACTIVATION_BEFORE_FIXTURES','head'=>$head===''?null:$head,'run'=>$run===[]?null:$run,'package_intent'=>gpp_package_intent(),'packages'=>$packages,'wordpress'=>get_bloginfo('version'),'php'=>PHP_VERSION];
if($context==='release-smoke'){
    $tree=getenv('GPP_SELECTED_CONSUMER_TREE');
    $check(is_string($tree)&&($head===''?$tree==='':preg_match('/^[0-9a-f]{40}$/D',$tree)===1),'SOURCE_COMMIT_TREE');
    $record['source_context']='release-smoke';
    $record['source_commit_tree']=$tree===''?null:$tree;
}
$bytes=json_encode($record,JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES)."\n";
$path=$dir.'/selected-host-runtime.json';
$fp=fopen($path,'xb');
$check(is_resource($fp),'OUTPUT_OPEN');
$written=fwrite($fp,$bytes);
$closed=fclose($fp);
$check($written===strlen($bytes)&&$closed&&file_get_contents($path)===$bytes,'OUTPUT_WRITE_READBACK');
echo "SELECTED_CONSUMER_RUNTIME_IDENTITY_PASS\n";
