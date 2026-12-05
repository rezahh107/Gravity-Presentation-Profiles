<?php
declare(strict_types=1);

// Qualification-only package selection. No vendor code is loaded here.
function gpp_package_json(string $path): array {
    $raw = file_get_contents($path);
    if ($raw === false) { throw new RuntimeException('Cannot read package input.'); }
    $data = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($data)) { throw new RuntimeException('Invalid package input.'); }
    return $data;
}

function gpp_package_intent(): string {
    $intent = getenv('WU21_PACKAGE_INTENT');
    if ($intent === false) { return 'baseline'; } // Local historical callers.
    if (!in_array($intent, ['baseline', 'exploration'], true)) {
        throw new RuntimeException('Invalid explicit package intent.');
    }
    return $intent;
}

function gpp_package_selection(string $root, string $id): array {
    $config = gpp_package_json($root . '/tests/repro-evidence-lab/lab-config.json');
    // Baseline must be an explicit selection too; never infer it from missing input.
    $key = gpp_package_intent() === 'exploration' ? 'exploration_profile' : 'package_profile';
    $profile = $config[$key] ?? null;
    if (!is_string($profile) || !preg_match('/\A[A-Za-z0-9][A-Za-z0-9._-]*\.json\z/D', $profile)) {
        throw new RuntimeException('Invalid selected package profile name.');
    }
    $dir = $root . '/tests/fixtures/wu21-packages';
    $path = $dir . '/' . $profile;
    if (!is_file($path) || is_link($path)) { throw new RuntimeException('Selected package profile missing or invalid.'); }
    $raw = file_get_contents($path);
    if ($raw === false) { throw new RuntimeException('Cannot read selected profile.'); }
    $data = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    if (($data['schema_version'] ?? null) !== '1.0.0' || !is_array($data['packages'] ?? null)) {
        throw new RuntimeException('Invalid selected package profile contract.');
    }
    // Validate the shared index first: ambiguous/malformed IDs cannot select any package.
    $seen = [];
    foreach ($data['packages'] as $p) {
        if (!is_array($p) || !is_string($p['id'] ?? null) || !preg_match('/\A[a-z0-9-]+\z/D', $p['id']) || isset($seen[$p['id']])) {
            throw new RuntimeException('Invalid or duplicate selected package identity.');
        }
        $seen[$p['id']] = $p;
    }
    if (!isset($seen[$id])) { throw new RuntimeException('Selected package ID missing.'); }
    // Validate the selected package's consumption contract, not unrelated package metadata.
    // The full profile digest still binds every entry to the selection receipt.
    $p = $seen[$id];
    if (!is_string($p['filename'] ?? null) ||
        !is_string($p['version'] ?? null) || !preg_match('/\A[A-Za-z0-9][A-Za-z0-9.+_-]*\z/D', $p['version']) ||
        !is_string($p['classification'] ?? null) || trim($p['classification']) === '' ||
        !is_int($p['size_bytes'] ?? null) || $p['size_bytes'] <= 0 ||
        !is_string($p['sha256'] ?? null) || !preg_match('/\A[a-f0-9]{64}\z/D', $p['sha256'])) {
        throw new RuntimeException('Invalid or duplicate selected package identity.');
    }
    // Only the unchanged historical baseline may omit the source field.
    $source = $p['source'] ?? ($profile === 'manifest.json' ? ['kind'=>'repository'] : null);
    if (!is_array($source) || !in_array($source['kind'] ?? null, ['repository','google_drive'], true)) {
        throw new RuntimeException('Invalid explicit package source.');
    }
    if ($source['kind'] === 'google_drive') {
        // Drive uses the explicit file ID and a fixed fresh destination, never the display filename.
        // Admit ordinary Unicode, spaces, brackets and case-insensitive ZIP extensions, not paths or controls.
        if (!preg_match('~\A[^\p{Cc}/\\\\:]+\.zip\z~iuD', $p['filename'])) {
            throw new RuntimeException('Invalid selected Drive package filename.');
        }
        if (!is_string($source['file_id'] ?? null) || !preg_match('/\A[A-Za-z0-9_-]+\z/D', $source['file_id']) ||
            !is_string($source['provenance'] ?? null) || trim($source['provenance']) === '') {
            throw new RuntimeException('Drive source requires a file ID and provenance.');
        }
        $source = ['kind'=>'google_drive','file_id'=>$source['file_id'],'provenance'=>$source['provenance']];
    } else {
        // Repository names are actually used as local paths; retain their existing narrow contract.
        if (!preg_match('/\A[A-Za-z0-9][A-Za-z0-9._() -]*\.zip\z/D', $p['filename'])) {
            throw new RuntimeException('Invalid selected repository package filename.');
        }
        $source = ['kind'=>'repository'];
    }
    $p['source'] = $source;
    return ['profile'=>$profile,'profile_sha256'=>hash('sha256',$raw),'package'=>$p];
}

function gpp_verify_package_bytes(string $path, array $p): void {
    clearstatcache(true, $path);
    if (!is_file($path) || is_link($path)) { throw new RuntimeException('Selected package unavailable.'); }
    if (filesize($path) !== $p['size_bytes']) { throw new RuntimeException('Selected package size mismatch.'); }
    if (hash_file('sha256', $path) !== $p['sha256']) { throw new RuntimeException('Selected package SHA-256 mismatch.'); }
}

function gpp_acquire_package(string $root, string $id, string $dest): array {
    $selection = gpp_package_selection($root, $id);
    $p = $selection['package'];
    if (file_exists($dest) || is_link($dest) || !is_dir(dirname($dest))) {
        throw new RuntimeException('Acquisition requires a fresh destination in an existing disposable directory.');
    }
    $tmp = tempnam(dirname($dest), '.gpp-package-');
    if ($tmp === false) { throw new RuntimeException('Cannot stage selected package.'); }
    try {
        if ($p['source']['kind'] === 'repository') {
            $src = $root . '/tests/fixtures/wu21-packages/' . $p['filename'];
            gpp_verify_package_bytes($src, $p);
            if (!copy($src, $tmp)) { throw new RuntimeException('Repository package copy failed.'); }
        } else {
            // Fixed HTTPS endpoint, explicit selected file ID, no arbitrary URL or fallback.
            // A private/unavailable file or unexpected response fails at this boundary.
            $url = 'https://drive.usercontent.google.com/download?id=' . rawurlencode($p['source']['file_id']) . '&export=download&confirm=t';
            $command = ['curl','--disable','--fail','--silent','--show-error','--proto','=https','--connect-timeout','15','--max-time','180','--max-filesize',(string)$p['size_bytes'],'--output',$tmp,$url];
            $proc = proc_open($command, [0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']], $pipes);
            if (!is_resource($proc)) { throw new RuntimeException('Cannot start Drive acquisition.'); }
            $status = proc_close($proc);
            if ($status !== 0) { throw new RuntimeException('Selected Drive acquisition failed (curl exit ' . $status . ').'); }
        }
        gpp_verify_package_bytes($tmp, $p);
        if (!rename($tmp, $dest)) { throw new RuntimeException('Cannot publish verified package to disposable destination.'); }
        return $selection;
    } finally {
        if (is_file($tmp)) { unlink($tmp); }
    }
}

function gpp_package_runtime_identity(string $root, string $id, string $zip, string $observedVersion, array $receipt): array {
    $selected = gpp_package_selection($root, $id);
    if ($receipt !== $selected) { throw new RuntimeException('Acquisition receipt does not match selected profile.'); }
    $p = $selected['package'];
    gpp_verify_package_bytes($zip, $p);
    if ($observedVersion !== $p['version']) { throw new RuntimeException('Installed package version mismatch.'); }
    return ['runtime_version'=>$observedVersion,'zip_sha256'=>hash_file('sha256',$zip),'zip_size_bytes'=>filesize($zip),
        'profile'=>$selected['profile'],'profile_sha256'=>$selected['profile_sha256'],'source'=>$p['source']];
}

function gpp_package_expected_runtime(string $root, string $id): array {
    $selected = gpp_package_selection($root,$id);
    $p = $selected['package'];
    return ['runtime_version'=>$p['version'],'zip_sha256'=>$p['sha256'],'zip_size_bytes'=>$p['size_bytes'],
        'profile'=>$selected['profile'],'profile_sha256'=>$selected['profile_sha256'],'source'=>$p['source']];
}

function gpp_assert_package_runtime_report(string $root, string $id, array $report): void {
    foreach (gpp_package_expected_runtime($root,$id) as $key=>$expected) {
        if (($report[$key] ?? null) !== $expected) { throw new RuntimeException('Runtime package evidence mismatch: ' . $id . '/' . $key); }
    }
}

function gpp_effective_lab_config(string $root, array $config): array {
    foreach (['gravity_forms'=>'gravityforms','gravity_flow'=>'gravityflow'] as $key=>$id) {
        $selected = gpp_package_selection($root,$id);
        $p = $selected['package'];
        $config['plugins'][$key] = ['version'=>$p['version'],'file_name'=>$p['filename'],'size_bytes'=>$p['size_bytes'],
            'sha256'=>$p['sha256'],'acquisition'=>$p['source']['kind']==='repository'?'REPOSITORY_TRACKED_FIXTURE':'GOOGLE_DRIVE_PUBLIC_LINK_BY_FILE_ID',
            'manifest_path'=>'tests/fixtures/wu21-packages/'.$selected['profile'],'manifest_id'=>$id];
    }
    return $config;
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    try {
        if ($argc !== 5 || !in_array($argv[1], ['acquire','version'], true)) { throw new RuntimeException('Usage: selected-package.php acquire|version ROOT ID DEST (version ignores DEST)'); }
        if ($argv[1] === 'version') { echo gpp_package_selection($argv[2],$argv[3])['package']['version'], PHP_EOL; }
        else { echo json_encode(gpp_acquire_package($argv[2],$argv[3],$argv[4]), JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES), PHP_EOL; }
    } catch (Throwable $e) { fwrite(STDERR, 'GPP_PACKAGE_SELECTION_FAILURE: ' . $e->getMessage() . PHP_EOL); exit(1); }
}
