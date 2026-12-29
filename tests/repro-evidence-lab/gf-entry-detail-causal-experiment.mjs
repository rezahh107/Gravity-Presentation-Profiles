import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import {
  UPSTREAM_GF_KNOWN_ASSET,
  UPSTREAM_GF_KNOWN_MESSAGE,
  attachUpstreamAssetResponseTracker,
  classifyUpstreamGfError,
} from './upstream-gf-known-error.mjs';

// Controlled three-state causal experiment for F-03 on Blocksy Free 2.1.59,
// holding constant: DB Form 1 & Entry 25 snapshot, theme, user, URL, Form,
// Entry, Gravity Forms 3.3.0, and Gravity Flow 3.1.3 across:
//   State A: GPP active, Print Utility disabled
//   State B: GPP active, Print Utility enabled (temporary option activation only)
//   State C: GPP disabled, Print Utility disabled
// Full pre-experiment plugin and option state is restored and hash-verified.

const env = process.env;
const { WU21_ARTIFACT_DIR: out, WU21_WP_PATH: wpPath, WU21_WP_CLI: cli, WU21_BASE_URL: base } = env;
for (const [k, v] of Object.entries({ out, wpPath, cli, base })) {
  assert.ok(v, `Missing required environment variable: ${k}`);
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function wpCli(args) {
  const cp = spawnSync('php', [cli, `--path=${wpPath}`, ...args], {
    encoding: 'utf8',
    env,
    timeout: 60000,
  });
  if (cp.status !== 0) {
    throw new Error(`WP-CLI ${args.join(' ')} failed: ${(cp.stderr || cp.stdout).slice(0, 1800)}`);
  }
  return cp.stdout.trim();
}

function wpEval(code) {
  return wpCli(['eval', code]);
}

const fixture = JSON.parse(fs.readFileSync(path.join(out, 'fixture-manifest.json'), 'utf8'));
const targetEntry = [...(fixture.entry_records || [])]
  .reverse()
  .find(record => Number(record.form_id) === 1) || fixture.entry_records?.[0];
assert.ok(targetEntry, 'No WU21 Alpha entry available for controlled experiment.');

const formId = Number(targetEntry.form_id);
const entryId = Number(targetEntry.entry_id);
const frontendInboxUrl = new URL(fixture.frontend_inbox_url);
const entryDetailUrl =
  `${frontendInboxUrl.origin}${frontendInboxUrl.pathname}?page=gravityflow-inbox&view=entry&id=${formId}&lid=${entryId}`;

const localScriptBytes = fs.readFileSync(path.join(wpPath, UPSTREAM_GF_KNOWN_ASSET));
const localScriptSha256 = sha256(localScriptBytes);

function captureInvariantSnapshot() {
  return JSON.parse(wpEval(`
    $form = GFAPI::get_form(${formId});
    $entry = GFAPI::get_entry(${entryId});
    $user = get_user_by('login', 'bootstrap_admin');
    $theme = wp_get_theme();
    echo wp_json_encode(array(
      'form_id' => ${formId},
      'entry_id' => ${entryId},
      'form_sha256' => hash('sha256', wp_json_encode($form)),
      'entry_sha256' => hash('sha256', wp_json_encode($entry)),
      'user_id' => $user ? (int) $user->ID : null,
      'user_login' => $user ? (string) $user->user_login : null,
      'theme_stylesheet' => (string) $theme->get_stylesheet(),
      'theme_version' => (string) $theme->get('Version'),
      'gravity_forms_version' => class_exists('GFForms') ? (string) GFForms::$version : null,
      'gravity_flow_version' => defined('GRAVITY_FLOW_VERSION') ? (string) GRAVITY_FLOW_VERSION : null,
      'gpp_active' => is_plugin_active('gravity-presentation-profiles/gravity-presentation-profiles.php'),
      'active_plugins' => array_values((array) get_option('active_plugins', array())),
    ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  `));
}

const snapshotFile = path.join(out, '.f03-gpp-options-snapshot.json');
wpEval(`
  $absent = '__GPP_F03_OPTION_ABSENT__';
  $snap = array(
    'visual' => get_option('gpp_visual_package_lifecycle_v1', $absent),
    'binding' => get_option('gpp_binding_set_lifecycle_v1', $absent),
    'active_plugins' => get_option('active_plugins', array()),
  );
  file_put_contents(${JSON.stringify(snapshotFile)}, wp_json_encode($snap, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
`);

function restoreGppOptions({ restoreActivePluginsOrder = false } = {}) {
  wpEval(`
    $absent = '__GPP_F03_OPTION_ABSENT__';
    $snap = json_decode(file_get_contents(${JSON.stringify(snapshotFile)}), true);
    if ($snap['visual'] === $absent) {
      delete_option('gpp_visual_package_lifecycle_v1');
    } else {
      update_option('gpp_visual_package_lifecycle_v1', $snap['visual'], false);
    }
    if ($snap['binding'] === $absent) {
      delete_option('gpp_binding_set_lifecycle_v1');
    } else {
      update_option('gpp_binding_set_lifecycle_v1', $snap['binding'], false);
    }
    if (${restoreActivePluginsOrder ? 'true' : 'false'} && isset($snap['active_plugins']) && is_array($snap['active_plugins'])) {
      update_option('active_plugins', $snap['active_plugins'], false);
    }
    if (class_exists('GravityPresentationProfiles\\\\SRWF\\\\GravityFlow\\\\PrintDossierPresentationAdapter')) {
      GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierPresentationAdapter::resetRuntimeCache();
    }
  `);
}

function disablePrintUtilityWithoutFormOrEntryMutation() {
  const status = JSON.parse(wpEval(`
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierPresentationAdapter;
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierRuntime;

    $opt = get_option('gpp_visual_package_lifecycle_v1');
    if (is_array($opt) && isset($opt['activations']['print.dossier'])) {
      unset($opt['activations']['print.dossier']);
      update_option('gpp_visual_package_lifecycle_v1', $opt, false);
    }
    PrintDossierPresentationAdapter::resetRuntimeCache();
    $entry = GFAPI::get_entry(${entryId});
    echo wp_json_encode(array(
      'print_utility_available' => PrintDossierRuntime::utilityAvailable($entry),
    ));
  `));
  assert.equal(status.print_utility_available, false, 'Condition A failed to disable Print Utility.');
}

function ensurePrintUtilityEnabledWithoutFormOrEntryMutation() {
  restoreGppOptions();
  const initial = JSON.parse(wpEval(`
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierPresentationAdapter;
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierRuntime;
    PrintDossierPresentationAdapter::resetRuntimeCache();
    $entry = GFAPI::get_entry(${entryId});
    echo wp_json_encode(array(
      'print_utility_available' => PrintDossierRuntime::utilityAvailable($entry),
    ));
  `));
  if (initial.print_utility_available === true) {
    return;
  }
  const status = JSON.parse(wpEval(`
    use GravityPresentationProfiles\\Core\\Lifecycle\\BindingSetLifecycle;
    use GravityPresentationProfiles\\Core\\Lifecycle\\EvidenceReferenceGate;
    use GravityPresentationProfiles\\Core\\Lifecycle\\VisualPackageLifecycle;
    use GravityPresentationProfiles\\Core\\Lifecycle\\WordPressOptionStateStore;
    use GravityPresentationProfiles\\Core\\Portable\\EnvironmentBindingSet;
    use GravityPresentationProfiles\\Core\\Portable\\VisualProfileResolver;
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierPresentationAdapter;
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierPresentationModel;
    use GravityPresentationProfiles\\SRWF\\GravityFlow\\PrintDossierRuntime;

    $base = get_option('gpp_wu21_fixture_manifest');
    if (!is_array($base) || empty($base['installation_id'])) {
      throw new RuntimeException('WU21 fixture manifest missing installation_id.');
    }
    $visual_path = WP_PLUGIN_DIR . '/gravity-presentation-profiles/tests/fixtures/wu09-visual-package.json';
    $visual_package = json_decode(file_get_contents($visual_path), true);
    $profile = (new VisualProfileResolver($visual_package))->resolve('print.dossier');
    $visual_lifecycle = new VisualPackageLifecycle(new WordPressOptionStateStore(VisualPackageLifecycle::OPTION_NAME));
    try {
      $visual_lifecycle->import($visual_package);
    } catch (Throwable $e) {
      // Package may already be imported; activation below enforces readiness.
    }
    $visual_lifecycle->activate(array(
      'surface' => 'print.dossier',
      'package_id' => $visual_package['package_id'],
      'package_version' => $visual_package['package_version'],
      'profile_id' => $profile['profile_id'],
    ));

    $proven_refs = array('f03:controlled-experiment');
    $proven_fields = array(
      'student.first_name' => 1,
      'student.national_id' => 3,
      'student.last_name' => 4,
      'education.grade_group' => 5,
      'school.name' => 6,
    );
    $bindings = array();
    foreach ($proven_fields as $slot => $fid) {
      $bindings[] = array(
        'semantic_slot_key' => $slot,
        'state' => 'PROVEN',
        'source_ref' => array('type' => 'gravity_forms.field', 'field_id' => $fid),
        'evidence_refs' => $proven_refs,
      );
    }
    foreach ($profile['semantic_slots'] as $slot) {
      if ($slot === 'student.full_name' || isset($proven_fields[$slot])) continue;
      $bindings[] = array(
        'semantic_slot_key' => $slot,
        'state' => 'UNBOUND',
        'source_ref' => null,
        'evidence_refs' => $proven_refs,
      );
    }
    $claims = array();
    foreach (PrintDossierPresentationModel::printMappingRequiredSlots() as $slot) {
      $claims[] = array(
        'semantic_slot_key' => $slot,
        'claim' => 'print_mapping',
        'evidence_state' => 'NOT_PROVEN',
        'evidence_refs' => $proven_refs,
      );
    }
    $artifact = array(
      'artifact_type' => 'gpp.environment_binding_set',
      'schema_version' => '1.0.0',
      'binding_set_id' => 'f03.causal.alpha.v1',
      'binding_set_version' => '1.0.0',
      'context' => array(
        'installation_source_ref' => array('type' => 'wordpress.installation', 'installation_id' => $base['installation_id']),
        'form_source_ref' => array('type' => 'gravity_forms.form', 'form_id' => ${formId}),
        'entry_source_ref' => array('type' => 'gravity_forms.entry', 'entry_id' => ${entryId}),
        'surfaces' => array('print.dossier'),
      ),
      'provenance' => array('producer' => 'F03 controlled Entry Detail causal probe', 'evidence_refs' => $proven_refs),
      'bindings' => $bindings,
      'runtime_claims' => $claims,
    );
    EnvironmentBindingSet::validate($artifact);
    $binding_lifecycle = new BindingSetLifecycle(
      new WordPressOptionStateStore(BindingSetLifecycle::OPTION_NAME),
      new EvidenceReferenceGate($proven_refs)
    );
    $binding_lifecycle->import($artifact);
    $binding_lifecycle->activate(array(
      'context' => $artifact['context'],
      'binding_set_id' => $artifact['binding_set_id'],
      'binding_set_version' => $artifact['binding_set_version'],
    ));
    PrintDossierPresentationAdapter::resetRuntimeCache();
    $entry = GFAPI::get_entry(${entryId});
    echo wp_json_encode(array(
      'print_utility_available' => PrintDossierRuntime::utilityAvailable($entry),
    ));
  `));
  assert.equal(status.print_utility_available, true, 'Condition B failed to enable Print Utility.');
}

function authCookies() {
  return JSON.parse(wpEval(
    "$u=get_user_by('login','bootstrap_admin');if(!$u)throw new RuntimeException('Missing bootstrap_admin');" +
    "$e=time()+1800;echo wp_json_encode([['name'=>AUTH_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'auth')]," +
    "['name'=>LOGGED_IN_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'logged_in')]]);"
  )).map(item => ({ ...item, url: base }));
}

async function observeCondition(browser, conditionId, description, expected) {
  const invariant = captureInvariantSnapshot();
  assert.equal(invariant.gpp_active, expected.gppActive, `${conditionId}: unexpected GPP active state`);

  const context = await browser.newContext({ locale: 'fa-IR', viewport: { width: 1440, height: 900 } });
  try {
    await context.addCookies(authCookies());
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__f03Timeline = [];
      const push = (event, detail) => {
        window.__f03Timeline.push({ seq: window.__f03Timeline.length + 1, event, detail });
      };
      document.addEventListener('readystatechange', () => push('readystatechange', document.readyState));
      document.addEventListener('DOMContentLoaded', () => push('DOMContentLoaded', {
        forms: [...document.querySelectorAll('form')].map(f => ({
          id: f.id || null,
          hasGformFields: Boolean(f.querySelector('.gform_fields')),
        })),
      }));
      window.addEventListener('error', ev => push('window.error', {
        message: ev.message || null,
        filename: ev.filename || null,
        lineno: ev.lineno || null,
        colno: ev.colno || null,
      }));
      window.addEventListener('load', () => push('window.load', document.readyState));
    });

    const assetTracker = attachUpstreamAssetResponseTracker(page);
    const scriptResponses = [];
    page.on('response', response => {
      try {
        const u = new URL(response.url());
        if (u.pathname.endsWith('.js')) {
          scriptResponses.push({
            pathname: u.pathname,
            ver: u.searchParams.get('ver'),
            status: response.status(),
          });
        }
      } catch {}
    });

    const rawExceptions = [];
    const classifiedUpstream = [];
    const unclassifiedExceptions = [];
    page.on('pageerror', err => {
      rawExceptions.push({
        name: err?.name || null,
        message: err?.message || String(err),
        stack: String(err?.stack || err),
      });
      const classified = classifyUpstreamGfError(err, page.url(), wpPath, {
        tracker: assetTracker,
      });
      if (classified) {
        classifiedUpstream.push(classified);
      } else {
        unclassifiedExceptions.push(String(err?.stack || err));
      }
    });

    const response = await page.goto(entryDetailUrl, { waitUntil: 'networkidle', timeout: 45000 });
    assert.equal(response?.status(), 200, `${conditionId}: Entry Detail HTTP status`);
    await page.waitForTimeout(150);
    const assetFlush = await assetTracker.flush(classifiedUpstream);
    if (assetFlush.rejectedRecords.length > 0) {
      const rejectedSet = new Set(assetFlush.rejectedRecords.map(item => item.record));
      const surviving = classifiedUpstream.filter(record => !rejectedSet.has(record));
      classifiedUpstream.splice(0, classifiedUpstream.length, ...surviving);
      for (const { verdict } of assetFlush.rejectedRecords) {
        unclassifiedExceptions.push(
          `Upstream GF script HTTP response attribution failed: ${JSON.stringify(verdict)}`
        );
      }
    }

    const dom = await page.evaluate(witnessNationalId => ({
      url: location.href,
      protected_witness_visible: document.body?.innerText?.includes(witnessNationalId) ?? false,
      forms: [...document.querySelectorAll('form')].map((f, idx) => ({
        index: idx,
        id: f.id || null,
        name: f.getAttribute('name'),
        class_name: f.className || null,
        action: f.getAttribute('action'),
        method: f.getAttribute('method'),
        matches_gform_prefix: typeof f.id === 'string' && f.id.startsWith('gform_'),
        gform_fields_count: f.querySelectorAll('.gform_fields').length,
        gform_fields_data_column_layout: f.querySelector('.gform_fields')?.getAttribute('data-column-layout') ?? null,
      })),
      document_gform_fields_count: document.querySelectorAll('.gform_fields').length,
      gpp_print_utility_count: document.querySelectorAll('[data-gpp-print-utility="dossier"]').length,
      gpp_entry_surface_count: document.querySelectorAll('[data-gpp-entry-detail], .gpp-entry-dossier, .gpp-entry-journey').length,
      dom_script_tags_in_order: [...document.querySelectorAll('script[src]')].map((s, idx) => {
        const u = new URL(s.src, location.origin);
        return {
          order: idx + 1,
          id: s.id || null,
          pathname: u.pathname,
          ver: u.searchParams.get('ver'),
          async: s.async,
          defer: s.defer,
        };
      }),
      gpp_assets_present_in_dom: [
        ...[...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')),
        ...[...document.querySelectorAll('link[rel="stylesheet"][href]')].map(l => l.getAttribute('href')),
      ].filter(href => String(href || '').includes('gravity-presentation-profiles')),
      execution_timeline: window.__f03Timeline || [],
    }), targetEntry.national_id);

    assert.equal(dom.protected_witness_visible, true, `${conditionId}: protected Entry Detail witness missing`);
    assert.equal(
      dom.gpp_print_utility_count > 0,
      expected.printUtilityEnabled,
      `${conditionId}: Print Utility DOM state did not match experimental condition`
    );
    if (!expected.gppActive) {
      assert.equal(dom.gpp_assets_present_in_dom.length, 0, `${conditionId}: GPP assets still loaded while GPP disabled`);
    }
    assert.equal(unclassifiedExceptions.length, 0, `${conditionId}: unexpected unclassified JS error`);

    return {
      condition: conditionId,
      description,
      invariants: invariant,
      dom,
      script_http_sequence: scriptResponses,
      gf_scripts_theme_provenance: {
        asset: UPSTREAM_GF_KNOWN_ASSET,
        local_file_sha256: localScriptSha256,
        browser_http_responses: assetFlush.observations,
        browser_response_matches_local_file:
          assetFlush.observations.length > 0 &&
          assetFlush.captureErrors.length === 0 &&
          assetFlush.parityMismatches.length === 0 &&
          assetFlush.observations.every(obs => obs.sha256 === localScriptSha256),
      },
      observed_exceptions: {
        total_pageerror_count: rawExceptions.length,
        classified_upstream_gf_count: classifiedUpstream.length,
        unclassified_count: unclassifiedExceptions.length,
        raw_exceptions: rawExceptions,
        classified_records: classifiedUpstream,
      },
    };
  } finally {
    await context.close();
  }
}

const baselineInvariants = captureInvariantSnapshot();
assert.equal(baselineInvariants.gpp_active, true, 'Expected GPP active before controlled F-03 experiment.');

const browser = await chromium.launch({ headless: true });
let stateA;
let stateB;
let stateC;
try {
  // Condition A: GPP active, Print Utility disabled (temporarily deactivate only print.dossier surface).
  restoreGppOptions();
  disablePrintUtilityWithoutFormOrEntryMutation();
  stateA = await observeCondition(
    browser,
    'A_GPP_ACTIVE_PRINT_UTILITY_DISABLED',
    'GPP active, Print Utility disabled on Form 1 Entry Detail',
    { gppActive: true, printUtilityEnabled: false }
  );

  // Condition B: GPP active, Print Utility enabled on the identical Form 1 & Entry.
  ensurePrintUtilityEnabledWithoutFormOrEntryMutation();
  stateB = await observeCondition(
    browser,
    'B_GPP_ACTIVE_PRINT_UTILITY_ENABLED',
    'GPP active, Print Utility enabled on Form 1 Entry Detail without Form/Entry mutation',
    { gppActive: true, printUtilityEnabled: true }
  );
  restoreGppOptions();

  // Condition C: GPP deactivated, Print Utility disabled on the identical Form 1 & Entry.
  wpCli(['plugin', 'deactivate', 'gravity-presentation-profiles']);
  stateC = await observeCondition(
    browser,
    'C_GPP_DISABLED_PRINT_UTILITY_DISABLED',
    'GPP deactivated, native Gravity Forms 3.3.0 + Gravity Flow 3.1.3 + Blocksy Free 2.1.59 only',
    { gppActive: false, printUtilityEnabled: false }
  );
} finally {
  try {
    wpCli(['plugin', 'activate', 'gravity-presentation-profiles']);
  } finally {
    restoreGppOptions({ restoreActivePluginsOrder: true });
    fs.rmSync(snapshotFile, { force: true });
    await browser.close();
  }
}

const postInvariants = captureInvariantSnapshot();
assert.equal(postInvariants.gpp_active, true, 'GPP was not restored to active after F-03 experiment.');
assert.equal(postInvariants.form_sha256, baselineInvariants.form_sha256, 'Form 1 mutated during F-03 experiment.');
assert.equal(postInvariants.entry_sha256, baselineInvariants.entry_sha256, 'Entry mutated during F-03 experiment.');
assert.deepEqual(
  [...postInvariants.active_plugins].sort(),
  [...baselineInvariants.active_plugins].sort(),
  'Active plugins set drifted after F-03 experiment.'
);
assert.deepEqual(postInvariants.active_plugins, baselineInvariants.active_plugins, 'Active plugins order drifted after F-03 experiment.');

for (const state of [stateA, stateB, stateC]) {
  assert.equal(state.invariants.form_sha256, baselineInvariants.form_sha256, `${state.condition}: Form hash drifted`);
  assert.equal(state.invariants.entry_sha256, baselineInvariants.entry_sha256, `${state.condition}: Entry hash drifted`);
  assert.equal(state.invariants.theme_stylesheet, 'blocksy');
  assert.equal(state.invariants.theme_version, '2.1.59');
}

const countA = stateA.observed_exceptions.classified_upstream_gf_count;
const countB = stateB.observed_exceptions.classified_upstream_gf_count;
const countC = stateC.observed_exceptions.classified_upstream_gf_count;

const causalConclusion =
  countC > 0 && countA === countC && countB === countC
    ? 'CONFIRMED_H_U_INDEPENDENT_UPSTREAM_GF_FLOW_HOST_INTERACTION_GPP_INVARIANT'
    : countC === 0 && (countA > 0 || countB > 0)
      ? 'GPP_DEPENDENT_TRIGGER_OBSERVED'
      : 'CONDITIONAL_OR_ABSENT_IN_CONTROLLED_RUN';

const report = {
  schema: 'GPP_F03_GF_ENTRY_DETAIL_CAUSAL_EXPERIMENT_V1',
  repository_head: env.GPP_BLOCKSY_HEAD_SHA || null,
  controlled_constants: {
    entry_detail_url: entryDetailUrl,
    form_id: formId,
    entry_id: entryId,
    form_sha256: baselineInvariants.form_sha256,
    entry_sha256: baselineInvariants.entry_sha256,
    user_login: baselineInvariants.user_login,
    theme: `${baselineInvariants.theme_stylesheet}@${baselineInvariants.theme_version}`,
    gravity_forms_version: baselineInvariants.gravity_forms_version,
    gravity_flow_version: baselineInvariants.gravity_flow_version,
    observed_error_signature: UPSTREAM_GF_KNOWN_MESSAGE,
    observed_script_asset: UPSTREAM_GF_KNOWN_ASSET,
    local_script_sha256: localScriptSha256,
    post_experiment_restoration_verified: true,
  },
  conditions: {
    A: stateA,
    B: stateB,
    C: stateC,
  },
  comparison_summary: {
    condition_A_gpp_active_print_disabled_occurrences: countA,
    condition_B_gpp_active_print_enabled_occurrences: countB,
    condition_C_gpp_disabled_print_disabled_occurrences: countC,
    print_utility_changes_occurrence: countA !== countB,
    occurs_with_gpp_completely_disabled: countC > 0,
    causal_conclusion: causalConclusion,
  },
};

fs.writeFileSync(
  path.join(out, 'gf-entry-detail-causal-experiment.json'),
  JSON.stringify(report, null, 2) + '\n'
);
console.log('GF_ENTRY_DETAIL_CAUSAL_EXPERIMENT_PASS ' + JSON.stringify(report.comparison_summary));
