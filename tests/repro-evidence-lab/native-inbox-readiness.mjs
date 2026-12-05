// Qualification-only gate; never writes host settings or completes onboarding.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const steps = new Set(['license_key', 'gravity_forms', 'updates', 'pages', 'complete']);
const canonicalIds = ids => Array.isArray(ids) && ids.every(id => /^[1-9]\d*$/.test(String(id))) && new Set(ids.map(String)).size === ids.length;
export function classifyReadiness(observed, expectedIds, baseUrl) {
  const fail = reason => ({status: 'FAIL', reason});
  let url, base;
  try { url = new URL(observed.url); base = new URL(baseUrl); } catch { return fail('UNEXPECTED_ROUTE'); }
  if (url.origin !== base.origin) return fail('UNEXPECTED_ROUTE');
  if (observed.login_form || url.pathname === '/wp-login.php') return fail('AUTHENTICATION_REQUIRED');
  if (observed.http_status !== 200) return fail('HTTP_OR_NAVIGATION_FAILURE');
  if (url.pathname !== '/wp-admin/admin.php' || url.searchParams.get('page') !== 'gravityflow-inbox' || url.searchParams.has('view')) return fail('UNEXPECTED_ROUTE');
  if (!observed.authenticated_admin) return fail('AUTHENTICATION_NOT_PROVEN');
  if (steps.has(observed.wizard_step)) return fail('HOST_SETUP_REQUIRED');
  if (observed.wizard_step !== null) return fail('UNRECOGNIZED_HOST_SETUP_FORM');
  if (observed.native_target_count !== 1 || observed.native_wrapper_count !== 1 || observed.ag_root_wrapper_count !== 1 || observed.grid_visible !== true) return fail('NATIVE_SURFACE_UNAVAILABLE');
  if (!canonicalIds(expectedIds) || !expectedIds.length) return fail('INVALID_FIXTURE_IDENTITY');
  if (!canonicalIds(observed.row_ids) || !observed.row_ids.length) return fail('NATIVE_TASKS_UNAVAILABLE_OR_INVALID');
  const expected = new Set(expectedIds.map(String));
  if (observed.row_ids.some(id => !expected.has(String(id)))) return fail('NATIVE_TASK_IDENTITY_MISMATCH');
  // Readiness only: visible native rows belong to the independently seeded fixture.
  // This is NOT a complete membership, masking, accessibility or behavior proof.
  return {status: 'PASS', reason: 'AUTHENTICATED_NATIVE_INBOX_REACHED'};
}

async function run() {
  const { chromium } = await import('playwright');
  const { baseUrl, inboxUrl, artifactDir, login } = await import('./inbox-visual-design-v2-browser-lib.mjs');
  if (!artifactDir) throw new Error('WU21_ARTIFACT_DIR required');
  const read = name => JSON.parse(fs.readFileSync(path.join(artifactDir, name), 'utf8'));
  const runtime = read('runtime.json'), fixture = read('fixture-manifest.json');
  if (runtime.repository.commit_sha !== process.env.GPP_WU21_REPOSITORY_SHA || runtime.workflow.run_id !== process.env.GITHUB_RUN_ID || runtime.workflow.run_attempt !== process.env.GITHUB_RUN_ATTEMPT || runtime.package_intent !== process.env.WU21_PACKAGE_INTENT) throw new Error('Readiness runtime identity mismatch');
  if (runtime.plugins.gravity_flow.zip_sha256 !== process.env.WU21_FLOW_SHA256 || runtime.plugins.gravity_forms.zip_sha256 !== process.env.WU21_GF_SHA256) throw new Error('Readiness package identity mismatch');
  if (fixture.data_class !== 'SYNTHETIC_NON_PII' || fixture.operator?.login !== 'bootstrap_admin' || !canonicalIds(fixture.entry_ids) || fixture.entry_ids.length !== fixture.base_entry_count) throw new Error('Invalid readiness fixture identity');
  const recordIds = (fixture.entry_records || []).map(x => String(x.entry_id)).sort();
  if (!canonicalIds(recordIds) || JSON.stringify(recordIds) !== JSON.stringify(fixture.entry_ids.map(String).sort())) throw new Error('Readiness fixture records disagree with seeded IDs');
  const evidence = {schema_version:'1.0.0',stage:'NATIVE_INBOX_READINESS',repository:runtime.repository,workflow:runtime.workflow,package_intent:runtime.package_intent,packages:runtime.plugins,fixture_expected_ids:fixture.entry_ids,scope:'VISIBLE_NATIVE_ROWS_SUBSET_OF_SYNTHETIC_SEED_NOT_FULL_MEMBERSHIP',status:'FAIL',reason:'READINESS_PROBE_ERROR',observed:null};
  let browser;
  try {
    process.env.IVD2_ADMIN_USER = fixture.operator.login;
    process.env.IVD2_ADMIN_PASSWORD = 'wu21-bootstrap-pass-2026'; // Existing disposable synthetic lab account.
    browser = await chromium.launch({headless:true});
    const page = await browser.newPage();
    await login(page);
    const response = await page.goto(inboxUrl, {waitUntil:'domcontentloaded'});
    // Stop immediately for a visible setup/login form; otherwise allow the native grid to initialize.
    await page.waitForFunction(() => document.querySelector('form input[name="_step_name"], #loginform, [data-js="gflow-inbox"] .ag-center-cols-container .ag-row'), null, {timeout:30000}).catch(() => {});
    const observed = await page.evaluate(() => {
      const target = '[data-js="gflow-inbox"]';
      const count = selector => document.querySelectorAll(selector).length;
      const grid = document.querySelector(target+' .ag-root-wrapper');
      const box = grid?.getBoundingClientRect();
      const route = new URL(location.href);
      for (const key of [...route.searchParams.keys()]) if (!['page','view'].includes(key)) route.searchParams.delete(key);
      route.hash = '';
      return {url:route.toString(), login_form:!!document.querySelector('#loginform'), authenticated_admin:!!document.querySelector('#wpadminbar #wp-admin-bar-my-account'), wizard_step:document.querySelector('form input[name="_step_name"]')?.value ?? null, native_target_count:count(target),native_wrapper_count:count('.gflow-inbox.gflow-grid.gflow-common'),ag_root_wrapper_count:count(target+' .ag-root-wrapper'),grid_visible:!!box && box.width>0 && box.height>0 && getComputedStyle(grid).visibility!=='hidden',row_ids:Array.from(document.querySelectorAll(target+' .ag-center-cols-container .ag-row'),row=>row.getAttribute('row-id'))};
    });
    // No form values, keys, cookies, HTML or page text captured.
    observed.http_status = response?.status() ?? null;
    evidence.observed = observed;
    Object.assign(evidence, classifyReadiness(observed, fixture.entry_ids, baseUrl));
  } catch (error) {
    // Do not leak credentials or vendor content in exception strings.
    evidence.reason = 'READINESS_PROBE_ERROR';
    evidence.error_type = error?.name || 'Error';
  } finally {
    try { if (browser) await browser.close(); } finally {
      fs.writeFileSync(path.join(artifactDir,'native-inbox-readiness.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
    }
  }
  console.log('WU21_NATIVE_INBOX_READINESS '+evidence.status+' '+evidence.reason);
  if (evidence.status !== 'PASS') process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await run();
