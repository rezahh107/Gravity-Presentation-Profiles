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

if (($manifest['schema_version'] ?? null) !== '1.0.0') {
    $fail('manifest contract is invalid.');
}

$required = array('gravityforms', 'gravityflow', 'elementor', 'elementor-pro');
// Identity verification is not authorization to execute a host package.
// The default is the shared Gravity Forms/Flow runtime. Static consumers must
// explicitly select identity-only; other runtime consumers name their inputs.
$mode = $argv[2] ?? '--runtime=gravityforms,gravityflow';
$runtime = array();
$selected_mode = str_starts_with($mode, '--selected-runtime=');
if ($selected_mode) {
    $selected_ids = explode(',', substr($mode, strlen('--selected-runtime=')));
    if (count($argv) !== 4 || array_diff($selected_ids, $required) || count(array_unique($selected_ids)) !== count($selected_ids)) {
        $fail('invalid explicit selected runtime request.');
    }
} elseif ('--identity-only' !== $mode) {
    if (! str_starts_with($mode, '--runtime=')) {
        $fail('invalid verification mode.');
    }
    $runtime = explode(',', substr($mode, strlen('--runtime=')));
    if (array_diff($runtime, $required) || count(array_unique($runtime)) !== count($runtime)) {
        $fail('invalid runtime package selection.');
    }
}
if (!$selected_mode && count($argv) > 3) {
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
// An explicit current selection is metadata in the exact source candidate,
// never an arbitrary manifest supplied alongside downloaded bytes. Acquisition
// and actual permission/provenance admission precede this identity check.
if ($selected_mode) {
    $stage = $argv[3];
    if ('' === $stage || !is_dir($stage) || is_link($stage) || false === realpath($stage)) {
        $fail('explicit staged package directory is missing or invalid.');
    }
    $stage = realpath($stage);
    $selection = $manifest['selected_packages'] ?? null;
    if (!is_array($selection) || !$selection) {
        $fail('no current selected packages recorded; historical packages are not a fallback.');
    }
    $compatibility = json_decode((string) file_get_contents(__DIR__ . '/../../release/compatibility.json'), true);
    $floors = array('gravityforms' => $compatibility['gravity_forms_min'] ?? null, 'gravityflow' => $compatibility['gravity_flow_min'] ?? null);
    $entries = array();
    $names = array();
    foreach ($selection as $package) {
        if (!is_array($package)) {
            $fail('selected package entry malformed.');
        }
        $id = $package['id'] ?? null;
        $version = $package['version'] ?? null;
        $filename = $package['filename'] ?? null;
        $size = $package['size_bytes'] ?? null;
        $sha = $package['sha256'] ?? null;
        if (!is_string($id) || !in_array($id, $required, true) || isset($entries[$id]) ||
            !is_string($version) || !preg_match('/^[0-9]+(?:\.[0-9]+){1,3}$/D', $version) ||
            !is_string($filename) || !preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/D', $filename) ||
            isset($names[$filename]) || !is_int($size) || $size <= 0 ||
            !is_string($sha) || !preg_match('/^[a-f0-9]{64}$/D', $sha) ||
            !in_array($package['classification'] ?? null, array('PUBLISHER_DISTRIBUTION', 'OWNER_SUPPLIED_VERIFIED_DISTRIBUTION'), true) ||
            !is_string($package['provenance_ref'] ?? null) || trim($package['provenance_ref']) === '' ||
            !is_string($package['rights_ref'] ?? null) || trim($package['rights_ref']) === '') {
            $fail('selected package identity or admission reference invalid.');
        }
        if (isset($quarantined[$sha])) {
            $fail("selected package {$id} is quarantined regardless of name or source.");
        }
        if (array_key_exists($id, $floors) && (!is_string($floors[$id]) || !preg_match('/^[0-9]+(?:\.[0-9]+){1,3}$/D', $floors[$id]) || version_compare($version, $floors[$id], '<'))) {
            $fail("selected package {$id} is below or lacks the approved compatibility minimum.");
        }
        $names[$filename] = true;
        $entries[$id] = $package;
    }
    $result = array();
    foreach ($selected_ids as $id) {
        if (!isset($entries[$id])) {
            $fail("required selected package {$id} is not recorded.");
        }
        $package = $entries[$id];
        $path = $stage . DIRECTORY_SEPARATOR . $package['filename'];
        if (!is_file($path) || is_link($path) || realpath($path) !== $path) {
            $fail("selected package {$id} is missing or not a regular staged file.");
        }
        if (filesize($path) !== $package['size_bytes'] || hash_file('sha256', $path) !== $package['sha256']) {
            $fail("selected package {$id} byte identity mismatch.");
        }
        $result[$id] = $package;
    }
    // stdout is a machine-readable identity receipt. It is not a host PASS,
    // a license grant, or proof of the truth of the referenced admission.
    echo json_encode($result, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . PHP_EOL;
    exit(0);
}
if (!is_array($manifest['packages'] ?? null) || $manifest['packages'] === array()) {
    $fail('historical manifest contract is invalid.');
}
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
