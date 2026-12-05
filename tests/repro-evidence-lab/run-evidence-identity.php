<?php
// WU21 test-only: bind raw records when produced, not when archived later.
function wu21_identity_require( $ok, $reason ) {
    if ( ! $ok ) throw new RuntimeException( 'WU21 evidence identity: ' . $reason );
}
function wu21_identity_read( $dir, $name ) {
    $bytes = file_get_contents( $dir . '/' . $name );
    wu21_identity_require( is_string( $bytes ), 'missing ' . $name );
    $data = json_decode( $bytes, true, 512, JSON_THROW_ON_ERROR );
    wu21_identity_require( is_array( $data ), 'invalid ' . $name );
    return array( $data, hash( 'sha256', $bytes ) );
}
function wu21_identity_canonical( $value ) {
    if ( ! is_array( $value ) ) return $value;
    if ( ! array_is_list( $value ) ) ksort( $value, SORT_STRING );
    foreach ( $value as $k => $v ) $value[$k] = wu21_identity_canonical( $v );
    return $value;
}
function wu21_identity_same( $a, $b ) {
    return wu21_identity_canonical( $a ) === wu21_identity_canonical( $b );
}
function wu21_capture_run_identity( $dir ) {
    wu21_identity_require( is_string( $dir ) && '' !== $dir, 'artifact directory missing' );
    list( $runtime, $digest ) = wu21_identity_read( $dir, 'runtime.json' );
    $expected = array(
        'repository' => getenv( 'GITHUB_REPOSITORY' ),
        'head' => getenv( 'GPP_WU21_REPOSITORY_SHA' ),
        'run_id' => getenv( 'GITHUB_RUN_ID' ),
        'run_attempt' => getenv( 'GITHUB_RUN_ATTEMPT' ),
        'job' => getenv( 'GITHUB_JOB' ),
        'package_intent' => getenv( 'WU21_PACKAGE_INTENT' ),
    );
    $observed = array(
        'repository' => $runtime['repository']['full_name'] ?? null,
        'head' => $runtime['repository']['commit_sha'] ?? null,
        'run_id' => $runtime['workflow']['run_id'] ?? null,
        'run_attempt' => $runtime['workflow']['run_attempt'] ?? null,
        'job' => $runtime['workflow']['job'] ?? null,
        'package_intent' => $runtime['package_intent'] ?? null,
    );
    foreach ( $expected as $key => $value ) {
        wu21_identity_require( is_string( $value ) && '' !== $value && $value === $observed[$key], 'runtime/environment mismatch: ' . $key );
    }
    wu21_identity_require( preg_match( '/^[0-9a-f]{40}$/D', $expected['head'] ) === 1, 'invalid Head' );
    foreach ( array( 'run_id', 'run_attempt' ) as $key ) {
        wu21_identity_require( preg_match( '/^[1-9][0-9]*$/D', $expected[$key] ) === 1, 'invalid ' . $key );
    }
    wu21_identity_require( in_array( $expected['package_intent'], array( 'baseline', 'exploration' ), true ), 'invalid package intent' );
    wu21_identity_require( ( $runtime['workflow']['path'] ?? null ) === '.github/workflows/wu21-repro-evidence-lab.yml', 'wrong workflow' );
    $packages = array();
    foreach ( array( 'gravity_forms' => 'WU21_GF_SHA256', 'gravity_flow' => 'WU21_FLOW_SHA256' ) as $id => $env ) {
        $p = $runtime['plugins'][$id] ?? array();
        $tree = $p['installed_tree'] ?? array();
        $zip = $p['zip_sha256'] ?? null;
        $profile = $p['profile_sha256'] ?? null;
        $tree_sha = $tree['tree_sha256'] ?? null;
        foreach ( array( $zip, $profile, $tree_sha ) as $sha ) {
            wu21_identity_require( is_string( $sha ) && preg_match( '/^[0-9a-f]{64}$/D', $sha ) === 1, 'invalid package digest: ' . $id );
        }
        wu21_identity_require( $zip === getenv( $env ) && $zip === ( $tree['archive_sha256'] ?? null ) && $profile === ( $tree['profile_sha256'] ?? null ), 'package identity mismatch: ' . $id );
        wu21_identity_require( ( $tree['status'] ?? null ) === 'PASS' && ( $tree['scope'] ?? null ) === 'ALL_REGULAR_FILES_AT_CAPTURE', 'install capture missing: ' . $id );
        wu21_identity_require( is_string( $p['runtime_version'] ?? null ) && '' !== $p['runtime_version'] && is_int( $p['zip_size_bytes'] ?? null ) && $p['zip_size_bytes'] > 0, 'invalid package version/size: ' . $id );
        $packages[$id] = array( 'version' => $p['runtime_version'], 'zip_sha256' => $zip, 'zip_size_bytes' => $p['zip_size_bytes'], 'profile_sha256' => $profile, 'installed_tree_sha256' => $tree_sha );
    }
    return $observed + array( 'runtime_sha256' => $digest, 'packages' => $packages, 'scope' => 'CAPTURED_RUNTIME_IDENTITY_NOT_CONTINUOUS_ATTESTATION' );
}
function wu21_producer_identity( $identity, $producer ) {
    return array( 'producer' => $producer, 'run' => $identity );
}
function wu21_assert_producer_identity( $record, $identity, $producer ) {
    wu21_identity_require( wu21_identity_same( $record['provenance'] ?? null, wu21_producer_identity( $identity, $producer ) ), 'record mismatch: ' . $producer );
}
function wu21_bound_raw_refs( $dir, $runtime, $php, $browser, $qualification ) {
    $identity = wu21_capture_run_identity( $dir );
    list( $current_runtime, $runtime_sha ) = wu21_identity_read( $dir, 'runtime.json' );
    wu21_identity_require( $identity['runtime_sha256'] === $runtime_sha && wu21_identity_same( $current_runtime, $runtime ), 'runtime input changed' );
    $refs = array( 'runtime-sha256:' . $runtime_sha );
    foreach ( array( 'php-results.json' => $php, 'browser-results.json' => $browser, 'inbox-visual-design-v2-qualification-evidence.json' => $qualification ) as $name => $record ) {
        wu21_assert_producer_identity( $record, $identity, $name );
        list( $observed, $sha ) = wu21_identity_read( $dir, $name );
        wu21_identity_require( wu21_identity_same( $observed, $record ), 'input changed: ' . $name );
        if ( $name !== 'inbox-visual-design-v2-qualification-evidence.json' ) $refs[] = $name . '-sha256:' . $sha;
    }
    foreach ( array( 'q1', 'q2', 'q4' ) as $id ) {
        $name = 'inbox-visual-design-v2-' . $id . '.json';
        list( $raw, $sha ) = wu21_identity_read( $dir, $name );
        wu21_assert_producer_identity( $raw, $identity, $name );
        wu21_identity_require( wu21_identity_same( $raw, $qualification['qualifications'][$id] ?? null ), 'qualification/raw divergence: ' . $id );
        $refs[] = $name . '-sha256:' . $sha;
    }
    return $refs;
}
function wu21_assert_master_run_identity( $master, $runtime, $refs ) {
    wu21_identity_require( wu21_identity_same( $master['repository'] ?? null, $runtime['repository'] ), 'master repository mismatch' );
    foreach ( $runtime['workflow'] as $key => $value ) {
        wu21_identity_require( ( $master['workflow'][$key] ?? null ) === $value, 'master workflow mismatch: ' . $key );
    }
    foreach ( $runtime['plugins'] as $id => $package ) {
        foreach ( $package as $key => $value ) {
            wu21_identity_require( wu21_identity_same( $master['packages'][$id][$key] ?? null, $value ), 'master package mismatch: ' . $id . '/' . $key );
        }
    }
    foreach ( $refs as $ref ) {
        $prefix = substr( $ref, 0, strpos( $ref, ':' ) + 1 );
        $matches = array_values( array_filter( $master['evidence_refs'] ?? array(), static fn( $v ) => is_string( $v ) && str_starts_with( $v, $prefix ) ) );
        wu21_identity_require( $matches === array( $ref ), 'master raw hash mismatch: ' . $prefix );
    }
}
// Existing Node lab processes already depend on PHP CLI. No new dependencies.
if ( PHP_SAPI === 'cli' && realpath( $_SERVER['SCRIPT_FILENAME'] ?? '' ) === __FILE__ ) {
    echo json_encode( wu21_capture_run_identity( getenv( 'WU21_ARTIFACT_DIR' ) ), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES ) . "\n";
}
