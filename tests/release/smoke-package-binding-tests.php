<?php
declare(strict_types=1);
// Inert, filesystem-only fixtures for the binding writer. No WordPress,
// vendor code, network or real qualification is simulated or claimed.
$real=dirname(__DIR__,2);
$root=sys_get_temp_dir().'/gpp-smoke-binding-'.bin2hex(random_bytes(8));
mkdir($root,0700);
function put_json(string $path,array $value): void {
    $raw=json_encode($value,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n";
    if(file_put_contents($path,$raw)!==strlen($raw)) throw new RuntimeException('fixture write');
}
function need(bool $ok,string $why): void { if(!$ok) throw new RuntimeException($why); }
try {
    mkdir($root.'/tests/repro-evidence-lab',0700,true);
    mkdir($root.'/tests/fixtures/wu21-packages',0700,true);
    copy($real.'/tests/repro-evidence-lab/selected-package.php',$root.'/tests/repro-evidence-lab/selected-package.php');
    require_once $root.'/tests/repro-evidence-lab/selected-package.php';
    // Fixed independent expected identities, and deliberately different exploration.
    $packages=[];
    foreach(['gravityforms','gravityflow'] as $id){
        $packages[]=['id'=>$id,'filename'=>$id.'.zip','version'=>'1.2.3','classification'=>'INERT_TEST','size_bytes'=>4,'sha256'=>hash('sha256',$id==='gravityforms'?'aaaa':'bbbb'),'source'=>['kind'=>'repository']];
    }
    put_json($root.'/tests/fixtures/wu21-packages/baseline.json',['schema_version'=>'1.0.0','packages'=>$packages]);
    put_json($root.'/tests/repro-evidence-lab/lab-config.json',['package_profile'=>'baseline.json','exploration_profile'=>'must-not-read.json']);
    putenv('WU21_PACKAGE_INTENT=baseline');
    $zip=$root.'/inert-product.zip'; file_put_contents($zip,'inert product bytes');
    $sha=hash('sha256','inert product bytes');
    $envFields=['GITHUB_REPOSITORY','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','GITHUB_JOB','GITHUB_WORKFLOW_REF','GITHUB_ACTIONS'];
    foreach($envFields as $field) putenv($field);
    $make=static function(string $case) use($root,$sha): array {
        $dir=$root.'/'.$case; mkdir($dir); $raw=$dir.'/raw'; mkdir($raw);
        $runtime=['status'=>'PASS','scope'=>'SELECTED_HOST_IDENTITY_AFTER_ACTIVATION_BEFORE_FIXTURES','head'=>null,'source_commit_tree'=>null,'run'=>null,'package_intent'=>'baseline','source_context'=>'release-smoke','packages'=>[],'wordpress'=>'6.8.3','php'=>'8.2.36'];
        foreach(['gravityforms','gravityflow'] as $id){
            $receipt=gpp_package_selection($root,$id);
            $tree=['status'=>'PASS','plugin'=>$id,'archive_sha256'=>$receipt['package']['sha256'],'profile_sha256'=>$receipt['profile_sha256'],'scope'=>'ALL_REGULAR_FILES_AT_CAPTURE','file_count'=>1,'tree_sha256'=>str_repeat('a',64)];
            put_json($dir.'/'.$id.'-acquisition.json',$receipt);
            foreach(['install-tree','installed-tree'] as $kind) put_json($dir.'/'.$id.'-'.$kind.'.json',$tree);
            $runtime['packages'][$id]=gpp_package_expected_runtime($root,$id)+['installed_tree'=>$tree];
        }
        $identity=['zip_sha256'=>$sha,'installed_tree_matches_zip'=>true,'installed_plugin_dir_is_link'=>false];
        put_json($raw.'/artifact-identity.json',$identity);
        put_json($raw.'/behavioral-production-reachability.json',['artifact'=>$identity,'status'=>['behavioral_production_reachability'=>'PASS'],'host'=>['gravity_forms_version'=>'1.2.3','gravity_flow_version'=>'1.2.3','wordpress_version'=>'6.8.3']]);
        put_json($raw.'/connected-print-acceptance.json',['zip_sha256'=>$sha,'status'=>['authorized_native_print'=>'PASS']]);
        put_json($raw.'/connected-entry-acceptance.json',['zip_sha256'=>$sha,'verdict'=>'CONNECTED_ENTRY_DETAIL_PINNED_RUNTIME_PASS']);
        put_json($dir.'/selected-host-runtime.json',$runtime);
        return [$dir,$raw,$runtime];
    };
    $run=static function(string $dir,string $raw,string $expect,string $digest) use($real,$root,$zip): void {
        $args=[PHP_BINARY,$real.'/scripts/release/write-smoke-package-binding.php',$root,$zip,$digest,$dir,$raw];
        $out=[];$rc=0;exec(implode(' ',array_map('escapeshellarg',$args)).' 2>&1',$out,$rc);
        $text=implode("\n",$out);
        if($expect==='PASS'){
            need($rc===0&&str_contains($text,'GPP_RELEASE_SMOKE_PACKAGE_BINDING_PASS'),'positive: '.$text);
            $record=gpp_package_json($dir.'/smoke-package-binding.json');
            need($record['release_admission']==='NOT_EVALUATED'&&$record['zip_sha256']===$digest&&$record['head']===null&&$record['run']===null,'false release identity');
            need(count($record['evidence_sha256'])===11,'evidence inventory');
            foreach($record['evidence_sha256'] as $name=>$hash) need(hash_file('sha256',$dir.'/'.$name)===$hash,'hash mismatch');
        }else{
            need($rc!==0&&str_contains($text,$expect)&&!str_contains($text,'GPP_RELEASE_SMOKE_PACKAGE_BINDING_PASS'),'wrong rejection: '.$expect.' '.$text);
            if($expect!=='OUTPUT_ALREADY_EXISTS') need(!file_exists($dir.'/smoke-package-binding.json'),'false success output');
        }
    };
    [$dir,$raw]=$make('healthy'); $run($dir,$raw,'PASS',$sha);
    $before=hash_file('sha256',$dir.'/smoke-package-binding.json'); $run($dir,$raw,'OUTPUT_ALREADY_EXISTS',$sha);
    need(hash_file('sha256',$dir.'/smoke-package-binding.json')===$before,'clobbered prior record');
    foreach(['HOST_CAPTURE','RECEIPT:gravityflow','Runtime package evidence mismatch','TREE:gravityforms','RUN_IDENTITY','SOURCE_IDENTITY','RAW_REPORT_MISSING:connected-entry-acceptance','BEHAVIOR_HOST','ENTRY_RESULT','ZIP_IDENTITY'] as $index=>$reject){
        [$dir,$raw,$runtime]=$make('case-'.$index);
        switch($reject){
            case 'HOST_CAPTURE': $runtime['package_intent']='exploration'; break;
            case 'RECEIPT:gravityflow': $p=gpp_package_json($dir.'/gravityflow-acquisition.json'); $p['package']['sha256']=str_repeat('c',64); put_json($dir.'/gravityflow-acquisition.json',$p); break;
            case 'Runtime package evidence mismatch': $runtime['packages']['gravityflow']['zip_sha256']=str_repeat('d',64); break;
            case 'TREE:gravityforms': $runtime['packages']['gravityforms']['installed_tree']['tree_sha256']=str_repeat('e',64); break;
            case 'RUN_IDENTITY': $runtime['run']=['GITHUB_RUN_ATTEMPT'=>'2']; break;
            case 'SOURCE_IDENTITY': $runtime['head']=str_repeat('b',40); break;
            case 'RAW_REPORT_MISSING:connected-entry-acceptance': unlink($raw.'/connected-entry-acceptance.json'); break;
            case 'BEHAVIOR_HOST': $p=gpp_package_json($raw.'/behavioral-production-reachability.json'); $p['host']['gravity_flow_version']='1.2.4'; put_json($raw.'/behavioral-production-reachability.json',$p); break;
            case 'ENTRY_RESULT': $p=gpp_package_json($raw.'/connected-entry-acceptance.json'); $p['zip_sha256']=str_repeat('f',64); put_json($raw.'/connected-entry-acceptance.json',$p); break;
        }
        put_json($dir.'/selected-host-runtime.json',$runtime);
        $run($dir,$raw,$reject,$reject==='ZIP_IDENTITY'?str_repeat('0',64):$sha);
    }
    echo "GPP_SMOKE_PACKAGE_BINDING_CONTROLS_PASS positive=1 negative=11 native_runtime=false network=false release_admission=false\n";
} finally {
    $iter=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::CHILD_FIRST);
    foreach($iter as $entry){$entry->isDir()?rmdir($entry->getPathname()):unlink($entry->getPathname());}
    rmdir($root);
}
