<?php
declare(strict_types=1);
require_once __DIR__ . '/../repro-evidence-lab/selected-package.php';

function check(bool $ok, string $message): void { if (!$ok) throw new RuntimeException($message); }
function reject(callable $fn, string $reason): void {
    try { $fn(); } catch (RuntimeException $e) { check(str_contains($e->getMessage(), $reason), 'Unexpected rejection: '.$e->getMessage()); return; }
    throw new RuntimeException('Expected rejection: '.$reason);
}
// Isolate synthetic controls from the enclosing workflow's selected intent.
putenv('WU21_PACKAGE_INTENT');
$root = sys_get_temp_dir().'/gpp-selected-package-'.bin2hex(random_bytes(8));
$fixtures = $root.'/tests/fixtures/wu21-packages';
$lab = $root.'/tests/repro-evidence-lab';
mkdir($fixtures,0700,true); mkdir($lab,0700,true);
try {
    $bytes = 'synthetic non-executable bytes';
    $p = ['id'=>'gravityflow','version'=>'3.1.2','filename'=>'selected different (1).zip','classification'=>'SYNTHETIC_TEST','size_bytes'=>strlen($bytes),'sha256'=>hash('sha256',$bytes),'source'=>['kind'=>'repository']];
    $profile = ['schema_version'=>'1.0.0','packages'=>[$p]];
    file_put_contents($lab.'/lab-config.json',json_encode(['package_profile'=>'alternate.json']));
    $write = static function(array $v) use ($fixtures): void { file_put_contents($fixtures.'/alternate.json',json_encode($v)); };
    $write($profile);
    // Keep a valid historical profile present: missing/null must not select it.
    $baseline = $profile;
    $baseline['packages'][0]['version'] = '3.1.0';
    file_put_contents($fixtures.'/manifest.json',json_encode($baseline));
    foreach ([[], ['package_profile'=>null]] as $invalidConfig) {
        file_put_contents($lab.'/lab-config.json',json_encode($invalidConfig));
        reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid selected package profile name');
        reject(fn()=>gpp_acquire_package($root,'gravityflow',$root.'/unintended.zip'),'Invalid selected package profile name');
        check(!file_exists($root.'/unintended.zip'),'Implicit baseline acquisition occurred');
    }
    file_put_contents($lab.'/lab-config.json',json_encode(['package_profile'=>'manifest.json']));
    check(gpp_package_selection($root,'gravityflow')['package']['version']==='3.1.0','Explicit baseline selection failed');
    file_put_contents($lab.'/lab-config.json',json_encode(['package_profile'=>'manifest.json','exploration_profile'=>'alternate.json']));
    putenv('WU21_PACKAGE_INTENT=exploration');
    check(gpp_package_selection($root,'gravityflow')['package']['version']==='3.1.2','Explicit exploration selection failed');
    foreach ([[], ['exploration_profile'=>null]] as $missing) {
        file_put_contents($lab.'/lab-config.json',json_encode(array_merge(['package_profile'=>'manifest.json'],$missing)));
        reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid selected package profile name');
    }
    putenv('WU21_PACKAGE_INTENT=baseline');
    check(gpp_package_selection($root,'gravityflow')['package']['version']==='3.1.0','Baseline must remain isolated from exploration');
    putenv('WU21_PACKAGE_INTENT=invalid');
    reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid explicit package intent');
    putenv('WU21_PACKAGE_INTENT');
    file_put_contents($lab.'/lab-config.json',json_encode(['package_profile'=>'alternate.json']));
    file_put_contents($fixtures.'/'.$p['filename'],$bytes);
    $dest = $root.'/selected.zip';
    $selected = gpp_acquire_package($root,'gravityflow',$dest);
    check(file_get_contents($dest)===$bytes,'Wrong acquired bytes');
    check($selected['profile']==='alternate.json' && $selected['package']['version']==='3.1.2','Wrong profile identity');
    $identity=gpp_package_runtime_identity($root,'gravityflow',$dest,'3.1.2',$selected);
    gpp_assert_package_runtime_report($root,'gravityflow',$identity);
    $badEvidence=$identity; $badEvidence['source']=['kind'=>'google_drive'];
    reject(fn()=>gpp_assert_package_runtime_report($root,'gravityflow',$badEvidence),'Runtime package evidence mismatch');
    check($identity['zip_sha256']===$p['sha256'] && $identity['profile_sha256']===$selected['profile_sha256'],'Wrong evidence identity');
    reject(fn()=>gpp_package_runtime_identity($root,'gravityflow',$dest,'3.1.0',$selected),'Installed package version mismatch');
    reject(fn()=>gpp_acquire_package($root,'gravityflow',$dest),'fresh destination');
    $stale = $selected; $stale['profile_sha256']=str_repeat('f',64);
    reject(fn()=>gpp_package_runtime_identity($root,'gravityflow',$dest,'3.1.2',$stale),'receipt does not match');
    $bad=$profile; $bad['packages'][0]['size_bytes']++; $write($bad);
    reject(fn()=>gpp_package_runtime_identity($root,'gravityflow',$dest,'3.1.2',$selected),'receipt does not match');
    $write($profile);
    unlink($dest);
    $bad=$profile; $bad['packages'][0]['sha256']=str_repeat('0',64); $write($bad);
    reject(fn()=>gpp_acquire_package($root,'gravityflow',$dest),'SHA-256 mismatch'); check(!file_exists($dest),'Rejected bytes published');
    $write($profile); unlink($fixtures.'/'.$p['filename']);
    reject(fn()=>gpp_acquire_package($root,'gravityflow',$dest),'unavailable'); check(!file_exists($dest),'Fallback occurred');
    $bad=$profile; $bad['packages'][0]['source']=['kind'=>'google_drive','file_id'=>'https://invalid.example','provenance'=>'test']; $write($bad);
    reject(fn()=>gpp_package_selection($root,'gravityflow'),'Drive source requires');
    $bad=$profile; $bad['packages'][]=$p; $write($bad);
    reject(fn()=>gpp_package_selection($root,'gravityflow'),'duplicate');
    unlink($fixtures.'/alternate.json');
    reject(fn()=>gpp_package_selection($root,'gravityflow'),'profile missing');
    // Historical fixture verification must only require bytes consumed by this stage.
    $historical = [];
    foreach (['gravityforms','gravityflow','elementor','elementor-pro'] as $id) {
        $historical[] = array_replace($p, ['id'=>$id,'filename'=>$id.'.zip']);
        if (str_starts_with($id,'elementor')) file_put_contents($fixtures.'/'.$id.'.zip',$bytes);
    }
    file_put_contents($fixtures.'/manifest.json',json_encode(['schema_version'=>'1.0.0','packages'=>$historical]));
    $verify = static function(array $ids, bool $pass, string $reason) use ($fixtures): void {
        $args = array_merge([PHP_BINARY,__DIR__.'/../repro-evidence-lab/verify-wu21-package-fixtures.php',$fixtures],$ids);
        $out=[]; $status=0;
        exec(implode(' ',array_map('escapeshellarg',$args)).' 2>&1',$out,$status);
        check(($status===0)===$pass && str_contains(implode("\n",$out),$reason),'Unexpected fixture verification result: '.implode("\n",$out));
    };
    $verify(['elementor','elementor-pro'],true,'verified_ids=elementor,elementor-pro');
    $verify([],false,'package gravityforms is missing');
    $verify(['elementor','unknown'],false,'requested fixture package set is invalid');
    $verify(['elementor','elementor'],false,'requested fixture package set is invalid');
    file_put_contents($fixtures.'/elementor.zip',str_repeat('x',strlen($bytes)));
    $verify(['elementor'],false,'SHA-256 mismatch');
    file_put_contents($fixtures.'/elementor.zip',$bytes);
    unlink($fixtures.'/elementor-pro.zip');
    $verify(['elementor','elementor-pro'],false,'package elementor-pro is missing');
    foreach (['gravityforms','gravityflow','elementor-pro'] as $id) file_put_contents($fixtures.'/'.$id.'.zip',$bytes);
    $verify([],true,'packages=4');
} finally {
    $it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::CHILD_FIRST);
    foreach($it as $f){$f->isDir()?rmdir($f->getPathname()):unlink($f->getPathname());}
    rmdir($root);
}
// Extend the existing fail-hard acquisition gate with consumed-package controls.
$exit = 0;
passthru(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__DIR__.'/selected-package-consumption-falsification.php'), $exit);
check($exit===0, 'Selected package consumption controls failed');
echo "GPP_SELECTED_PACKAGE_CONTROLS_PASS synthetic_bytes_only=true real_drive=false runtime=false\n";
