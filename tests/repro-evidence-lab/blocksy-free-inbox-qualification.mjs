import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import {
  ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
  executionIdentity,
  inspectCaseCompletion,
} from './blocksy-qualification-completeness.mjs';
import {
  UPSTREAM_GF_KNOWN_ERROR,
  attachUpstreamAssetResponseTracker,
  classifyUpstreamGfError,
  provePageErrorGateStaysFatal,
} from './upstream-gf-known-error.mjs';

// A test-only extension of the PR #156 pinned, real Blocksy/WU21/P06 fixture.
// No GPP/Gravity Flow behavior or production site state is modified.
const env = process.env;
const { WU21_ARTIFACT_DIR: out, WU21_WP_PATH: wpPath, WU21_WP_CLI: cli, WU21_BASE_URL: base } = env;
for (const [key, value] of Object.entries({ out, wpPath, cli, base })) assert.ok(value, 'Missing ' + key);
fs.mkdirSync(out, { recursive: true });
const fixture = JSON.parse(fs.readFileSync(path.join(out, 'fixture-manifest.json'), 'utf8'));
const p06 = JSON.parse(fs.readFileSync(path.join(out, 'p06-fixture-initialization.json'), 'utf8'));
assert.equal(fixture.data_class, 'SYNTHETIC_NON_PII');
assert.equal(p06.status, 'PASS');
const routes = [
  { key: 'shortcode', url: fixture.frontend_inbox_url, id: fixture.frontend_inbox_page_id },
  { key: 'block', ...JSON.parse(wpEval("echo wp_json_encode(get_option('gpp_p06_fixture_manifest')['authentic_block_page']);")) },
];
routes[1].id = routes[1].page_id;
assert.ok(routes.every(r => r.id && r.url && r.url.startsWith(base + '/')));
const unrelated = JSON.parse(wpEval("echo wp_json_encode(get_option('gpp_p06_fixture_manifest')['unrelated_page']);"));
const grid = '[data-js="gflow-inbox"] .ag-root-wrapper';
const rows = '[data-js="gflow-inbox"] .ag-center-cols-container .ag-row';
const search = '[data-js="gflow-inbox-search"]';
const surface = '[data-gpp-inbox-surface="gravity_flow.inbox"]';
const refresh = '[data-gpp-inbox-manual-refresh]';
const pollEndpoint = '/wp-json/gravityflow/internal/inbox/changes';
const results = { schema_version: '1.0.0', source: 'BLOCKSY_FREE_2_1_59_WU21_AUTHENTIC', cases: [],
  errors: [], page_errors: [], upstream_known_errors: [], qualification_limitations: [],
  pageerror_negative_control: null, host_title: {}, interactions: [],
  execution_identity: executionIdentity(), run_finished: false,
  runtime: JSON.parse(fs.readFileSync(path.join(out, 'blocksy-runtime.json'), 'utf8')) };
assert.equal(results.runtime.version, '2.1.59');
assert.equal(results.runtime.theme, 'blocksy');
assert.equal(results.runtime.child, false);

function wpEval(code) {
  const cp = spawnSync('php', [cli, '--path=' + wpPath, 'eval', code], { encoding: 'utf8', env, timeout: 60000 });
  if (cp.status !== 0) throw Error('Authentic WP-CLI failure: ' + (cp.stderr || cp.stdout).slice(0, 1600));
  return cp.stdout.trim();
}
function control(action) {
  const cp = spawnSync('php', [cli, '--path=' + wpPath, 'eval-file',
    path.join(env.GITHUB_WORKSPACE, 'tests/repro-evidence-lab/runtime-control.php')],
  { encoding: 'utf8', env: { ...env, WU21_CONTROL: action }, timeout: 60000 });
  if (cp.status !== 0) throw Error('WU21 host mutation failed: ' + (cp.stderr || cp.stdout).slice(0, 1200));
  return cp.stdout.trim();
}
function auth(user) {
  const safeUser = user === 'viewer' ? 'wu21_viewer' : 'bootstrap_admin';
  return JSON.parse(wpEval(
    "$u=get_user_by('login','" + safeUser + "');if(!$u)throw new RuntimeException('Missing synthetic user');" +
    "$e=time()+1800;echo wp_json_encode([['name'=>AUTH_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'auth')]," +
    "['name'=>LOGGED_IN_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'logged_in')]]);"
  )).map(item => ({ ...item, url: base }));
}
function clip(x, n = 1800) { return String(x ?? '').slice(0, n); }
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ locale: 'fa-IR' });
await ctx.addCookies(auth('operator'));
const page = await ctx.newPage();
const upstreamAssetTracker = attachUpstreamAssetResponseTracker(page);
let active = null;
async function reconcileBlocksyUpstreamKnownErrors() {
  const assetFlush = await upstreamAssetTracker.flush(results.upstream_known_errors);
  if (assetFlush.rejectedRecords.length > 0) {
    const rejectedSet = new Set(assetFlush.rejectedRecords.map(item => item.record));
    const surviving = results.upstream_known_errors.filter(record => !rejectedSet.has(record));
    surviving.forEach((record, index) => {
      record.occurrence = index + 1;
    });
    results.upstream_known_errors.splice(0, results.upstream_known_errors.length, ...surviving);
    for (const { record, verdict } of assetFlush.rejectedRecords) {
      results.page_errors.push({
        scenario: record.scenario || ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
        message: 'Upstream GF script HTTP response attribution failed: ' + JSON.stringify(verdict),
      });
    }
  }
  return assetFlush;
}
page.on('pageerror', e => {
  if (active === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO) {
    const known = classifyUpstreamGfError(e, page.url(), wpPath, {
      tracker: upstreamAssetTracker,
      scenario: active,
      occurrence: results.upstream_known_errors.length + 1,
    });
    if (known) {
      results.upstream_known_errors.push(known);
      console.log(`${UPSTREAM_GF_KNOWN_ERROR} ${JSON.stringify({ gate: 'BLOCKSY_EXTENDED_QUALIFICATION', ...known })}`);
      return;
    }
  }
  const message = clip(e?.stack || e, 1600);
  results.page_errors.push({ scenario: active, message });
});
const hostRequests = [];
page.on('response', async r => {
  if (r.url().includes(pollEndpoint)) hostRequests.push({ scenario: active, status: r.status(), url: r.url(), at: Date.now() });
});
async function check(id, fn, missing = false) {
  active = id;
  const record = { id, status: 'PASS', observations: null };
  results.cases.push(record);
  try {
    record.observations = await fn();
  } catch (error) {
    record.status = missing ? 'NOT_PROVEN' : 'FAIL';
    record.error = clip(error?.stack || error, 2500);
    if (!missing) results.errors.push({ id, error: record.error });
  } finally { active = null; }
  console.log('BLOCKSY_CASE ' + record.status + ' ' + id + (record.error ? ' ' + clip(record.error, 150) : ''));
  return record;
}
async function openInbox(route) {
  const r = await page.goto(route.url, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal(r?.status(), 200, 'Inbox page response');
  await page.locator(grid).waitFor({ timeout: 30000 });
  assert.equal(await page.locator(surface).count(), 1);
  assert.equal(await page.locator(grid).count(), 1);
}
async function headings() {
  return page.evaluate(selector => [...document.querySelectorAll('h1')].map(node => ({
    text: node.textContent.trim(), outer: !node.closest(selector),
    path: node.parentElement?.className || null, visible: !!node.getClientRects().length,
  })), surface);
}
async function picture(name) {
  await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
}
async function geometry() {
  return page.evaluate(({ surface, grid, refresh }) => {
    const rect = node => {
      if (!node) return null;
      const b = node.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width,
        height: b.height, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
    };
    const doc = document.documentElement;
    const nodes = Object.fromEntries(Object.entries({ surface, grid, refresh,
      search: '[data-js="gflow-inbox-search"]', pager: '[data-js="gflow-inbox"] .ag-paging-panel',
      hero: '.hero-section', header: '.gpp-inbox-surface__header' })
      .map(([key, sel]) => [key, rect(document.querySelector(sel))]));
    const counts = {
      native: document.querySelectorAll('[data-js="gflow-inbox"]').length,
      grid: document.querySelectorAll(grid).length,
      surface: document.querySelectorAll(surface).length,
      search: document.querySelectorAll('[data-js="gflow-inbox-search"]').length,
      pager: document.querySelectorAll('[data-js="gflow-inbox"] .ag-paging-panel').length,
      manual_refresh: document.querySelectorAll(refresh).length,
      replacement: document.querySelectorAll('[data-gpp-replacement-inbox], .gpp-custom-inbox-app, .gpp-inbox-card').length,
    };
    const clipping = Object.entries(nodes).filter(([k]) => k !== 'grid' && k !== 'hero' && k !== 'pager')
      .filter(([, b]) => b && (b.left < -2 || b.right > innerWidth + 2));
    return { viewport: innerWidth, html_dir: doc.dir, doc_scroll_width: doc.scrollWidth, nodes, counts,
      clipped: clipping.map(([k]) => k), title_elements: [...document.querySelectorAll('h1')].map(n => n.textContent.trim()) };
  }, { surface, grid, refresh });
}
function assertGeometry(g, width) {
  assert.equal(g.html_dir, 'rtl');
  assert.equal(g.counts.surface, 1); assert.equal(g.counts.native, 1); assert.equal(g.counts.grid, 1);
  assert.equal(g.counts.search, 1); assert.equal(g.counts.pager, 1);
  assert.equal(g.counts.manual_refresh, 1); assert.equal(g.counts.replacement, 0);
  assert.ok(g.doc_scroll_width <= width + 2, 'Document-wide overflow');
  assert.deepEqual(g.clipped, [], 'Clipped outer presentation controls');
  assert.ok(g.nodes.surface?.width > 0);
  assert.ok(g.nodes.pager?.width > 0 && g.nodes.pager?.height > 0, 'Native pager clipped/hidden');
  assert.ok(g.nodes.refresh?.height >= 40, 'Refresh touch target collapsed');
}
async function waitCount(n) {
  await page.waitForFunction(({ rows, n }) => document.querySelectorAll(rows).length === n,
    { rows, n }, { timeout: 18000 });
}
async function waitId(id, present) {
  await page.waitForFunction(({ rows, id, present }) =>
    [...document.querySelectorAll(rows)].some(node => node.getAttribute('row-id') === String(id)) === present,
  { rows, id, present }, { timeout: 45000 });
}
function sourceProbe() {
  if (env.GPP_BLOCKSY_INJECT_SOURCE_PROBE_FAILURE === '1') {
    throw new Error('BLOCKSY_SOURCE_PROBE_CONTROLLED_FAILURE');
  }
  const root = path.join(wpPath, 'wp-content/themes/blocksy');
  const witnesses = [];
  function scan(dir, depth) {
    if (depth > 8) return;
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'static', 'vendor', 'languages'].includes(file.name)) continue;
      const p = path.join(dir, file.name);
      if (file.isDirectory()) { scan(p, depth + 1); continue; }
      if (!/\.php$/.test(file.name)) continue;
      const body = fs.readFileSync(p, 'utf8');
      const lines = body.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (/(blocksy_post_meta_options|has_hero_section|page_title_enabled|page_title|hero-section)/.test(lines[i]) || (p.endsWith('/general/page-title.php') && lines[i].includes("'disabled'"))) {
          witnesses.push({ file: path.relative(root, p), line: i + 1, snippet: clip(lines[i].trim(), 220) });
        }
      }
    }
  }
  scan(root, 0);
  const facts = { root, total_witnesses: witnesses.length,
    post_meta_witnesses: witnesses.filter(w => w.snippet.includes('blocksy_post_meta_options')),
    title_witnesses: witnesses.filter(w => w.snippet.includes('page_title') || w.snippet.includes('has_hero_section') || (w.file.endsWith('general/page-title.php') && w.snippet.includes('disabled'))).slice(0, 100),
    hero_witnesses: witnesses.filter(w => w.snippet.includes('hero-section')).slice(0, 20) };
  fs.writeFileSync(path.join(out, 'blocksy-title-source.json'), JSON.stringify(facts, null, 2));
  return facts;
}
// Run source/host title qualification without prematurely claiming the guessed
// persisted-option shape is supported. Rendered before/after is the authority.
try {
  const source = sourceProbe();
  console.log('BLOCKSY_TITLE_SOURCE ' + JSON.stringify({
    post_meta: source.post_meta_witnesses.slice(0, 3), title: source.title_witnesses.slice(0, 8)
  }));
  results.host_title.source_provenance = { total_witnesses: source.total_witnesses, meta: source.post_meta_witnesses };
  for (const route of routes) {
    await check('title-before-' + route.key, async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openInbox(route);
      const h = await headings();
      const g = await geometry();
      await picture(route.key + '-before');
      assert.equal(h.filter(x => !x.outer && x.text === 'کارهای من').length, 1);
      assert.ok(h.some(x => x.outer && x.visible && x.text === (route.key === 'block' ? 'P06 Authentic Inbox Block' : 'WU21 Frontend Inbox')),
        'Outer Blocksy native page title was not reproduced');
      return { headings: h, geometry: g, page_id: route.id };
    });
  }
  // Test-only mutation of disposable, synthetic CI pages, not the Owner site.
  // The source probe and browser must corroborate whether this is really a
  // supported Blocksy per-page title option; an unsuccessful trial is NOT_PROVEN.
  const idList = routes.map(r => Number(r.id)).join(',');
  const mutation = await check('title-native-page-setting-source', async () => {
    assert.ok(source.post_meta_witnesses.length > 0, 'Installed Blocksy source does not expose the per-post options meta key.');
    assert.ok(source.title_witnesses.some(w => w.snippet.includes('has_hero_section')), 'Installed Blocksy source does not expose the native has_hero_section option.');
    assert.ok(source.title_witnesses.some(w => w.file.endsWith('general/page-title.php') && w.snippet.includes("'disabled'")), 'Installed Blocksy source does not expose disabled hero choice.');
    const data = JSON.parse(wpEval(
      '$ids=[' + idList + '];$out=[];' +
      'foreach($ids as $id){$before=get_post_meta($id,"blocksy_post_meta_options",true);' +
      '$options=is_array($before)?$before:[];$options["has_hero_section"]="disabled";' +
      'update_post_meta($id,"blocksy_post_meta_options",$options);' +
      '$after=get_post_meta($id,"blocksy_post_meta_options",true);' +
      '$resolved=function_exists("blocksy_get_post_options")?blocksy_get_post_options($id):null;' +
      '$out[]=["id"=>$id,"before"=>$before,"persisted"=>$after,"resolved"=>$resolved];}' +
      'echo wp_json_encode($out,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);'
    ));
    assert.ok(data.every(x => x.persisted?.has_hero_section === 'disabled'));
    return data;
  }, true);
  for (const route of routes) {
    await check('title-after-' + route.key, async () => {
      await openInbox(route);
      const h = await headings();
      const g = await geometry();
      await picture(route.key + '-after');
      assert.equal(h.filter(x => !x.outer && x.text === 'کارهای من').length, 1);
      assert.equal(h.filter(x => x.outer && x.visible).length, 0, 'Native Blocksy title not suppressed by attempted page setting');
      assert.equal(g.counts.surface, 1);
      return { headings: h, geometry: g, setting: mutation.status, page_id: route.id };
    }, mutation.status !== 'PASS');
  }
  for (const route of routes) {
    for (const width of [1440, 414, 390, 360, 320]) {
      await check('geometry-' + route.key + '-' + width, async () => {
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
        await openInbox(route);
        const g = await geometry();
        await picture(route.key + '-after-' + width);
        assertGeometry(g, width);
        return g;
      });
    }
  }
  await check('unrelated-negative-control', async () => {
    await page.goto(unrelated.url, { waitUntil: 'networkidle' });
    const facts = await page.evaluate(() => ({
      gpp: document.querySelectorAll('[data-gpp-inbox-surface]').length,
      styles: [...document.styleSheets].filter(s => /srwf-gravity-flow-inbox/.test(s.href || '')).length,
      outer_page_heading: [...document.querySelectorAll('h1')].map(x => x.textContent.trim()) }));
    assert.equal(facts.gpp, 0); assert.equal(facts.styles, 0);
    return facts;
  });
  for (const route of routes) {
    await check('search-' + route.key, async () => {
      await page.setViewportSize({ width: 1440, height: 900 }); await openInbox(route);
      await waitCount(20);
      const input = page.locator(search);
      await input.fill('WU21 Alpha Form'); await input.dispatchEvent('keyup');
      await page.waitForFunction(sel => {
        const rs = [...document.querySelectorAll(sel)];
        return rs.length > 0 && rs.length < 20 && rs.every(n => n.textContent.includes('WU21 Alpha Form'));
      }, rows, { timeout: 18000 });
      const filtered = await page.locator(rows).count();
      await input.fill('WU21 DEFINITELY NO RESULT'); await input.dispatchEvent('keyup'); await waitCount(0);
      await input.fill(''); await input.dispatchEvent('keyup'); await waitCount(20);
      assert.equal(await input.count(), 1);
      return { filtered, no_result: 0, cleared: 20, native_search: true };
    });
    await check('sort-pager-' + route.key, async () => {
      await openInbox(route); await waitCount(20);
      const headers = page.locator('[data-js="gflow-inbox"] .ag-header-cell');
      let sort = null;
      for (let i = 0; i < await headers.count(); i++) {
        const cell = headers.nth(i);
        if (!(await cell.isVisible())) continue;
        await cell.click(); await page.waitForTimeout(200);
        const first = await cell.getAttribute('aria-sort');
        if (first && first !== 'none') {
          await cell.click(); await page.waitForTimeout(200);
          const second = await cell.getAttribute('aria-sort');
          assert.notEqual(first, second);
          sort = { column: await cell.getAttribute('col-id'), first, second };
          break;
        }
      }
      assert.ok(sort, 'No actual sortable native header');
      const next = page.locator('[data-js="gflow-inbox"] [ref="btNext"]');
      const prev = page.locator('[data-js="gflow-inbox"] [ref="btPrevious"]');
      assert.equal(await next.count(), 1); assert.equal(await prev.count(), 1);
      await next.click(); await waitCount(5);
      await prev.focus(); assert.ok(await prev.evaluate(n => n === document.activeElement));
      await page.keyboard.press('Enter'); await waitCount(20);
      return { sort, next_page: 5, previous_page: 20 };
    });
    await check('manual-refresh-' + route.key, async () => {
      await openInbox(route);
      const button = page.getByRole('button', { name: 'به‌روزرسانی کارهای من', exact: true });
      assert.equal(await button.count(), 1);
      assert.equal(await button.getAttribute('type'), 'button');
      const prior = page.url();
      await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), button.click()]);
      await page.locator(grid).waitFor({ timeout: 30000 });
      assert.equal(page.url(), prior);
      assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.type), 'reload');
      assert.equal(await page.locator(refresh).count(), 1);
      await page.goto(unrelated.url); await page.goBack({ waitUntil: 'networkidle' });
      await page.locator(grid).waitFor({ timeout: 30000 });
      assert.equal(await page.locator(refresh).count(), 1);
      return { reload: true, reentry: true, native_grid: true };
    });
  }
  // Real WU21 host data mutation, observed in AG Grid after genuine Gravity Flow polling.
  await check('live-refresh-shortcode', async () => {
    await openInbox(routes[0]); await waitCount(20);
    const before = hostRequests.length;
    let dynamic = null;
    try {
      dynamic = Number(control('add'));
      await waitId(dynamic, true);
      assert.equal(await page.locator(rows + '[row-id="' + dynamic + '"]').count(), 1);
    } finally { if (dynamic !== null) control('remove'); }
    await waitId(dynamic, false);
    const traffic = hostRequests.slice(before);
    assert.ok(traffic.some(r => r.status === 200), 'No genuine Gravity Flow changes response observed');
    return { dynamic_id: dynamic, added: true, removed: true, host_poll_responses: traffic.length };
  });
  // WU21 creates a different synthetic national ID for every real GFAPI entry.
  // The Inbox AG Grid row ID ties the clicked native link to that exact fixture
  // record; form titles are not authorization witnesses.
  const fixtureEntries = fixture.entry_records;
  assert.ok(Array.isArray(fixtureEntries) && fixtureEntries.length > 0, 'WU21 entry-specific fixtures unavailable');
  function assertProtectedWitnessVisible(text, witness) {
    assert.ok(typeof text === 'string' && text.includes(witness.national_id),
      'Authorized native Entry Detail did not expose the selected synthetic national ID ' + witness.national_id);
  }
  function assertProtectedWitnessAbsent(text, witness) {
    assert.ok(typeof text === 'string' && !text.includes(witness.national_id),
      'Unassigned viewer received the selected protected synthetic national ID ' + witness.national_id);
  }
  function expectOracleToReject(name, assertion) {
    assert.throws(assertion, { name: 'AssertionError' },
      'Authorization oracle failed to reject the ' + name + ' falsification');
    return { mutation: name, assertion_rejected: true };
  }
  let detail = null;
  await check('authorized-entry-navigation', async () => {
    await openInbox(routes[0]);
    const a = page.locator('[data-js="gflow-inbox"] .gflow-inbox__entry-cell-link').first();
    await a.waitFor({ state: 'visible', timeout: 30000 });
    const selectedId = Number(await a.evaluate(el => el.closest('.ag-row[row-id]')?.getAttribute('row-id')));
    const witness = fixtureEntries.find(entry => Number(entry.entry_id) === selectedId);
    assert.ok(witness && /^SYN-[AB]-\d{6}$/.test(witness.national_id),
      'Selected native Inbox row has no entry-specific WU21 synthetic witness: ' + selectedId);
    const href = await a.getAttribute('href');
    assert.ok(href && href.includes('view=entry') && href.includes('id=') && href.includes('lid='), 'Native detail link invalid');
    const target = new URL(href, page.url());
    assert.ok([target.searchParams.get('id'), target.searchParams.get('lid')].includes(String(selectedId)),
      'Native Entry Detail URL does not identify the selected WU21 entry');
    await Promise.all([page.waitForURL(/view=entry/, { timeout: 30000 }), a.click()]);
    assert.ok(page.url().includes('view=entry'));
    const operatorText = await page.locator('body').innerText();
    assertProtectedWitnessVisible(operatorText, witness);
    await page.waitForTimeout(100);
    await reconcileBlocksyUpstreamKnownErrors();
    assert.equal(
      results.page_errors.filter(item => item.scenario === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO).length,
      0,
      'Unverified or unexpected page error observed during authorized-entry-navigation'
    );
    const entryDetailDomDiagnostics = await page.evaluate(() => ({
      forms: [...document.querySelectorAll('form')].map(f => ({
        id: f.id || null,
        name: f.getAttribute('name'),
        action: f.getAttribute('action'),
        matches_gform_prefix: typeof f.id === 'string' && f.id.startsWith('gform_'),
        has_gform_fields: Boolean(f.querySelector('.gform_fields')),
        gform_fields_data_column_layout: f.querySelector('.gform_fields')?.getAttribute('data-column-layout') ?? null,
      })),
      total_gform_fields_in_document: document.querySelectorAll('.gform_fields').length,
      gpp_print_utility_present: document.querySelectorAll('[data-gpp-print-utility="dossier"]').length > 0,
      loaded_scripts: [...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')),
    }));
    const negativeA = [
      expectOracleToReject('authorized-content-missing', () => assertProtectedWitnessVisible('', witness)),
      expectOracleToReject('authorized-denial-page', () => assertProtectedWitnessVisible('Access denied', witness)),
    ];
    const scenarioUpstream = results.upstream_known_errors.filter(
      item => item.scenario === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO
    );
    detail = { url: page.url(), witness: { entry_id: selectedId, form_id: witness.form_id,
      national_id: witness.national_id }, protected_text_observed: true };
    return {
      destination: detail.url,
      native_click: true,
      witness: detail.witness,
      operator_protected_data_visible: true,
      entry_detail_client_script_clean: scenarioUpstream.length === 0,
      observed_upstream_known_error_count: scenarioUpstream.length,
      claim_boundary: scenarioUpstream.length > 0
        ? 'BOUNDED_URL_AND_PROTECTED_DOM_WITNESS_ONLY_UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_ERROR_PRESENT'
        : 'CLEAN_NAVIGATION_AND_CLIENT_RUNTIME',
      entry_detail_dom_diagnostics: entryDetailDomDiagnostics,
      falsification: negativeA,
    };
  });
  await check('permission-isolation', async () => {
    assert.ok(detail?.protected_text_observed, 'No authorized native Entry Detail content to test');
    const vctx = await browser.newContext({ locale: 'fa-IR' });
    try {
      await vctx.addCookies(auth('viewer'));
      const vp = await vctx.newPage();
      vp.on('pageerror', e => {
        results.page_errors.push({ scenario: 'permission-isolation', message: clip(e?.stack || e, 1600) });
      });
      const r = await vp.goto(detail.url, { waitUntil: 'networkidle' });
      const viewerText = await vp.locator('body').innerText();
      assertProtectedWitnessAbsent(viewerText, detail.witness);
      // Actual oracle falsification: a leaked national ID is fatal even if
      // neither form title appears. No successful host response is mocked.
      const leakedWithoutTitles = 'Synthetic entry protected value: ' + detail.witness.national_id;
      assert.ok(!leakedWithoutTitles.includes('WU21 Alpha Form') &&
        !leakedWithoutTitles.includes('WU21 Beta Form'));
      const negativeB = expectOracleToReject('viewer-data-leak-without-form-titles',
        () => assertProtectedWitnessAbsent(leakedWithoutTitles, detail.witness));
      const markers = await vp.locator('.gflow-inbox__entry-cell-link, [data-gpp-entry-detail-surface]').count();
      return { requested_url: detail.url, response_status: r?.status(), final_url: vp.url(),
        witness_entry_id: detail.witness.entry_id, protected_national_id_absent: true,
        detail_markers: markers, falsification: negativeB };
    } finally { await vctx.close(); }
  }, !detail);
  await check('keyboard-action-accessibility', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await openInbox(routes[0]);
    const button = page.locator(refresh);
    assert.equal(await button.count(), 1);
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    let tabs = 0, reached = false;
    for (; tabs < 160; tabs++) {
      await page.keyboard.press('Tab');
      if (await button.evaluate(n => n === document.activeElement)) { reached = true; break; }
    }
    assert.ok(reached, 'Native keyboard Tab did not reach refresh action');
    const style = await button.evaluate(n => ({ visible: n.matches(':focus-visible'),
      outline: getComputedStyle(n).outlineStyle, width: getComputedStyle(n).outlineWidth }));
    assert.ok(style.visible && style.outline !== 'none' && Number.parseFloat(style.width) > 0);
    return { tab_stops: tabs + 1, focus: style, accessible_name: await button.getAttribute('aria-label') };
  });
  if (detail?.url) {
    results.pageerror_negative_control = await provePageErrorGateStaysFatal(
      ctx,
      detail.url,
      'BLOCKSY_EXTENDED_QUALIFICATION'
    );
  }
  results.run_finished = true; // Only after the final intended scenario returns.
} catch (error) {
  results.errors.push({ id: 'execution', error: clip(error?.stack || error, 3000) });
} finally {
  const assetFlush = await reconcileBlocksyUpstreamKnownErrors();
  results.upstream_asset_responses = assetFlush.observations;
  const unverifiedRemaining = results.upstream_known_errors.filter(
    item => !Object.hasOwn(item, 'browser_response_sha256') ||
      item.browser_response_sha256 !== item.local_asset_sha256
  );
  if (unverifiedRemaining.length > 0) {
    results.upstream_known_errors = results.upstream_known_errors.filter(
      item => !unverifiedRemaining.includes(item)
    );
    results.page_errors.push({
      scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
      message: 'Upstream GF script HTTP response SHA-256 missing or mismatched installed disk SHA-256: ' +
        JSON.stringify({ parityMismatches: assetFlush.parityMismatches }),
    });
  }
  try {
    await browser.close();
  } catch (error) {
    results.errors.push({ id: 'browser-close', error: clip(error?.stack || error, 2000) });
  }
  for (const err of results.page_errors) {
    results.errors.push({ id: err.scenario || 'unattributed', error: 'Uncaught browser page exception: ' + err.message });
    const record = results.cases.find(r => r.id === err.scenario);
    if (record) record.status = 'FAIL';
  }
  if (results.upstream_known_errors.length > 0) {
    const navRecord = results.cases.find(r => r.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
    if (navRecord?.observations && typeof navRecord.observations === 'object') {
      navRecord.observations.entry_detail_client_script_clean = false;
      navRecord.observations.observed_upstream_known_error_count = results.upstream_known_errors.length;
      navRecord.observations.claim_boundary =
        'BOUNDED_URL_AND_PROTECTED_DOM_WITNESS_ONLY_UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_ERROR_PRESENT';
    }
    results.qualification_limitations.push({
      code: 'UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_DEFECT_ISOLATED',
      upstream_error_code: UPSTREAM_GF_KNOWN_ERROR,
      affected_scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
      occurrences: results.upstream_known_errors.length,
      clean_entry_detail_client_js_proven: false,
      upstream_known_error_not_treated_as_navigation_or_authorization_proof: true,
      navigation_and_authorization_claim_scope:
        'Observed native link navigation to ?view=entry, rendered protected national-ID witness for authorized operator, and non-disclosure to unassigned viewer. The isolated upstream Gravity Forms scripts-theme.min.js .gform_fields null-dereference is NOT treated as navigation or authorization proof, and error-free Entry Detail client-script execution remains unproven on this host.',
    });
  }
  results.polling = hostRequests;
  results.summary = { PASS: results.cases.filter(r => r.status === 'PASS').length,
    FAIL: results.cases.filter(r => r.status === 'FAIL').length,
    NOT_PROVEN: results.cases.filter(r => r.status === 'NOT_PROVEN').length };
  const hasUpstreamLimitation = results.upstream_known_errors.length > 0;
  const noUnexpectedErrors = results.errors.length === 0 && results.page_errors.length === 0;
  results.runtime_health = {
    application_scenarios_passed: false,
    unclassified_page_error_count: results.page_errors.length,
    upstream_known_error_count: results.upstream_known_errors.length,
    entry_detail_client_script_clean: results.page_errors.length === 0 && !hasUpstreamLimitation,
    complete_runtime_health_proven: noUnexpectedErrors && !hasUpstreamLimitation,
    qualification_claim_scope: !noUnexpectedErrors
      ? 'QUALIFICATION_FAILED'
      : hasUpstreamLimitation
        ? 'APPLICATION_SCENARIOS_PASSED_WITH_ISOLATED_UPSTREAM_GF_ENTRY_DETAIL_LIMITATION'
        : 'APPLICATION_SCENARIOS_AND_CLEAN_CLIENT_RUNTIME',
  };
  const completion = inspectCaseCompletion(results);
  results.runtime_health.application_scenarios_passed = noUnexpectedErrors && completion.complete;
  results.runtime_health.complete_runtime_health_proven =
    noUnexpectedErrors && completion.complete && !hasUpstreamLimitation;
  if (!completion.complete) {
    results.runtime_health.qualification_claim_scope = 'QUALIFICATION_FAILED';
  }
  results.completeness = completion;
  results.status = results.errors.length || results.page_errors.length ? 'FAIL' :
    completion.complete ? 'PASS' : 'QUALIFICATION_INCOMPLETE';
  const suffix = env.GPP_BLOCKSY_INJECT_SOURCE_PROBE_FAILURE === '1' ? '-source-negative' : '';
  fs.writeFileSync(path.join(out, 'blocksy-extended-qualification' + suffix + '.json'),
    JSON.stringify(results, null, 2) + '\n');
  console.log('BLOCKSY_QUALIFICATION_RESULT ' + JSON.stringify({
    status: results.status,
    summary: results.summary,
    complete: completion.complete,
    runtime_health: results.runtime_health,
    qualification_limitations_count: results.qualification_limitations.length,
    errors: completion.problems,
  }));
}
if (results.status !== 'PASS') process.exitCode = 1;
