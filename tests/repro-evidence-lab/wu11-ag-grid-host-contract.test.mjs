import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REQUIRED_FLOW_AG_GRID_CAPABILITIES,
  REQUIRED_WU21_A11Y_GATE_IDS,
  REQUIRED_WU21_BROWSER_GATE_IDS,
  validateBrowserLoadedFlowBundles,
  validateInstalledFlowAgGridCapabilities,
  validateNativeFirstInboxDom,
  validateReusedNativeFirstArtifacts,
  validateSelectedHostPackageIdentity,
} from './wu11-ag-grid-host-contract.mjs';

const gfSha = '0043f4022a7913e926ea1a4cc1f572917af5fa647d01ee96e6162a670311ad03';
const flowSha = 'c25c836d69f5f1804cdec0be3f02246d8235d5e900842bef4e6607bfb57bae41';
const headSha = '3702de5ab3e81a8290ae54d6dffeeea99a33d025';

function makePackageContext() {
  return {
    env: {
      WU21_GF_VERSION: '3.3.0',
      WU21_GF_SHA256: gfSha,
      WU21_GF_SIZE: '6733297',
      WU21_FLOW_VERSION: '3.1.3',
      WU21_FLOW_SHA256: flowSha,
      WU21_FLOW_SIZE: '2663321',
    },
    selectedPackagesReceipt: {
      gravityforms: {
        id: 'gravityforms',
        version: '3.3.0',
        filename: 'gravityforms-3.3.0.zip',
        size_bytes: 6733297,
        sha256: gfSha,
      },
      gravityflow: {
        id: 'gravityflow',
        version: '3.1.3',
        filename: 'gravityflow-3.1.3.zip',
        size_bytes: 2663321,
        sha256: flowSha,
      },
    },
    packageManifest: {
      selected_packages: [
        {
          id: 'gravityforms',
          version: '3.3.0',
          filename: 'gravityforms-3.3.0.zip',
          size_bytes: 6733297,
          sha256: gfSha,
        },
        {
          id: 'gravityflow',
          version: '3.1.3',
          filename: 'gravityflow-3.1.3.zip',
          size_bytes: 2663321,
          sha256: flowSha,
        },
      ],
    },
    hostRuntime: {
      plugin_header_versions: { gravity_forms: '3.3.0', gravity_flow: '3.1.3' },
      loaded_versions: {
        gravity_forms: '3.3.0',
        gravity_flow: '3.1.3',
        gravity_flow_constant: '3.1.3',
      },
    },
    stagedZipStats: {
      gravityforms: { size_bytes: 6733297, sha256: gfSha },
      gravityflow: { size_bytes: 2663321, sha256: flowSha },
    },
  };
}

test('validateSelectedHostPackageIdentity binds env, receipt, manifest, staged ZIPs, and loaded WP runtime', () => {
  const ctx = makePackageContext();
  const verified = validateSelectedHostPackageIdentity(ctx);
  assert.equal(verified.gravityforms.version, '3.3.0');
  assert.equal(verified.gravityflow.version, '3.1.3');

  // Negative controls: any stale env var, stale installed plugin, or tampered staged ZIP must fail.
  for (const mutate of [
    c => { c.env.WU21_FLOW_VERSION = '3.1.0'; },
    c => { c.env.WU21_GF_SHA256 = 'a'.repeat(64); },
    c => { c.selectedPackagesReceipt.gravityflow.version = '3.1.0'; },
    c => { c.hostRuntime.plugin_header_versions.gravity_flow = '3.1.0'; },
    c => { c.hostRuntime.loaded_versions.gravity_flow = '3.1.0'; },
    c => { c.hostRuntime.loaded_versions.gravity_flow_constant = '3.1.0'; },
    c => { c.stagedZipStats.gravityflow.sha256 = 'b'.repeat(64); },
    c => { c.packageManifest.selected_packages.push(structuredClone(c.packageManifest.selected_packages[1])); },
  ]) {
    const mutated = structuredClone(ctx);
    mutate(mutated);
    assert.throws(() => validateSelectedHostPackageIdentity(mutated));
  }
});

test('validateInstalledFlowAgGridCapabilities enforces AG Grid 25.2.0 and all 17 required capabilities', () => {
  const validHost = {
    ag_grid_25_2_0_banner: true,
    page_numbers_present: false,
    non_default_row_model_present: false,
    capabilities: Object.fromEntries(REQUIRED_FLOW_AG_GRID_CAPABILITIES.map(k => [k, true])),
  };
  assert.equal(validateInstalledFlowAgGridCapabilities(validHost), true);

  assert.throws(() => validateInstalledFlowAgGridCapabilities({ ...validHost, ag_grid_25_2_0_banner: false }));
  assert.throws(() => validateInstalledFlowAgGridCapabilities({ ...validHost, page_numbers_present: true }));
  assert.throws(() => validateInstalledFlowAgGridCapabilities({ ...validHost, non_default_row_model_present: true }));
  for (const cap of REQUIRED_FLOW_AG_GRID_CAPABILITIES) {
    const missingCap = structuredClone(validHost);
    missingCap.capabilities[cap] = false;
    assert.throws(() => validateInstalledFlowAgGridCapabilities(missingCap));
  }
});

test('validateNativeFirstInboxDom enforces Native-First DOM and rejects retired Card Mode nodes', () => {
  const validDom = {
    selector_has_supported: true,
    native_wrapper_count: 1,
    ag_root_wrapper_count: 1,
    rows: 20,
    visible_native_cells: 100,
    native_entry_links: 20,
    search_count: 1,
    pager_count: 1,
    manual_refresh_count: 1,
    direct_card_cells: 0,
    cards: 0,
    replacement_widgets: 0,
  };
  assert.equal(validateNativeFirstInboxDom(validDom, 'wp_admin_inbox'), true);

  for (const bad of [
    { ...validDom, direct_card_cells: 1 },
    { ...validDom, cards: 1 },
    { ...validDom, replacement_widgets: 1 },
    { ...validDom, visible_native_cells: 0 },
    { ...validDom, native_entry_links: 0 },
    { ...validDom, manual_refresh_count: 0 },
    { ...validDom, pager_count: 0 },
  ]) {
    assert.throws(() => validateNativeFirstInboxDom(bad, 'wp_admin_inbox'));
  }
});

test('validateBrowserLoadedFlowBundles verifies HTTP 200 and byte-for-byte SHA-256 parity with installed Flow bundles', () => {
  const digests = new Map([
    ['scripts-theme.min.js', '1'.repeat(64)],
    ['vendor-theme.abc.min.js', '2'.repeat(64)],
    ['common-inbox.def.min.js', '3'.repeat(64)],
  ]);
  const responses = [
    { filename: 'scripts-theme.min.js', status: 200, ver: '3.1.3', sha256: '1'.repeat(64) },
    { filename: 'vendor-theme.abc.min.js', status: 200, ver: null, sha256: '2'.repeat(64) },
    { filename: 'common-inbox.def.min.js', status: 200, ver: null, sha256: '3'.repeat(64) },
  ];
  assert.equal(validateBrowserLoadedFlowBundles({
    routeLabel: 'frontend_shortcode_inbox',
    observedResponses: responses,
    installedDistDigests: digests,
    expectedFlowVersion: '3.1.3',
  }), true);

  // Tampered HTTP bundle SHA-256, stale ?ver=3.1.0, or missing common-inbox bundle must fail.
  const tamperedSha = structuredClone(responses);
  tamperedSha[2].sha256 = '9'.repeat(64);
  assert.throws(() => validateBrowserLoadedFlowBundles({
    routeLabel: 'frontend_shortcode_inbox',
    observedResponses: tamperedSha,
    installedDistDigests: digests,
    expectedFlowVersion: '3.1.3',
  }));

  const staleVer = structuredClone(responses);
  staleVer[0].ver = '3.1.0';
  assert.throws(() => validateBrowserLoadedFlowBundles({
    routeLabel: 'frontend_shortcode_inbox',
    observedResponses: staleVer,
    installedDistDigests: digests,
    expectedFlowVersion: '3.1.3',
  }));

  assert.throws(() => validateBrowserLoadedFlowBundles({
    routeLabel: 'frontend_shortcode_inbox',
    observedResponses: responses.slice(0, 2),
    installedDistDigests: digests,
    expectedFlowVersion: '3.1.3',
  }));
});

test('validateReusedNativeFirstArtifacts enforces all active Native-First WU21 artifacts', () => {
  const validArtifacts = {
    repositoryHead: headSha,
    browserResults: {
      results: REQUIRED_WU21_BROWSER_GATE_IDS.map(id => ({ id, status: 'PASS' })),
    },
    nativeAccessibility: {
      results: REQUIRED_WU21_A11Y_GATE_IDS.map(id => ({ id, status: 'PASS' })),
    },
    geometryReport: {
      status: 'PASS',
      architecture: 'NATIVE_FIRST',
      superseded_architecture: 'CARD_MODE',
      repository_sha: headSha,
      measurements: [
        { native_wrapper_count: 1, native_grid_count: 1, native_row_count: 20, card_node_count: 0, card_column_count: 0, replacement_widget_count: 0 },
        { native_wrapper_count: 1, native_grid_count: 1, native_row_count: 20, card_node_count: 0, card_column_count: 0, replacement_widget_count: 0 },
      ],
    },
    mixedReadiness: {
      status: 'PASS',
      raw_native_fallback: {
        'form-scoped-unproven': { equivalent: true },
        negative_control: { exact_native_equivalence_predicate_rejected: true },
      },
    },
  };
  assert.ok(validateReusedNativeFirstArtifacts(validArtifacts));

  for (const mutate of [
    a => { a.browserResults.results[0].status = 'FAIL'; },
    a => { a.nativeAccessibility.results.pop(); },
    a => { a.geometryReport.repository_sha = '0'.repeat(40); },
    a => { a.geometryReport.measurements[0].card_node_count = 1; },
    a => { a.mixedReadiness.raw_native_fallback['form-scoped-unproven'].equivalent = false; },
    // D07-F2: duplicate gate IDs (especially [FAIL, PASS]) and extra failing gates must fail closed.
    a => {
      const id = REQUIRED_WU21_BROWSER_GATE_IDS[0];
      a.browserResults.results = [{ id, status: 'FAIL' }, ...a.browserResults.results];
    },
    a => {
      const id = REQUIRED_WU21_A11Y_GATE_IDS[0];
      a.nativeAccessibility.results = [{ id, status: 'FAIL' }, ...a.nativeAccessibility.results];
    },
    a => {
      const id = REQUIRED_WU21_A11Y_GATE_IDS[0];
      a.nativeAccessibility.results.push({ id, status: 'PASS' });
    },
    a => {
      a.nativeAccessibility.results.push({ id: 'WU21-NATIVE-A11Y-EXTRA', status: 'FAIL' });
    },
    a => {
      a.browserResults.results.push({ status: 'PASS' });
    },
  ]) {
    const copy = structuredClone(validArtifacts);
    mutate(copy);
    assert.throws(() => validateReusedNativeFirstArtifacts(copy));
  }
});
