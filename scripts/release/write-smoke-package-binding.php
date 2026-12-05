<?php
declare(strict_types=1);
// Bind already-executed smoke evidence. This is not a release admission verdict.
if ($argc !== 6) { fwrite(STDERR,"Usage: ROOT ZIP SHA256 SMOKE_EVIDENCE BEHAVIOR_EVIDENCE\n"); exit(2); }
[$script,$root,$zip,$expected,$dir,$behavior]=$argv;
require_once $root.'/tests/repro-evidence-lab/selected-package.php';
function smoke_binding_assert(bool $ok,string $why): void {
    if (!$ok) throw new RuntimeException('SMOKE_PACKAGE_BINDING_'.$why);
}
function smoke_binding_write(string $path,string $bytes): void {
    $fp=fopen($path,'xb');
    smoke_binding_assert(is_resource($fp),'OUTPUT_OPEN');
    $written=fwrite($fp,$bytes);
    $closed=fclose($fp);
    smoke_binding_assert($written===strlen($bytes)&&$closed&&file_get_contents($path)===$bytes,'OUTPUT_WRITE_READBACK');
}
try {
    smoke_binding_assert(getenv('WU21_PACKAGE_INTENT')==='baseline','INTENT');
    smoke_binding_assert(is_file($zip)&&preg_match('/^[a-f0-9]{64}$/D',$expected)===1&&hash_file('sha256',$zip)===$expected,'ZIP_IDENTITY');
    $runtime=gpp_package_json($dir.'/selected-host-runtime.json');
    smoke_binding_assert(($runtime['status']??null)==='PASS'&&($runtime['scope']??null)==='SELECTED_HOST_IDENTITY_AFTER_ACTIVATION_BEFORE_FIXTURES'&&($runtime['source_context']??null)==='release-smoke'&&($runtime['package_intent']??null)==='baseline','HOST_CAPTURE');
    smoke_binding_assert(array_keys($runtime['packages']??[])===['gravityforms','gravityflow'],'SUBSET');
    $head=null; $treeSha=null;
    if(file_exists($root.'/.git')){
        foreach(['HEAD','HEAD^{tree}'] as $ref){
            $out=[]; $rc=0;
            exec('git -C '.escapeshellarg($root).' rev-parse --verify '.escapeshellarg($ref),$out,$rc);
            smoke_binding_assert($rc===0&&count($out)===1&&preg_match('/^[0-9a-f]{40}$/D',$out[0])===1,'SOURCE_CHECKOUT');
            if($ref==='HEAD') $head=$out[0]; else $treeSha=$out[0];
        }
    }
    smoke_binding_assert(array_key_exists('head',$runtime)&&array_key_exists('source_commit_tree',$runtime)&&$runtime['head']===$head&&$runtime['source_commit_tree']===$treeSha,'SOURCE_IDENTITY');
    $run=$runtime['run']??null;
    $fields=['GITHUB_REPOSITORY','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','GITHUB_JOB','GITHUB_WORKFLOW_REF'];
    $observed=[];
    foreach($fields as $field){
        $value=getenv($field);
        if($value!==false&&$value!=='') $observed[$field]=$value;
    }
    smoke_binding_assert(($observed===[]&&$run===null&&getenv('GITHUB_ACTIONS')!=='true')||(count($observed)===5&&$run===$observed),'RUN_IDENTITY');
    // Never let an existing final result be overwritten or mistaken for this run.
    smoke_binding_assert(!file_exists($dir.'/smoke-package-binding.json')&&!is_link($dir.'/smoke-package-binding.json'),'OUTPUT_ALREADY_EXISTS');
    $hashes=[];
    foreach(['gravityforms','gravityflow'] as $id){
        $receipt=gpp_package_json($dir.'/'.$id.'-acquisition.json');
        smoke_binding_assert($receipt===gpp_package_selection($root,$id),'RECEIPT:'.$id);
        gpp_assert_package_runtime_report($root,$id,$runtime['packages'][$id]);
        $tree=gpp_package_json($dir.'/'.$id.'-installed-tree.json');
        smoke_binding_assert($tree===($runtime['packages'][$id]['installed_tree']??null)&&$tree===gpp_package_json($dir.'/'.$id.'-install-tree.json'),'TREE:'.$id);
        smoke_binding_assert(($tree['status']??null)==='PASS'&&($tree['plugin']??null)===$id&&($tree['archive_sha256']??null)===$receipt['package']['sha256']&&($tree['profile_sha256']??null)===$receipt['profile_sha256']&&($tree['scope']??null)==='ALL_REGULAR_FILES_AT_CAPTURE'&&is_int($tree['file_count']??null)&&$tree['file_count']>0&&preg_match('/^[a-f0-9]{64}$/D',$tree['tree_sha256']??'')===1,'TREE_IDENTITY:'.$id);
        foreach(['acquisition','install-tree','installed-tree'] as $kind){
            $name=$id.'-'.$kind.'.json';
            $hashes[$name]=hash_file('sha256',$dir.'/'.$name);
        }
    }
    $hashes['selected-host-runtime.json']=hash_file('sha256',$dir.'/selected-host-runtime.json');
    $raw=[];
    foreach(['artifact-identity','behavioral-production-reachability','connected-print-acceptance','connected-entry-acceptance'] as $name){
        $bytes=file_get_contents($behavior.'/'.$name.'.json');
        smoke_binding_assert(is_string($bytes)&&$bytes!=='','RAW_REPORT_MISSING:'.$name);
        $raw[$name]=json_decode($bytes,true,512,JSON_THROW_ON_ERROR);
        smoke_binding_assert(is_array($raw[$name]),'RAW_REPORT_SHAPE:'.$name);
        // Keep the original raw bytes next to their host witness, even if a
        // later smoke invocation recreates the legacy behavioral directory.
        smoke_binding_write($dir.'/'.$name.'.json',$bytes);
        $hashes[$name.'.json']=hash('sha256',$bytes);
    }
    $identity=$raw['artifact-identity'];
    smoke_binding_assert(($identity['zip_sha256']??null)===$expected&&($identity['installed_tree_matches_zip']??null)===true&&($identity['installed_plugin_dir_is_link']??null)===false,'INSTALLED_PRODUCT_IDENTITY');
    $behaviorReport=$raw['behavioral-production-reachability'];
    smoke_binding_assert(($behaviorReport['status']['behavioral_production_reachability']??null)==='PASS'&&($behaviorReport['artifact']??null)===$identity,'BEHAVIOR_RESULT');
    smoke_binding_assert(($behaviorReport['host']['gravity_forms_version']??null)===$runtime['packages']['gravityforms']['runtime_version']&&($behaviorReport['host']['gravity_flow_version']??null)===$runtime['packages']['gravityflow']['runtime_version']&&($behaviorReport['host']['wordpress_version']??null)===$runtime['wordpress'],'BEHAVIOR_HOST');
    smoke_binding_assert(($raw['connected-print-acceptance']['zip_sha256']??null)===$expected&&($raw['connected-print-acceptance']['status']['authorized_native_print']??null)==='PASS','PRINT_RESULT');
    smoke_binding_assert(($raw['connected-entry-acceptance']['zip_sha256']??null)===$expected&&($raw['connected-entry-acceptance']['verdict']??null)==='CONNECTED_ENTRY_DETAIL_PINNED_RUNTIME_PASS','ENTRY_RESULT');
    smoke_binding_assert(hash_file('sha256',$zip)===$expected,'ZIP_CHANGED_DURING_CAPTURE');
    $out=['schema_version'=>'1.0.0','status'=>'PASS','scope'=>'SMOKE_ONLY_NOT_SEVEN_RUN_QUALIFICATION','head'=>$head,'source_commit_tree'=>$treeSha,'run'=>$run,'zip_sha256'=>$expected,'package_intent'=>'baseline','packages'=>$runtime['packages'],'evidence_sha256'=>$hashes,'release_admission'=>'NOT_EVALUATED'];
    smoke_binding_write($dir.'/smoke-package-binding.json',json_encode($out,JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES)."\n");
    echo "GPP_RELEASE_SMOKE_PACKAGE_BINDING_PASS\n";
} catch(Throwable $e){ fwrite(STDERR,$e->getMessage().PHP_EOL); exit(1); }
