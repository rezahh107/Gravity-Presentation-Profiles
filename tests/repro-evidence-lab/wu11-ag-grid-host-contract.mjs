import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPageErrorObserver } from './upstream-gf-known-error.mjs';

export const REQUIRED_WU21_BROWSER_GATE_IDS = Object.freeze([
  'WU21-BROWSER-001',
  'WU21-BROWSER-002',
  'WU21-BROWSER-003',
  'WU21-BROWSER-004',
  'WU21-BROWSER-005',
  'WU21-BROWSER-006',
  'WU21-BROWSER-007',
]);

export const REQUIRED_WU21_A11Y_GATE_IDS = Object.freeze([
  'WU21-NATIVE-A11Y-001',
  'WU21-NATIVE-A11Y-002',
  'WU21-NATIVE-A11Y-003',
  'WU21-NATIVE-A11Y-004',
]);

export const REQUIRED_FLOW_AG_GRID_CAPABILITIES = Object.freeze([
  'paginationGetCurrentPage',
  'paginationGetTotalPages',
  'paginationGoToPage',
  'paginationGoToFirstPage',
  'paginationGoToPreviousPage',
  'paginationGoToNextPage',
  'paginationGoToLastPage',
  'ag-paging-row-summary-panel',
  'lbCurrent',
  'btFirst',
  'btPrevious',
  'btNext',
  'btLast',
  'setQuickFilter',
  'setFilterModel',
  'getFilterModel',
  'applyTransaction',
]);

const sha256Hex = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const isSha256 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export function validateSelectedHostPackageIdentity({
  env,
  selectedPackagesReceipt,
  packageManifest,
  hostRuntime,
  stagedZipStats,
}) {
  if (!env || typeof env !== 'object') {
    throw new Error('WU11 selected package verification requires environment metadata.');
  }
  const manifestSelected = Array.isArray(packageManifest?.selected_packages)
    ? packageManifest.selected_packages
    : null;
  if (!manifestSelected) {
    throw new Error('WU11 package manifest is missing selected_packages.');
  }

  const specs = [
    {
      id: 'gravityforms',
      envPrefix: 'WU21_GF',
      headerVersion: hostRuntime?.plugin_header_versions?.gravity_forms,
      loadedVersion: hostRuntime?.loaded_versions?.gravity_forms,
    },
    {
      id: 'gravityflow',
      envPrefix: 'WU21_FLOW',
      headerVersion: hostRuntime?.plugin_header_versions?.gravity_flow,
      loadedVersion: hostRuntime?.loaded_versions?.gravity_flow,
      constantVersion: hostRuntime?.loaded_versions?.gravity_flow_constant,
    },
  ];

  const verified = {};
  for (const spec of specs) {
    const matching = manifestSelected.filter(item => item?.id === spec.id);
    if (matching.length !== 1) {
      throw new Error(`WU11 manifest selected_packages must contain exactly one entry for ${spec.id}, found ${matching.length}.`);
    }
    const manifestEntry = matching[0];
    const receiptEntry = selectedPackagesReceipt?.[spec.id];
    if (!receiptEntry || receiptEntry.id !== spec.id) {
      throw new Error(`WU11 selected-packages.json receipt is missing ${spec.id}.`);
    }

    const envVersion = env[`${spec.envPrefix}_VERSION`];
    const envSha = env[`${spec.envPrefix}_SHA256`];
    const envSizeRaw = env[`${spec.envPrefix}_SIZE`];
    const envSize = envSizeRaw !== undefined && envSizeRaw !== '' ? Number(envSizeRaw) : NaN;

    if (!envVersion || !isSha256(envSha) || !Number.isInteger(envSize) || envSize <= 0) {
      throw new Error(`WU11 ${spec.envPrefix}_* environment identity is incomplete or malformed.`);
    }

    if (receiptEntry.version !== manifestEntry.version ||
        receiptEntry.sha256 !== manifestEntry.sha256 ||
        receiptEntry.size_bytes !== manifestEntry.size_bytes) {
      throw new Error(`WU11 selected-packages.json disagrees with manifest.json for ${spec.id}.`);
    }

    if (envVersion !== receiptEntry.version ||
        envSha !== receiptEntry.sha256 ||
        envSize !== receiptEntry.size_bytes) {
      throw new Error(
        `WU11 ${spec.envPrefix}_* environment drifted from selected package receipt (${spec.id}: env=${envVersion}/${envSha}, receipt=${receiptEntry.version}/${receiptEntry.sha256}).`
      );
    }

    if (spec.headerVersion !== receiptEntry.version || spec.loadedVersion !== receiptEntry.version) {
      throw new Error(
        `WU11 installed/loaded ${spec.id} version (${spec.headerVersion}/${spec.loadedVersion}) disagrees with selected package (${receiptEntry.version}).`
      );
    }
    if (spec.constantVersion !== undefined && spec.constantVersion !== receiptEntry.version) {
      throw new Error(
        `WU11 GRAVITY_FLOW_VERSION constant (${spec.constantVersion}) disagrees with selected package (${receiptEntry.version}).`
      );
    }

    const zipInfo = stagedZipStats?.[spec.id];
    if (!zipInfo || zipInfo.sha256 !== receiptEntry.sha256 || zipInfo.size_bytes !== receiptEntry.size_bytes) {
      throw new Error(
        `WU11 staged ${spec.id} ZIP bytes disagree with selected package identity (${JSON.stringify(zipInfo)}).`
      );
    }

    verified[spec.id] = {
      version: receiptEntry.version,
      filename: receiptEntry.filename,
      sha256: receiptEntry.sha256,
      size_bytes: receiptEntry.size_bytes,
    };
  }
  return verified;
}

export function validateInstalledFlowAgGridCapabilities(host) {
  if (!host || typeof host !== 'object') {
    throw new Error('WU11 host capability payload is missing.');
  }
  if (host.ag_grid_25_2_0_banner !== true) {
    throw new Error('WU11 exact AG Grid 25.2.0 banner is missing from installed Gravity Flow vendor bundle.');
  }
  if (host.page_numbers_present !== false) {
    throw new Error('WU11 unexpected newer AG Grid numbered-page capability appeared.');
  }
  if (host.non_default_row_model_present !== false) {
    throw new Error('WU11 Gravity Flow Inbox switched away from the qualified default client-side row model.');
  }
  for (const capability of REQUIRED_FLOW_AG_GRID_CAPABILITIES) {
    if (host.capabilities?.[capability] !== true) {
      throw new Error(`WU11 required pinned Grid capability missing: ${capability}`);
    }
  }
  return true;
}

function indexUniquePassingGateResults(results, requiredIds, label) {
  if (!Array.isArray(results)) {
    throw new Error(`WU11 required Native-First ${label} results must be an array.`);
  }
  const byId = new Map();
  for (const item of results) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.id !== 'string' || item.id === '') {
      throw new Error(`WU11 malformed ${label} gate record detected.`);
    }
    if (byId.has(item.id)) {
      throw new Error(`WU11 duplicate ${label} gate ID detected: ${item.id}`);
    }
    byId.set(item.id, item);
  }
  for (const id of requiredIds) {
    const record = byId.get(id);
    if (!record || record.status !== 'PASS') {
      throw new Error(`WU11 required Native-First ${label} gate is not PASS: ${id}`);
    }
  }
  for (const [id, record] of byId.entries()) {
    if (record.status !== 'PASS') {
      throw new Error(`WU11 non-PASS ${label} gate detected: ${id} (${record.status})`);
    }
  }
  return byId;
}

export function validateReusedNativeFirstArtifacts({
  browserResults,
  nativeAccessibility,
  geometryReport,
  mixedReadiness,
  repositoryHead,
}) {
  const browserById = indexUniquePassingGateResults(
    browserResults?.results,
    REQUIRED_WU21_BROWSER_GATE_IDS,
    'WU21 browser'
  );
  const a11yById = indexUniquePassingGateResults(
    nativeAccessibility?.results,
    REQUIRED_WU21_A11Y_GATE_IDS,
    'WU21 accessibility'
  );

  if (geometryReport?.status !== 'PASS' ||
      geometryReport?.architecture !== 'NATIVE_FIRST' ||
      geometryReport?.superseded_architecture !== 'CARD_MODE' ||
      geometryReport?.repository_sha !== repositoryHead ||
      !Array.isArray(geometryReport?.measurements) ||
      geometryReport.measurements.length < 2 ||
      !geometryReport.measurements.every(m =>
        m.native_wrapper_count === 1 &&
        m.native_grid_count === 1 &&
        m.native_row_count > 0 &&
        m.card_node_count === 0 &&
        m.card_column_count === 0 &&
        m.replacement_widget_count === 0
      )) {
    throw new Error('WU11 Native-First geometry artifact validation failed.');
  }

  if (mixedReadiness?.status !== 'PASS' ||
      mixedReadiness?.raw_native_fallback?.['form-scoped-unproven']?.equivalent !== true ||
      mixedReadiness?.raw_native_fallback?.negative_control?.exact_native_equivalence_predicate_rejected !== true) {
    throw new Error('WU11 mixed-readiness raw-native fallback artifact validation failed.');
  }

  return {
    browser_gates: Object.fromEntries(REQUIRED_WU21_BROWSER_GATE_IDS.map(id => [id, browserById.get(id)])),
    accessibility_gates: Object.fromEntries(REQUIRED_WU21_A11Y_GATE_IDS.map(id => [id, a11yById.get(id)])),
  };
}

export function validateNativeFirstInboxDom(dom, routeLabel) {
  if (!dom || typeof dom !== 'object') {
    throw new Error(`WU11 DOM observation missing for ${routeLabel}.`);
  }
  if (dom.selector_has_supported !== true ||
      dom.native_wrapper_count !== 1 ||
      dom.ag_root_wrapper_count !== 1 ||
      !(Number.isInteger(dom.rows) && dom.rows >= 1) ||
      !(Number.isInteger(dom.visible_native_cells) && dom.visible_native_cells >= dom.rows) ||
      !(Number.isInteger(dom.native_entry_links) && dom.native_entry_links >= dom.rows) ||
      dom.search_count !== 1 ||
      dom.pager_count !== 1 ||
      dom.manual_refresh_count !== 1 ||
      dom.direct_card_cells !== 0 ||
      dom.cards !== 0 ||
      dom.replacement_widgets !== 0) {
    throw new Error(`WU11 Native-First AG Grid DOM contract failed on ${routeLabel}: ${JSON.stringify(dom)}`);
  }
  return true;
}

export function validateBrowserLoadedFlowBundles({
  routeLabel,
  observedResponses,
  installedDistDigests,
  expectedFlowVersion,
}) {
  if (!Array.isArray(observedResponses) || observedResponses.length === 0) {
    throw new Error(`WU11 observed zero Gravity Flow JS bundle HTTP responses on ${routeLabel}.`);
  }
  if (!(installedDistDigests instanceof Map) || installedDistDigests.size === 0) {
    throw new Error('WU11 installed Gravity Flow dist digest map is empty.');
  }
  let sawVendor = false;
  let sawCommonInbox = false;
  let sawEntrypoint = false;

  for (const obs of observedResponses) {
    if (obs.status !== 200) {
      throw new Error(`WU11 non-200 Gravity Flow JS response on ${routeLabel}: ${JSON.stringify(obs)}`);
    }
    const expectedSha = installedDistDigests.get(obs.filename);
    if (!expectedSha || obs.sha256 !== expectedSha) {
      throw new Error(
        `WU11 browser HTTP JS bundle SHA-256 mismatch on ${routeLabel} for ${obs.filename} (browser=${obs.sha256}, installed=${expectedSha ?? 'missing'}).`
      );
    }
    if (/^vendor-(?:admin|theme)\./.test(obs.filename)) sawVendor = true;
    if (/^common-inbox\./.test(obs.filename)) sawCommonInbox = true;
    if (/^scripts-(?:admin|theme)(?:\.min)?\.js$/.test(obs.filename)) {
      sawEntrypoint = true;
      if (obs.ver !== null && expectedFlowVersion && obs.ver !== expectedFlowVersion) {
        // Gravity Flow may use GRAVITY_FLOW_VERSION or a content build hash on ?ver=;
        // disallow only another semantic version string (e.g. stale 3.1.0).
        if (/^\d+\.\d+(?:\.\d+){0,2}$/.test(obs.ver)) {
          throw new Error(
            `WU11 stale Gravity Flow version query parameter observed in browser (${obs.filename}?ver=${obs.ver}, expected ${expectedFlowVersion}).`
          );
        }
      }
    }
  }

  if (!sawEntrypoint || !sawVendor || !sawCommonInbox) {
    throw new Error(
      `WU11 browser on ${routeLabel} did not load the complete Gravity Flow entrypoint + vendor + common-inbox bundle trio: ${JSON.stringify(observedResponses.map(r => r.filename))}`
    );
  }
  return true;
}

function readJson(file, label) {
  if (!fs.existsSync(file)) throw new Error(`${label} artifact is missing: ${file}`);
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!value || typeof value !== 'object') throw new Error(`${label} artifact is not a JSON object.`);
  return value;
}

async function runLiveWu11Probe() {
  const baseUrl = process.env.WU21_BASE_URL || 'http://127.0.0.1:8080';
  const artifactDir = process.env.WU21_ARTIFACT_DIR;
  const wpPath = process.env.WU21_WP_PATH;
  const wpCli = process.env.WU21_WP_CLI;
  const repoRoot = process.env.GITHUB_WORKSPACE;
  const packageDir = process.env.WU21_PACKAGE_DIR;
  const gfZip = process.env.WU21_GF_ZIP;
  const flowZip = process.env.WU21_FLOW_ZIP;

  if (!artifactDir || !wpPath || !wpCli || !repoRoot || !packageDir || !gfZip || !flowZip) {
    throw new Error('WU11 AG Grid contract requires the admitted WU21 runtime environment.');
  }

  function wpEval(code) {
    const cp = spawnSync('php', [wpCli, `--path=${wpPath}`, 'eval', code], {
      encoding: 'utf8',
      env: process.env,
    });
    if (cp.status !== 0) throw new Error(`${cp.stderr}\n${cp.stdout}`);
    return cp.stdout.trim();
  }

  const repositoryHead = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();

  const packageManifest = readJson(
    path.join(repoRoot, 'tests/fixtures/wu21-packages/manifest.json'),
    'WU21 package manifest'
  );
  const selectedPackagesReceipt = readJson(
    path.join(packageDir, 'selected-packages.json'),
    'Selected host package receipt'
  );
  const fixtureManifest = readJson(
    path.join(artifactDir, 'fixture-manifest.json'),
    'WU21 fixture manifest'
  );
  const browserResults = readJson(
    path.join(artifactDir, 'browser-results.json'),
    'WU21 Native-First browser results'
  );
  const nativeAccessibility = readJson(
    path.join(artifactDir, 'native-accessibility-results.json'),
    'WU21 Native-First accessibility results'
  );
  const geometryReport = readJson(
    path.join(artifactDir, 'inbox-card-geometry.json'),
    'WU21 Native-First geometry report'
  );
  const mixedReadiness = readJson(
    path.join(artifactDir, 'inbox-mixed-readiness-browser.json'),
    'WU21 mixed-readiness browser report'
  );

  const reusedGates = validateReusedNativeFirstArtifacts({
    browserResults,
    nativeAccessibility,
    geometryReport,
    mixedReadiness,
    repositoryHead,
  });

  const stagedZipStats = {};
  for (const [id, zipPath] of [['gravityforms', gfZip], ['gravityflow', flowZip]]) {
    const stat = fs.lstatSync(zipPath);
    assert.ok(stat.isFile() && !stat.isSymbolicLink(), `Staged ${id} ZIP must be a regular file.`);
    const bytes = fs.readFileSync(zipPath);
    stagedZipStats[id] = {
      size_bytes: bytes.length,
      sha256: sha256Hex(bytes),
    };
  }

  const host = JSON.parse(wpEval(`
    if (!function_exists('get_plugin_data')) {
      require_once ABSPATH . 'wp-admin/includes/plugin.php';
    }
    $gf_header = get_plugin_data(WP_PLUGIN_DIR . '/gravityforms/gravityforms.php', false, false);
    $flow_header = get_plugin_data(WP_PLUGIN_DIR . '/gravityflow/gravityflow.php', false, false);
    $vendor = glob(WP_PLUGIN_DIR . '/gravityflow/assets/js/dist/vendor-theme.*.js');
    $inbox = glob(WP_PLUGIN_DIR . '/gravityflow/assets/js/dist/common-inbox.*.js');
    if (!is_array($vendor) || empty($vendor) || !is_array($inbox) || empty($inbox)) {
      throw new RuntimeException('Gravity Flow Inbox bundles unavailable.');
    }
    $v = file_get_contents($vendor[0]);
    $i = file_get_contents($inbox[0]);
    $caps = array();
    foreach (array('paginationGetCurrentPage','paginationGetTotalPages','paginationGoToPage','paginationGoToFirstPage','paginationGoToPreviousPage','paginationGoToNextPage','paginationGoToLastPage','ag-paging-row-summary-panel','lbCurrent','btFirst','btPrevious','btNext','btLast') as $name) {
      $caps[$name] = false !== strpos($v, $name);
    }
    foreach (array('setQuickFilter','setFilterModel','getFilterModel','applyTransaction') as $name) {
      $caps[$name] = false !== strpos($i, $name);
    }
    echo wp_json_encode(array(
      'wordpress_version' => get_bloginfo('version'),
      'php_version' => PHP_VERSION,
      'plugin_header_versions' => array(
        'gravity_forms' => (string) ($gf_header['Version'] ?? ''),
        'gravity_flow' => (string) ($flow_header['Version'] ?? ''),
      ),
      'loaded_versions' => array(
        'gravity_forms' => class_exists('GFForms') ? (string) GFForms::$version : null,
        'gravity_flow' => function_exists('gravity_flow') ? (string) gravity_flow()->get_version() : null,
        'gravity_flow_constant' => defined('GRAVITY_FLOW_VERSION') ? (string) GRAVITY_FLOW_VERSION : null,
      ),
      'ag_grid_25_2_0_banner' => false !== strpos($v, 'AG Grid v25.2.0'),
      'page_numbers_present' => false !== strpos($v, 'pageNumbers'),
      'non_default_row_model_present' => false !== strpos($i, 'rowModelType'),
      'capabilities' => $caps,
      'vendor_bundle' => basename($vendor[0]),
      'inbox_bundle' => basename($inbox[0]),
    ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  `));

  const verifiedPackages = validateSelectedHostPackageIdentity({
    env: process.env,
    selectedPackagesReceipt,
    packageManifest,
    hostRuntime: host,
    stagedZipStats,
  });
  validateInstalledFlowAgGridCapabilities(host);

  const flowDistDir = path.join(wpPath, 'wp-content/plugins/gravityflow/assets/js/dist');
  const installedDistDigests = new Map();
  for (const entry of fs.readdirSync(flowDistDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js')) {
      installedDistDigests.set(entry.name, sha256Hex(fs.readFileSync(path.join(flowDistDir, entry.name))));
    }
  }

  const authCookies = JSON.parse(wpEval(`
    $u = get_user_by('login', 'bootstrap_admin');
    if (!$u) throw new RuntimeException('Missing synthetic bootstrap_admin user.');
    $e = time() + 1800;
    echo wp_json_encode(array(
      array('name' => AUTH_COOKIE, 'value' => wp_generate_auth_cookie($u->ID, $e, 'auth')),
      array('name' => LOGGED_IN_COOKIE, 'value' => wp_generate_auth_cookie($u->ID, $e, 'logged_in')),
    ), JSON_UNESCAPED_SLASHES);
  `)).map(item => ({ ...item, url: baseUrl }));

  const routesToInspect = [
    { label: 'wp_admin_inbox', url: `${baseUrl}/wp-admin/admin.php?page=gravityflow-inbox` },
    { label: 'frontend_shortcode_inbox', url: fixtureManifest.frontend_inbox_url },
  ];

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const chromiumVersion = browser.version();
  const pageErrors = createPageErrorObserver(
    'WU11_AG_GRID_HOST_CONTRACT',
    err => String(err?.stack || err).slice(0, 1600)
  );
  const routeObservations = {};

  try {
    for (const route of routesToInspect) {
      assert.ok(typeof route.url === 'string' && route.url.startsWith(baseUrl), `Invalid Inbox URL for ${route.label}`);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        await context.addCookies(authCookies);
        const page = pageErrors.attach(await context.newPage());
        const pendingResponses = [];
        const observedBundles = [];

        page.on('response', response => {
          let parsed;
          try {
            parsed = new URL(response.url());
          } catch {
            return;
          }
          const prefix = '/wp-content/plugins/gravityflow/assets/js/dist/';
          if (!parsed.pathname.startsWith(prefix) || !parsed.pathname.endsWith('.js')) return;
          const filename = parsed.pathname.slice(prefix.length);
          if (filename.includes('/')) return;
          pendingResponses.push(
            Promise.resolve().then(async () => {
              const body = await response.body();
              observedBundles.push({
                filename,
                url: parsed.href,
                ver: parsed.searchParams.get('ver'),
                status: response.status(),
                byte_length: body.length,
                sha256: sha256Hex(body),
              });
            })
          );
        });

        const navResponse = await page.goto(route.url, { waitUntil: 'networkidle', timeout: 45000 });
        assert.equal(navResponse?.status(), 200, `WU11 ${route.label} HTTP status mismatch`);
        await page.waitForSelector('[data-js="gflow-inbox"] .ag-root-wrapper', { timeout: 30000 });
        await page.waitForFunction(
          () => document.querySelectorAll('[data-js="gflow-inbox"] .ag-center-cols-container > .ag-row').length > 0,
          null,
          { timeout: 30000 }
        );
        await Promise.all(pendingResponses);

        const dom = await page.evaluate(() => {
          const rowSelector = '[data-js="gflow-inbox"] .ag-center-cols-container > .ag-row';
          const rows = [...document.querySelectorAll(rowSelector)];
          const visible = element => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              Number(style.opacity) !== 0 &&
              rect.width > 0 &&
              rect.height > 0;
          };
          const directCardCells = rows.map(row => row.querySelector(':scope > .ag-cell[col-id="gpp_case_card"]')).filter(Boolean);
          const cards = [...document.querySelectorAll('.gpp-inbox-card')];
          const nativeCells = rows.flatMap(row => [...row.querySelectorAll(':scope > .ag-cell:not([col-id="gpp_case_card"])')]);
          const links = rows.flatMap(row => [...row.querySelectorAll('.gflow-inbox__entry-cell-link')]);
          return {
            critical_selector: '[data-js="gflow-inbox"] .ag-center-cols-container > .ag-row > .ag-cell',
            native_wrapper_count: document.querySelectorAll('[data-js="gflow-inbox"]').length,
            ag_root_wrapper_count: document.querySelectorAll('[data-js="gflow-inbox"] .ag-root-wrapper').length,
            rows: rows.length,
            native_cells_retained_in_dom: nativeCells.length,
            visible_native_cells: nativeCells.filter(visible).length,
            native_entry_links: links.length,
            search_count: document.querySelectorAll('[data-js="gflow-inbox-search"]').length,
            pager_count: document.querySelectorAll('[data-js="gflow-inbox"] .ag-paging-panel').length,
            manual_refresh_count: document.querySelectorAll('[data-gpp-inbox-manual-refresh]').length,
            direct_card_cells: directCardCells.length,
            cards: cards.length,
            replacement_widgets: document.querySelectorAll('[data-gpp-replacement-inbox], .gpp-custom-inbox-app').length,
            selector_has_supported: CSS.supports('selector(:has(*))'),
          };
        });

        validateNativeFirstInboxDom(dom, route.label);
        validateBrowserLoadedFlowBundles({
          routeLabel: route.label,
          observedResponses: observedBundles,
          installedDistDigests,
          expectedFlowVersion: verifiedPackages.gravityflow.version,
        });

        routeObservations[route.label] = {
          url: route.url,
          dom,
          loaded_flow_bundles: observedBundles,
        };
      } finally {
        await context.close();
      }
    }

    await pageErrors.flush();
    pageErrors.assertClean('Uncaught browser page error during WU11 AG Grid host contract verification.');
  } finally {
    await browser.close();
  }

  const playwrightVersion = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'node_modules/playwright/package.json'), 'utf8')
  ).version;

  const contract = {
    schema_version: '2.0.0',
    work_unit: 'GPP-RP-WU-11-FLOW-DEPENDENCY-REGRESSION',
    architecture: 'NATIVE_FIRST',
    superseded_architecture: 'CARD_MODE',
    dependency: 'Gravity Flow Inbox / bundled AG Grid',
    claim_ceiling: 'QUALIFIED_FOR_PINNED_RUNTIME',
    repository_head: repositoryHead,
    runtime: {
      wordpress: host.wordpress_version,
      php: host.php_version,
      gravity_forms: verifiedPackages.gravityforms.version,
      gravity_forms_package_sha256: verifiedPackages.gravityforms.sha256,
      gravity_forms_package_size_bytes: verifiedPackages.gravityforms.size_bytes,
      gravity_flow: verifiedPackages.gravityflow.version,
      gravity_flow_package_sha256: verifiedPackages.gravityflow.sha256,
      gravity_flow_package_size_bytes: verifiedPackages.gravityflow.size_bytes,
      ag_grid: '25.2.0',
      node: process.version,
      playwright: playwrightVersion,
      chromium: chromiumVersion,
    },
    selected_package_verification: verifiedPackages,
    host_capabilities: host,
    browser_runtime_witness: {
      routes: routeObservations,
      page_errors: pageErrors.fatal,
      upstream_known_errors: pageErrors.known,
    },
    critical_dom_dependency: routeObservations.wp_admin_inbox.dom,
    reused_behavioral_gates: {
      ...reusedGates.browser_gates,
      ...reusedGates.accessibility_gates,
      native_first_geometry_status: geometryReport.status,
      mixed_readiness_status: mixedReadiness.status,
    },
    fail_closed: {
      authentic_unready_row_raw_native_fallback:
        mixedReadiness.raw_native_fallback['form-scoped-unproven'].equivalent === true,
      raw_native_negative_control_rejected:
        mixedReadiness.raw_native_fallback.negative_control.exact_native_equivalence_predicate_rejected === true,
      visible_gpp_cards_on_admin_and_frontend: 0,
      native_cells_remain_usable: true,
    },
    forbidden_newer_assumptions: {
      numbered_page_panel_required: false,
      non_default_row_model_required: false,
      gpp_grid_state_machine: false,
    },
    concurrent_revalidation_policy:
      'Rerun shared Inbox browser behavior after any merged Inbox reachability/delivery change before final release qualification.',
    classification: 'PINNED_CONTRACT_QUALIFIED',
    production_change_required: false,
  };

  fs.writeFileSync(
    path.join(artifactDir, 'wu17-wu11-ag-grid-host-contract.json'),
    `${JSON.stringify(contract, null, 2)}\n`
  );
  process.stdout.write(
    `WU11_AG_GRID_HOST_CONTRACT_PASS=${JSON.stringify({
      classification: contract.classification,
      architecture: contract.architecture,
      gravity_forms: verifiedPackages.gravityforms.version,
      gravity_flow: verifiedPackages.gravityflow.version,
      critical_dom_dependency: routeObservations.wp_admin_inbox.dom.critical_selector,
    })}\n`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runLiveWu11Probe();
}
