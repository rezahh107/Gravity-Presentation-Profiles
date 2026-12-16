<?php
declare(strict_types=1);

$root = $argv[1] ?? 'tests/fixtures/wu21-packages';
$manifest_path = rtrim($root, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'manifest.json';

$fail = static function (string $message): never {
    fwrite(STDERR, "WU21_PACKAGE_FIXTURE_FAILURE: {$message}\n");
    exit(1);
};

if (! is_file($manifest_path)) {
    $fail('manifest.json is missing.');
}

try {
    $manifest = json_decode((string) file_get_contents($manifest_path), true, 512, JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    $fail('manifest.json is malformed: ' . $error->getMessage());
}

if (($manifest['schema_version'] ?? null) !== '1.0.0' || ! is_array($manifest['packages'] ?? null) || $manifest['packages'] === array()) {
    $fail('manifest contract is invalid.');
}

$required = array('gravityforms', 'gravityflow', 'elementor', 'elementor-pro');
// Identity verification is not authorization to execute a host package.
// The default is the shared Gravity Forms/Flow runtime. Static consumers must
// explicitly select identity-only; other runtime consumers name their inputs.
$mode = $argv[2] ?? '--runtime=gravityforms,gravityflow';
$runtime = array();
if ('--identity-only' !== $mode) {
    if (! str_starts_with($mode, '--runtime=')) {
        $fail('invalid verification mode.');
    }
    $runtime = explode(',', substr($mode, strlen('--runtime=')));
    if (array_diff($runtime, $required) || count(array_unique($runtime)) !== count($runtime)) {
        $fail('invalid runtime package selection.');
    }
}
if (count($argv) > 3) {
    $fail('unexpected verification argument.');
}
// Exact known altered inputs, not a version-based compatibility rule or an
// allowlist. A different digest does not establish publisher origin or rights.
$quarantined = array(
    '542f56ae0747f3661d1474996527298027db3fb8ed3e6469a6391aaabf61069b' => 'Gravity Forms: altered bootstrap',
    'ac0573b75831380417a21a455176e25eb746d718bbbd0bb70d6da6f48cba5404' => 'Gravity Flow: altered bootstrap',
    '98ce43da0f783c60403b250c367a75c0661c243a2bb2b725a2b5691177346967' => 'Gravity Flow: altered installation validation',
    '4745d1688b8533aed8d4bfadbfa03f5ab007bbdfc6cfe705a01a48fbdf82bbe0' => 'Elementor Pro: altered bootstrap',
);
$seen = array();
$blocked = array();
$verified_present = 0;
$quarantined_absent = 0;

foreach ($manifest['packages'] as $package) {
    if (! is_array($package)) {
        $fail('package entry is malformed.');
    }

    $id = $package['id'] ?? null;
    $filename = $package['filename'] ?? null;
    $version = $package['version'] ?? null;
    $classification = $package['classification'] ?? null;
    $size = $package['size_bytes'] ?? null;
    $sha = $package['sha256'] ?? null;

    if (! is_string($id) || '' === $id || isset($seen[$id]) ||
        ! is_string($version) || '' === $version ||
        ! is_string($classification) || '' === $classification ||
        ! is_string($filename) || basename($filename) !== $filename ||
        ! is_int($size) || $size <= 0 ||
        ! is_string($sha) || ! preg_match('/^[a-f0-9]{64}$/', $sha)) {
        $fail('package entry identity is invalid.');
    }

    $seen[$id] = true;
    $path = rtrim($root, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . $filename;
    // Retain historical identity in the manifest, not the disqualified bytes.
    // Only the exact known quarantined identities may be absent.
    if (isset($quarantined[$sha])) {
        if (file_exists($path) || is_link($path)) {
            $fail("quarantined package {$id} must be absent from active fixtures.");
        }
        ++$quarantined_absent;
        if (in_array($id, $runtime, true)) {
            $blocked[] = $id . ' (' . $quarantined[$sha] . ')';
        }
        continue;
    }
    if (! is_file($path)) {
        $fail("package {$id} is missing.");
    }
    if (filesize($path) !== $size) {
        $fail("package {$id} size mismatch.");
    }
    if (hash_file('sha256', $path) !== $sha) {
        $fail("package {$id} SHA-256 mismatch.");
    }
    ++$verified_present;
}

if (array_keys($seen) !== $required) {
    $fail('required package set/order mismatch.');
}

if ($blocked) {
    $fail('runtime quarantine: ' . implode('; ', $blocked));
}
$marker = $quarantined_absent ? 'WU21_PACKAGE_METADATA_PASS' : 'WU21_PACKAGE_FIXTURES_PASS';
echo $marker . ' packages=' . count($seen) .
    ' verified_present=' . $verified_present . ' quarantined_absent=' . $quarantined_absent .
    ' mode=' . ($runtime ? 'runtime-known-alteration-check' : 'identity-only') . PHP_EOL;
