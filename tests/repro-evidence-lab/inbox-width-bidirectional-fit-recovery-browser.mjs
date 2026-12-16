// Authentic WU21 browser regression for SRWF Inbox bidirectional viewport-fit recovery.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { artifactDir, wpCli, wpPath, repoRoot, login, waitForGrid } from './inbox-visual-design-v2-browser-lib.mjs';

if (!artifactDir || !wpCli || !wpPath || !repoRoot) throw new Error('Pinned WU21 lab required');
const fixture = JSON.parse(fs.readFileSync(path.join(artifactDir, 'fixture-manifest.json')));
const form = fixture.forms.find(item => item.key === 'alpha');
if (!form) throw new Error('WU21 alpha form missing');
const ids = ['id', 'date_created', String(form.school_field_id), String(form.national_id_field_id), String(form.first_name_field_id)];
const mu = path.join(wpPath, 'wp-content/mu-plugins/inbox-width-candidate-d-mu.php');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const result = {
  schema_version: 3,
  repo_head: process.env.GPP_WU21_REPOSITORY_SHA,
  mode: 'PRODUCTION_BIDIRECTIONAL_VIEWPORT_FIT_RECOVERY',
  runtime: JSON.parse(fs.readFileSync(path.join(artifactDir, 'runtime.json'))),
  routes: [],
  page_errors: [],
  remaining_not_proven: [],
};

assert.match(process.env.WU21_FLOW_SHA256 || '', /^[a-f0-9]{64}$/);
assert.equal(hash(process.env.WU21_FLOW_ZIP), process.env.WU21_FLOW_SHA256);
const bundle = path.join(wpPath, 'wp-content/plugins/gravityflow/assets/js/dist/common-inbox.4181e438e8373cc50e14.js');
const originalBundle = hash(bundle);
assert.equal(originalBundle, 'f5866f71b6cf2dabf62f586998eddc382a2a6a49801ccee7e87536043acfbce4');

let wpEvalSequence = 0;
function wp(code) {
  const script = path.join(artifactDir, `bidirectional-fit-wp-eval-${process.pid}-${++wpEvalSequence}.php`);
  fs.writeFileSync(script, `<?php\n${code}\n`);
  let command;
  try {
    command = spawnSync('php', [wpCli, `--path=${wpPath}`, 'eval-file', script], {encoding: 'utf8'});
  } finally {
    fs.rmSync(script, {force: true});
  }
  if (command.error) throw command.error;
  if (command.status !== 0) throw new Error(`WP-CLI eval-file failed status=${command.status}\n${command.stderr || ''}\n${command.stdout || ''}`);
  return (command.stdout || '').trim();
}

function nonWidth(state) { return state.map(({width, ...rest}) => rest); }
function widths(state) { return state.map(column => ({colId: String(column.colId), width: Number(column.width)})); }
function sizeFitEvents(snapshot) { return snapshot.resize_events.filter(event => event.source === 'sizeColumnsToFit' && event.finished === true); }
function assertWidthsClose(actual, expected, label, tolerance = 1) {
  assert.deepEqual(actual.map(item => item.colId), expected.map(item => item.colId), `${label}: column identities changed`);
  for (let index = 0; index < actual.length; index += 1) {
    assert.ok(Math.abs(actual[index].width - expected[index].width) <= tolerance,
      `${label}: ${actual[index].colId} width ${actual[index].width} != ${expected[index].width}`);
  }
}

async function snapshot(page, gridId) {
  return page.evaluate(({gridId, formId}) => {
    const root = document.querySelector('[data-gpp-inbox-surface="gravity_flow.inbox"] [data-js="gflow-inbox"]');
    const center = root?.querySelector('.ag-center-cols-viewport');
    const report = window.__gppWidthQualification;
    const production = window.__gppCandidateCProduction;
    const state = window.__gppWidthControl?.inspect()?.state || null;
    const provenanceKey = `gpp:srwf-inbox-fit:v1:${formId}:${gridId}`;
    const parse = raw => {
      if (!raw) return null;
      try { return JSON.parse(raw); } catch (error) { return {parse_error: String(error)}; }
    };
    const displayed = state?.filter(column => !column.hide) || [];
    return {
      grid_id: gridId,
      profile: Boolean(root),
      center: center ? {clientWidth: center.clientWidth, scrollWidth: center.scrollWidth} : null,
      displayed_width: displayed.reduce((sum, column) => sum + Number(column.width || 0), 0),
      state,
      native_saved: parse(localStorage.getItem(gridId)),
      provenance: parse(localStorage.getItem(provenanceKey)),
      production: production ? JSON.parse(JSON.stringify(production)) : null,
      resize_events: report?.resize_events ? JSON.parse(JSON.stringify(report.resize_events)) : [],
      controls: window.__gppWidthControl?.trace ? JSON.parse(JSON.stringify(window.__gppWidthControl.trace)) : [],
      rows: root ? root.querySelectorAll('.ag-center-cols-container .ag-row').length : null,
      pager_text: root?.querySelector('.ag-paging-panel')?.textContent?.replace(/\s+/g, ' ').trim() || null,
      header_ids: root ? [...root.querySelectorAll('.ag-header-cell[col-id]')].map(node => node.getAttribute('col-id')) : [],
      native_scrollbars: root ? root.querySelectorAll('.ag-body-horizontal-scroll').length : 0,
    };
  }, {gridId, formId: form.form_id});
}

async function settle(page, ms = 500) { await page.waitForTimeout(ms); }

async function cleanStorageAndReload(page, gridId) {
  await page.evaluate(({gridId, formId}) => {
    localStorage.removeItem(gridId);
    localStorage.removeItem(`gpp:srwf-inbox-fit:v1:${formId}:${gridId}`);
  }, {gridId, formId: form.form_id});
  await page.reload({waitUntil: 'networkidle'});
  await waitForGrid(page);
  await settle(page);
}

async function establishNativePersistedWideState(page, gridId, state, label) {
  const accepted = await page.evaluate(({label, state}) => window.__gppWidthControl.run(label, state), {label, state});
  assert.equal(accepted, true, `${label}: public applyColumnState fixture was rejected`);
  await settle(page, 250);
  const saved = await page.evaluate(id => {
    const raw = localStorage.getItem(id);
    return raw ? JSON.parse(raw) : null;
  }, gridId);
  assert.ok(Array.isArray(saved), `${label}: Gravity Flow did not persist the public current-state application`);
  assert.deepEqual(nonWidth(saved), nonWidth(state), `${label}: native persistence changed non-width state`);
  assertWidthsClose(widths(saved), widths(state), `${label}: persisted wide state`);
  return {
    method: 'public_columnApi_applyColumnState_current_state_then_native_persistence',
    control_label: label,
    state: saved,
  };
}

async function legacyV040RegressionControl(page, context) {
  const productionAsset = path.join(repoRoot, 'assets/js/srwf-gravity-flow-inbox-initial-geometry-guard.js');
  const legacyAsset = path.join(repoRoot, 'tests/repro-evidence-lab/fixtures/srwf-gravity-flow-inbox-initial-geometry-guard-v0.4.0.js');
  const currentBytes = fs.readFileSync(productionAsset);
  const legacyBytes = fs.readFileSync(legacyAsset);
  assert.notEqual(hash(productionAsset), hash(legacyAsset), 'legacy mutation fixture unexpectedly equals repaired production source');
  const evidence = {route: context.kind, legacy_asset_sha256: hash(legacyAsset), checkpoints: {}};
  result.v040_negative_control = evidence;

  try {
    fs.writeFileSync(productionAsset, legacyBytes);
    await page.setViewportSize({width: 1920, height: 900});
    const url = new URL(context.url);
    url.searchParams.set('width_lab_discriminator', '1');
    await page.goto(url.toString(), {waitUntil: 'networkidle'});
    await waitForGrid(page);
    const gridId = await page.locator('[data-js="gflow-inbox"]').getAttribute('data-grid-id');
    await cleanStorageAndReload(page, gridId);
    evidence.checkpoints.wide = await snapshot(page, gridId);
    assert.ok(Math.abs(evidence.checkpoints.wide.displayed_width - evidence.checkpoints.wide.center.clientWidth) <= 2,
      'v0.4.0 control did not begin from a fitted 1920 baseline');

    // The synthetic WU21 host does not persist its clean startup fit by itself.
    // Establish the Owner-observed precondition through the public AG Grid state
    // API and prove Gravity Flow itself persisted that exact native state.
    evidence.persisted_wide_precondition = await establishNativePersistedWideState(
      page, gridId, evidence.checkpoints.wide.state, 'v040_owner_sequence_wide_persisted_state'
    );

    await page.setViewportSize({width: 1680, height: 900});
    await settle(page, 300);
    evidence.checkpoints.narrow_live = await snapshot(page, gridId);
    assert.ok(evidence.checkpoints.narrow_live.center.scrollWidth > evidence.checkpoints.narrow_live.center.clientWidth,
      'v0.4.0 control did not expose the expected live narrow overflow');

    await page.reload({waitUntil: 'networkidle'});
    await waitForGrid(page);
    await settle(page);
    evidence.checkpoints.narrow_reload = await snapshot(page, gridId);
    evidence.narrow_normalization = {
      gpp_repair_count: evidence.checkpoints.narrow_reload.production?.repair_count || 0,
      size_columns_to_fit_events: sizeFitEvents(evidence.checkpoints.narrow_reload).length,
    };
    assert.ok(evidence.checkpoints.narrow_reload.center.scrollWidth - evidence.checkpoints.narrow_reload.center.clientWidth <= 1,
      'v0.4.0 control did not reach fitted 1680 geometry');
    assert.equal(sizeFitEvents(evidence.checkpoints.narrow_reload).length, 1,
      'v0.4.0 control did not execute exactly one public sizeColumnsToFit normalization');
    assertWidthsClose(widths(evidence.checkpoints.narrow_reload.native_saved), widths(evidence.checkpoints.narrow_reload.state),
      'v0.4.0 native persistence after narrow fit');
    const narrowWidths = widths(evidence.checkpoints.narrow_reload.state);

    await page.setViewportSize({width: 1920, height: 900});
    await page.reload({waitUntil: 'networkidle'});
    await waitForGrid(page);
    await settle(page);
    evidence.checkpoints.wide_reload = await snapshot(page, gridId);
    assert.equal(evidence.checkpoints.wide_reload.production?.repair_count || 0, 0,
      'v0.4.0 negative control unexpectedly performed grow recovery');
    assertWidthsClose(widths(evidence.checkpoints.wide_reload.state), narrowWidths,
      'v0.4.0 negative control narrow widths after direct wide reload');
    evidence.stranded_blank_px = evidence.checkpoints.wide_reload.center.clientWidth - evidence.checkpoints.wide_reload.displayed_width;
    assert.ok(evidence.stranded_blank_px >= 24,
      `v0.4.0 negative control did not reproduce stranded blank width: ${evidence.stranded_blank_px}`);
    evidence.status = 'EXPECTED_FAILURE_REPRODUCED';
    return evidence;
  } finally {
    fs.writeFileSync(productionAsset, currentBytes);
  }
}

// Validate the observed record against the same snapshot's admitted geometry.
function assertMatchingFitProvenance(checkpoint, gridId, label) {
  const record = checkpoint.provenance;
  assert.ok(record && record.v === 1 && record.kind === 'auto_fit', label + ': valid auto-fit record required');
  assert.equal(String(record.form_id), String(form.form_id), label + ': provenance form identity');
  assert.equal(record.grid_id, gridId, label + ': provenance grid identity');
  assert.ok(Array.isArray(record.column_ids), label + ': provenance column identities required');
  assert.deepEqual(record.column_ids.map(String).sort(), ids.slice().sort(), label + ': admitted provenance column shape');
  assert.ok(Array.isArray(record.displayed) && record.displayed.length > 0, label + ': displayed signature required');
  assert.ok(record.displayed.every(column => Number.isFinite(column.width) && column.width > 0), label + ': valid fitted widths required');
  const actual = checkpoint.state.filter(column => !column.hide);
  assertWidthsClose(record.displayed.map(column => ({colId: String(column.id), width: column.width})), widths(actual), label + ': provenance-to-live widths');
  assert.ok(Number.isFinite(record.usable_width) && record.usable_width > 0, label + ': valid usable width required');
  assert.ok(Math.abs(record.usable_width - checkpoint.center.clientWidth) <= 1, label + ': provenance-to-live usable width');
}

// Independent user-path contract control. Observe actual native persistence
// with the existing snapshot helper; do not intercept browser storage or
// replace native callbacks. The new document starts at the wider viewport.
async function interruptedFitContract(browser, context) {
  const evidence = {route: context.kind, status: 'NOT_PROVEN', checkpoints: {}};
  result.interrupted_fit_contract = evidence;
  let isolatedContext;
  try {
    isolatedContext = await browser.newContext({viewport: {width: 1920, height: 900}});
    const first = await isolatedContext.newPage();
    first.on('pageerror', error => result.page_errors.push(String(error)));
    await login(first);
    const url = new URL(context.url);
    url.searchParams.set('width_lab_discriminator', '1');
    await first.goto(url.toString(), {waitUntil: 'networkidle'});
    await waitForGrid(first);
    const gridId = await first.locator('[data-js="gflow-inbox"]').getAttribute('data-grid-id');
    assert.ok(gridId, 'Interrupted-fit control requires the admitted native grid');
    await cleanStorageAndReload(first, gridId);
    const wide = evidence.checkpoints.wide = await snapshot(first, gridId);
    await establishNativePersistedWideState(first, gridId, wide.state, 'interrupted_fit_wide_native_precondition');
    await first.setViewportSize({width: 1680, height: 900});
    await settle(first, 350);
    await first.reload({waitUntil: 'networkidle'});
    await waitForGrid(first);
    await settle(first);
    const narrow = evidence.checkpoints.narrow = await snapshot(first, gridId);
    assert.ok(narrow.provenance, 'Interrupted-fit control requires observed narrow auto-fit provenance');
    assertMatchingFitProvenance(narrow, gridId, 'Interrupted-fit narrow baseline');
    assertWidthsClose(widths(narrow.native_saved), widths(narrow.state), 'Interrupted-fit persisted narrow prerequisite');
    assert.ok(Math.abs(narrow.displayed_width - narrow.center.clientWidth) <= 2, 'Interrupted-fit narrow prerequisite must actually fit');
    const next = await isolatedContext.newPage();
    next.on('pageerror', error => result.page_errors.push(String(error)));
    await next.setViewportSize({width: 1920, height: 900});
    await first.bringToFront();
    const beforeFits = sizeFitEvents(narrow).length;
    await first.setViewportSize({width: 1840, height: 900});
    await first.waitForFunction(count => (window.__gppWidthQualification?.resize_events || [])
      .filter(event => event.source === 'sizeColumnsToFit' && event.finished === true).length > count,
      beforeFits, {timeout: 5000});
    const live = evidence.checkpoints.live_fit_before_navigation = await snapshot(first, gridId);
    assert.ok(live.displayed_width >= narrow.displayed_width + 24, 'Independent live fit did not advance actual geometry');
    assertWidthsClose(widths(live.native_saved), widths(narrow.state), 'Independent interruption must observe the older native save while the new fit is live');
    assert.notDeepEqual(widths(live.state), widths(narrow.state), 'Independent interruption must observe distinct fitted widths');
    assertMatchingFitProvenance(live, gridId, 'Interrupted-fit new live provenance');
    assert.ok(live.provenance.usable_width >= narrow.provenance.usable_width + 24, 'Interrupted-fit provenance did not advance with live geometry');
    evidence.native_lag_observed = true;
    await first.close();
    await next.goto(url.toString(), {waitUntil: 'networkidle'});
    await waitForGrid(next);
    await settle(next);
    assert.equal(await next.locator('[data-js="gflow-inbox"]').getAttribute('data-grid-id'), gridId, 'Independent load changed grid identity');
    const restored = evidence.checkpoints.independent_wide_load = await snapshot(next, gridId);
    const nativeRestore = restored.resize_events.find(event => event.source === 'api' && event.finished === true);
    assert.ok(nativeRestore && Array.isArray(nativeRestore.state), 'Independent load lacks actual native restore evidence');
    assertWidthsClose(widths(nativeRestore.state), widths(narrow.state), 'Independent load must actually restore the older saved widths');
    evidence.interrupted_state_reached = true;
    evidence.status = 'REACHED';
    assert.ok(Math.abs(restored.displayed_width - restored.center.clientWidth) <= 2, 'Interrupted auto-fit recovery left unused width on independent wider load');
    assert.ok(restored.provenance && restored.provenance.usable_width > narrow.provenance.usable_width, 'Interrupted recovery must retain valid advanced fit provenance');
    assertMatchingFitProvenance(restored, gridId, 'Interrupted-fit independent wider-load provenance');
    assert.deepEqual(nonWidth(restored.state), nonWidth(narrow.state), 'Interrupted recovery changed non-width state');
    evidence.status = 'PASS';
  } catch (error) {
    evidence.failure = String(error?.stack || error);
    if (evidence.interrupted_state_reached) evidence.status = 'FAIL';
  } finally {
    if (isolatedContext) await isolatedContext.close();
  }
  return evidence;
}

async function routeSequence(page, context) {
  const evidence = {route: context.kind, checkpoints: {}};
  result.routes.push(evidence);
  await page.setViewportSize({width: 1920, height: 900});
  const url = new URL(context.url);
  url.searchParams.set('width_lab_discriminator', '1');
  await page.goto(url.toString(), {waitUntil: 'networkidle'});
  await waitForGrid(page);
  let gridId = await page.locator('[data-js="gflow-inbox"]').getAttribute('data-grid-id');
  assert.ok(gridId, `${context.kind}: native grid id missing`);
  await cleanStorageAndReload(page, gridId);
  gridId = await page.locator('[data-js="gflow-inbox"]').getAttribute('data-grid-id');

  const wide = evidence.checkpoints.wide_baseline = await snapshot(page, gridId);
  assert.equal(wide.profile, true, `${context.kind}: authorized wrapper missing`);
  assert.ok(wide.center && wide.center.scrollWidth - wide.center.clientWidth <= 1, `${context.kind}: fresh 1920 baseline overflows`);
  assert.ok(Math.abs(wide.displayed_width - wide.center.clientWidth) <= 2, `${context.kind}: fresh 1920 columns do not use available width`);
  assert.ok(wide.provenance, `${context.kind}: native startup size-to-fit provenance was not captured`);
  assert.equal(sizeFitEvents(wide).length, 1, `${context.kind}: fresh startup did not expose exactly one native sizeColumnsToFit event`);
  assert.equal(wide.production?.repair_count || 0, 0, `${context.kind}: fresh native startup fit was incorrectly counted as a GPP repair`);
  assert.ok(Math.abs(wide.provenance.usable_width - wide.center.clientWidth) <= 1, `${context.kind}: wide native provenance width mismatch`);
  assert.deepEqual(wide.header_ids, ids, `${context.kind}: admitted column identity/order changed`);
  assert.equal(wide.native_scrollbars, 1, `${context.kind}: native scrollbar topology changed`);
  const baselineNonWidth = nonWidth(wide.state);
  const baselineRows = wide.rows;
  const baselinePager = wide.pager_text;

  evidence.persisted_wide_precondition = await establishNativePersistedWideState(
    page, gridId, wide.state, `${context.kind}_owner_sequence_wide_persisted_state`
  );

  const repairsAtWide = wide.production?.repair_count || 0;
  await page.setViewportSize({width: 1680, height: 900});
  await settle(page, 350);
  const narrowLive = evidence.checkpoints.wide_to_narrow_live = await snapshot(page, gridId);
  assert.equal(narrowLive.production?.repair_count || 0, repairsAtWide, `${context.kind}: live shrink triggered GPP fit`);
  assert.ok(narrowLive.center.scrollWidth > narrowLive.center.clientWidth, `${context.kind}: live shrink did not preserve temporary native overflow control`);
  assert.deepEqual(nonWidth(narrowLive.state), baselineNonWidth, `${context.kind}: live shrink changed non-width state`);

  await page.reload({waitUntil: 'networkidle'});
  await waitForGrid(page);
  await settle(page);
  const narrowReload = evidence.checkpoints.narrow_reload_normalization = await snapshot(page, gridId);
  const narrowRepairCount = narrowReload.production?.repair_count || 0;
  assert.ok(narrowRepairCount >= 0 && narrowRepairCount <= 1, `${context.kind}: narrow reload repeated GPP normalization`);
  assert.equal(sizeFitEvents(narrowReload).length, 1, `${context.kind}: narrow reload did not perform exactly one native/GPP sizeColumnsToFit normalization`);
  assert.ok(narrowReload.center.scrollWidth - narrowReload.center.clientWidth <= 1, `${context.kind}: narrow reload left fit-capable overflow`);
  assert.ok(narrowReload.provenance, `${context.kind}: narrow auto-fit provenance missing`);
  assert.ok(Math.abs(narrowReload.provenance.usable_width - narrowReload.center.clientWidth) <= 1, `${context.kind}: provenance usable width does not bind to fitted viewport`);
  assertWidthsClose(widths(narrowReload.native_saved), widths(narrowReload.state), `${context.kind}: native persistence after narrow fit`);
  assert.deepEqual(nonWidth(narrowReload.state), baselineNonWidth, `${context.kind}: narrow fit changed non-width state`);
  evidence.narrow_normalization_owner = narrowRepairCount === 1 ? 'GPP_INITIAL_OVERFLOW_GUARD' : 'NATIVE_HOST_SIZE_TO_FIT';

  const narrowWidths = widths(narrowReload.state);
  await page.setViewportSize({width: 1760, height: 900});
  await page.setViewportSize({width: 1840, height: 900});
  await page.setViewportSize({width: 1920, height: 900});
  await settle(page, 550);
  const wideLive = evidence.checkpoints.narrow_fitted_to_wide_live = await snapshot(page, gridId);
  assert.equal(wideLive.production?.repair_count || 0, narrowRepairCount + 1, `${context.kind}: bounded live grow recovery did not execute exactly once`);
  assert.ok(wideLive.center.scrollWidth - wideLive.center.clientWidth <= 1, `${context.kind}: live grow left horizontal overflow`);
  assert.ok(Math.abs(wideLive.displayed_width - wideLive.center.clientWidth) <= 2, `${context.kind}: live grow left stranded blank width`);
  assert.notDeepEqual(widths(wideLive.state), narrowWidths, `${context.kind}: live grow did not change narrow fitted widths`);
  assert.ok(wideLive.provenance && wideLive.provenance.usable_width > narrowReload.provenance.usable_width, `${context.kind}: live grow provenance was not advanced`);
  assert.deepEqual(nonWidth(wideLive.state), baselineNonWidth, `${context.kind}: live grow changed non-width state`);

  await page.setViewportSize({width: 1680, height: 900});
  await settle(page, 300);
  await page.reload({waitUntil: 'networkidle'});
  await waitForGrid(page);
  await settle(page);
  const narrowAgain = evidence.checkpoints.narrow_again_before_direct_reload = await snapshot(page, gridId);
  const narrowAgainRepairCount = narrowAgain.production?.repair_count || 0;
  assert.ok(narrowAgainRepairCount >= 0 && narrowAgainRepairCount <= 1, `${context.kind}: second narrow reload repeated normalization`);
  assert.equal(sizeFitEvents(narrowAgain).length, 1, `${context.kind}: second narrow reload lacked one sizeColumnsToFit normalization`);
  assert.ok(narrowAgain.provenance, `${context.kind}: second narrow provenance missing`);
  const directNarrowWidths = widths(narrowAgain.state);

  await page.setViewportSize({width: 1920, height: 900});
  await page.reload({waitUntil: 'networkidle'});
  await waitForGrid(page);
  await settle(page);
  const directWide = evidence.checkpoints.narrow_fitted_to_wide_reload = await snapshot(page, gridId);
  assert.equal(directWide.production?.repair_count || 0, 1, `${context.kind}: direct wide reload did not perform one provenance-gated grow recovery`);
  assert.ok(directWide.center.scrollWidth - directWide.center.clientWidth <= 1, `${context.kind}: direct wide reload overflowed`);
  assert.ok(Math.abs(directWide.displayed_width - directWide.center.clientWidth) <= 2, `${context.kind}: direct wide reload remained stranded at narrow geometry`);
  assert.notDeepEqual(widths(directWide.state), directNarrowWidths, `${context.kind}: direct wider reload kept narrow widths`);
  assert.ok(directWide.provenance && directWide.provenance.usable_width > narrowAgain.provenance.usable_width, `${context.kind}: direct wide provenance was not advanced`);
  assert.deepEqual(nonWidth(directWide.state), baselineNonWidth, `${context.kind}: direct wide recovery changed non-width state`);

  await page.setViewportSize({width: 1680, height: 900});
  await settle(page, 300);
  await page.reload({waitUntil: 'networkidle'});
  await waitForGrid(page);
  await settle(page);
  const manualStart = evidence.checkpoints.manual_control_narrow_start = await snapshot(page, gridId);
  assert.ok(manualStart.provenance, `${context.kind}: manual control lacks starting auto-fit provenance`);

  const resizeHandle = page.locator('[data-js="gflow-inbox"] .ag-header-cell[col-id="date_created"] .ag-header-cell-resize').first();
  const point = await resizeHandle.evaluate(node => {
    const box = node.getBoundingClientRect();
    for (const fraction of [.1, .25, .4, .6, .8, .9]) {
      const x = box.x + box.width * fraction;
      const y = box.y + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === node || node.contains(hit))) return {x, y};
    }
    return null;
  });
  assert.ok(point, `${context.kind}: manual resize handle not hittable`);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 90, point.y, {steps: 8});
  await page.mouse.up();
  await settle(page, 250);
  const afterManual = evidence.checkpoints.manual_after_drag = await snapshot(page, gridId);
  assert.equal(afterManual.provenance, null, `${context.kind}: manual drag did not revoke GPP provenance`);
  assert.ok(afterManual.resize_events.some(event => event.source === 'uiColumnDragged' && event.finished === true), `${context.kind}: authentic manual uiColumnDragged control missing`);
  const manualWidths = widths(afterManual.state);
  assert.notDeepEqual(manualWidths, widths(manualStart.state), `${context.kind}: manual drag did not change widths`);
  assertWidthsClose(widths(afterManual.native_saved), manualWidths, `${context.kind}: native manual width persistence`);
  const repairsAfterManual = afterManual.production?.repair_count || 0;

  await page.setViewportSize({width: 1920, height: 900});
  await settle(page, 550);
  const manualWideLive = evidence.checkpoints.manual_then_wide_live = await snapshot(page, gridId);
  assert.equal(manualWideLive.production?.repair_count || 0, repairsAfterManual, `${context.kind}: live grow overrode manual widths`);
  assertWidthsClose(widths(manualWideLive.state), manualWidths, `${context.kind}: manual widths after live grow`);

  await page.reload({waitUntil: 'networkidle'});
  await waitForGrid(page);
  await settle(page);
  const manualWideReload = evidence.checkpoints.manual_then_wide_reload = await snapshot(page, gridId);
  assert.equal(manualWideReload.production?.repair_count || 0, 0, `${context.kind}: wide reload overrode manual widths without GPP provenance`);
  assertWidthsClose(widths(manualWideReload.state), manualWidths, `${context.kind}: manual widths after wide reload`);
  assert.equal(manualWideReload.provenance, null, `${context.kind}: manual reload recreated provenance without a native/GPP fit`);

  // Minimum-impossible widths remain native horizontal-scroll territory.
  for (const viewportWidth of [390, 320]) {
    await page.setViewportSize({width: viewportWidth, height: 900});
    await page.reload({waitUntil: 'networkidle'});
    await waitForGrid(page);
    await settle(page);
    const minimumOverflow = evidence.checkpoints[`minimum_overflow_${viewportWidth}`] = await snapshot(page, gridId);
    assert.equal(minimumOverflow.production?.repair_count || 0, 0, `${context.kind}: ${viewportWidth}px minimum overflow triggered a GPP fit`);
    assert.ok(minimumOverflow.center.scrollWidth > minimumOverflow.center.clientWidth, `${context.kind}: ${viewportWidth}px legitimate horizontal overflow was removed`);
    assert.equal(minimumOverflow.provenance, null, `${context.kind}: ${viewportWidth}px minimum overflow manufactured GPP provenance`);
  }

  for (const [name, checkpoint] of Object.entries(evidence.checkpoints)) {
    assert.equal(checkpoint.rows, baselineRows, `${context.kind}/${name}: row count changed`);
    assert.equal(checkpoint.pager_text, baselinePager, `${context.kind}/${name}: pager changed`);
    assert.deepEqual(checkpoint.state.map(column => String(column.colId)), ids, `${context.kind}/${name}: Grid state column identities/order changed`);
    assert.ok(checkpoint.state.every(column => column.hide !== true), `${context.kind}/${name}: Grid state unexpectedly hid an admitted column`);
    const renderedCanonicalOrder = ids.filter(id => checkpoint.header_ids.includes(id));
    assert.deepEqual(checkpoint.header_ids, renderedCanonicalOrder, `${context.kind}/${name}: rendered header virtualization exposed an unexpected column/order`);
    assert.ok(checkpoint.header_ids.length > 0, `${context.kind}/${name}: rendered header virtualization produced no admitted header cells`);
    assert.equal(checkpoint.native_scrollbars, 1, `${context.kind}/${name}: native scrollbar count changed`);
  }

  evidence.status = 'PASS';
  return evidence;
}

let browser;
let pages = [];
try {
  const attrs = {selectedFormsJson: JSON.stringify([{value: form.form_id}])};
  pages = JSON.parse(wp(`$items=array();foreach(array('shortcode'=>'[gravityflow page="inbox" form="${form.form_id}"]','block'=>'<!-- wp:gravityflow/inbox ${JSON.stringify(attrs)} /-->') as $kind=>$content){$id=wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'Bidirectional fit '.$kind,'post_content'=>wp_slash($content)),true);if(is_wp_error($id))throw new RuntimeException($id->get_error_message());$items[]=array('id'=>(int)$id,'kind'=>$kind,'url'=>get_permalink($id));}echo wp_json_encode($items);`));
  wp(`update_option('gpp_width_candidate_d_lab',array('pages'=>${JSON.stringify(pages.map(page => page.id))},'observer_path'=>${JSON.stringify(path.join(repoRoot, 'tests/repro-evidence-lab/inbox-width-candidate-d-observer.js'))},'accepted_ids'=>${JSON.stringify(ids)},'control_state'=>array()),false);`);
  fs.copyFileSync(path.join(repoRoot, 'tests/repro-evidence-lab/inbox-width-candidate-d-mu.php'), mu);

  process.env.IVD2_ADMIN_USER = fixture.operator.login;
  process.env.IVD2_ADMIN_PASSWORD = 'wu21-bootstrap-pass-2026';
  browser = await chromium.launch({headless: true});
  const page = await browser.newPage({viewport: {width: 1920, height: 900}});
  page.on('pageerror', error => result.page_errors.push(String(error)));
  await login(page);

  await legacyV040RegressionControl(page, pages.find(item => item.kind === 'shortcode'));
  const interruptedFit = await interruptedFitContract(browser, pages.find(item => item.kind === 'block'));
  for (const context of pages) await routeSequence(page, context);
  assert.equal(interruptedFit.status, 'PASS', 'Independent interrupted-fit contract: ' + (interruptedFit.failure || interruptedFit.status));

  assert.equal(hash(bundle), originalBundle, 'Gravity Flow vendor bundle was modified');
  assert.deepEqual(result.page_errors, [], 'browser page errors occurred during bidirectional recovery');
  result.gravity_flow_package_sha256 = hash(process.env.WU21_FLOW_ZIP);
  result.gravity_flow_common_inbox_sha256 = originalBundle;
  result.disposition = 'BIDIRECTIONAL_VIEWPORT_FIT_RECOVERY_RUNTIME_VERIFIED';
  result.execution_status = 'PASS';
  result.remaining_not_proven = [
    'Owner production-site/theme acceptance is not established by the pinned WU21 lab.',
    'Host versions/shapes outside the admitted Gravity Flow 3.1.0 runtime remain outside this exact-runtime proof.',
  ];
} catch (error) {
  result.execution_status = 'ERROR';
  result.failure = String(error.stack || error);
  throw error;
} finally {
  if (browser) await browser.close();
  if (fs.existsSync(mu)) fs.unlinkSync(mu);
  if (pages.length) wp(`foreach(${JSON.stringify(pages.map(page => page.id))} as $id)wp_delete_post($id,true);delete_option('gpp_width_candidate_d_lab');`);
  fs.writeFileSync(path.join(artifactDir, 'inbox-visual-design-v2-bidirectional-fit-recovery-evidence.json'), JSON.stringify(result, null, 2) + '\n');
}

console.log('INBOX_WIDTH_BIDIRECTIONAL_FIT_RECOVERY_RUNTIME_PASS');
