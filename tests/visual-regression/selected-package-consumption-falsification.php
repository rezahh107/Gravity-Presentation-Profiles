<?php
declare(strict_types=1);
// No network, third-party code or credentials. Test the actual selected-package helper.
require_once __DIR__.'/../repro-evidence-lab/selected-package.php';
function check(bool $ok, string $reason): void { if (!$ok) throw new RuntimeException($reason); }
function reject(callable $fn, string $reason): void {
    try { $fn(); } catch (RuntimeException $e) { check(str_contains($e->getMessage(), $reason), 'Unexpected rejection: '.$e->getMessage()); return; }
    throw new RuntimeException('Expected rejection: '.$reason);
}
putenv('WU21_PACKAGE_INTENT');
$root=sys_get_temp_dir().'/gpp-consumed-'.bin2hex(random_bytes(8));
$fixtures=$root.'/tests/fixtures/wu21-packages'; $lab=$root.'/tests/repro-evidence-lab';
mkdir($fixtures,0700,true); mkdir($lab,0700,true);
try {
    $bytes='synthetic bytes, not a plugin';
    $pkg=['id'=>'gravityflow','version'=>'3.1.2','filename'=>'selected.zip','classification'=>'SYNTHETIC_TEST','size_bytes'=>strlen($bytes),'sha256'=>hash('sha256',$bytes),'source'=>['kind'=>'repository']];
    $write=static function(array $packages) use ($fixtures,$lab): string {
        $raw=json_encode(['schema_version'=>'1.0.0','packages'=>$packages],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
        file_put_contents($fixtures.'/selected.json',$raw);
        file_put_contents($lab.'/lab-config.json',json_encode(['package_profile'=>'selected.json']));
        return hash('sha256',$raw);
    };
    $drive=array_replace($pkg,['source'=>['kind'=>'google_drive','file_id'=>'synthetic-id','provenance'=>'Synthetic control; no retrieval']]);
    foreach (['گرویتی فلو [نسخه ۳].ZIP','Flow [3.1.2].Zip','gravity-flow (1).zip'] as $name) {
        $selected=array_replace($drive,['filename'=>$name]); $sha=$write([$selected]);
        $actual=gpp_package_selection($root,'gravityflow');
        check($actual['package']===$selected && $actual['profile_sha256']===$sha,'Drive selection changed filename or identity');
        echo 'PASS ordinary Drive filename: '.$name.PHP_EOL;
    }
    foreach (['../a.zip','a/b.zip','a\\b.zip','C:a.zip',"a\n.zip","a\x00.zip",'a.tar'] as $name) {
        $write([array_replace($drive,['filename'=>$name])]);
        reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid selected Drive package filename');
    }
    echo "PASS reject path/control/non-ZIP names\n";
    $invalid=['id'=>'elementor','filename'=>'bad path/unused.zip'];
    $sha=$write([$pkg,$invalid]);
    $selected=gpp_package_selection($root,'gravityflow');
    check($selected['profile_sha256']===$sha && $selected['package']===$pkg,'Unconsumed metadata changed selected identity');
    reject(fn()=>gpp_package_selection($root,'elementor'),'Invalid or duplicate selected package identity');
    echo "PASS unrelated metadata not consumed, invalid selected package rejected\n";
    $write([$pkg,$invalid,$invalid]); reject(fn()=>gpp_package_selection($root,'gravityflow'),'duplicate');
    $write([$pkg,['filename'=>'x.zip']]); reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid or duplicate');
    echo "PASS reject ambiguous/malformed profile index\n";
    $write([array_replace($pkg,['filename'=>'../a.zip'])]); reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid selected repository package filename');
    $write([array_replace($pkg,['filename'=>'گرویتی.ZIP'])]); reject(fn()=>gpp_package_selection($root,'gravityflow'),'Invalid selected repository package filename');
    echo "PASS existing local repository filename boundary preserved\n";
    // Real acquisition with exact selected bytes, unconsumed entry has no archive.
    $write([$pkg,$invalid]); file_put_contents($fixtures.'/'.$pkg['filename'],$bytes);
    $dest=$root.'/output.zip'; $receipt=gpp_acquire_package($root,'gravityflow',$dest);
    $receiptPath=$root.'/receipt.json'; $receiptBytes=json_encode($receipt,JSON_THROW_ON_ERROR); file_put_contents($receiptPath,$receiptBytes);
    reject(fn()=>gpp_acquire_package($root,'gravityflow',$dest),'fresh destination');
    check(file_get_contents($dest)===$bytes && file_get_contents($receiptPath)===$receiptBytes,'Existing acquired package/receipt changed');
    $oldIdentity=gpp_package_runtime_identity($root,'gravityflow',$dest,'3.1.2',$receipt);
    $write([$pkg,['id'=>'elementor','filename'=>'different-unused.zip']]);
    reject(fn()=>gpp_package_runtime_identity($root,'gravityflow',$dest,'3.1.2',$receipt),'receipt does not match');
    reject(fn()=>gpp_assert_package_runtime_report($root,'gravityflow',$oldIdentity),'Runtime package evidence mismatch');
    echo "PASS real local acquisition, preserved existing bytes, full profile digest still enforced\n";
    $write([$pkg,$invalid]); file_put_contents($fixtures.'/'.$pkg['filename'],str_repeat('x',strlen($bytes)));
    reject(fn()=>gpp_acquire_package($root,'gravityflow',$root.'/bad.zip'),'SHA-256 mismatch');
    check(!file_exists($root.'/bad.zip'),'Corrupt acquisition published');
    check(file_get_contents($dest)===$bytes && file_get_contents($receiptPath)===$receiptBytes,'Valid prior acquisition changed');
    echo "PASS same-size corrupted bytes rejected; prior successful artifact preserved\n";
} finally {
    $it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::CHILD_FIRST);
    foreach($it as $file){$file->isDir()?rmdir($file->getPathname()):unlink($file->getPathname());}
    rmdir($root);
}
