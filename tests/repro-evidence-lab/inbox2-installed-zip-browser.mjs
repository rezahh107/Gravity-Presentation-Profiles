import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
import {runConnectedAdminJourney} from './gpp18-connected-admin-browser.mjs';
import {independentBrowser,context as nativeContext,tab,transition,holdReadResponses,
  inboxView,selectSecondPage,poll} from './p1c-native-browser.mjs';
import {retainedWhilePending} from './p1c-lifecycle-oracle.mjs';
import {failureEvidence,preserveFailures,stagedFailure} from './p1c-browser-teardown.mjs';
import {createPageErrorObserver,provePageErrorGateStaysFatal} from './upstream-gf-known-error.mjs';

const env = process.env;
const fixture = JSON.parse(fs.readFileSync(path.join(env.WU21_ARTIFACT_DIR, 'gpp-inbox2-installed-fixture.json'), 'utf8'));
const checks = [];
function wp(code) {
  const result = spawnSync('php', [env.WU21_WP_CLI, '--path=' + env.WU21_WP_PATH, 'eval', code],
    {env, encoding: 'utf8', timeout: 90000});
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
function cookies(id) {
  const code = "$u=get_user_by('id'," + id + ");$e=time()+3600;echo wp_json_encode([['name'=>AUTH_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'auth')],['name'=>LOGGED_IN_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'logged_in')]]);";
  return JSON.parse(wp(code)).map(x => ({...x, url: env.WU21_BASE_URL}));
}
const ids = async page => page.locator('[data-ciq2-entry]').evaluateAll(nodes =>
  nodes.map(node => Number(node.dataset.ciq2Entry)));
const visible = async page => page.locator('[data-ciq2-entry]').evaluateAll(nodes =>
  nodes.filter(node => !node.hidden).map(node => Number(node.dataset.ciq2Entry)));
const browser = await chromium.launch({headless: true});
const report = {status: 'FAIL', fixtureVersion: fixture.version, installedVersion: null, checks};
const pageErrors = createPageErrorObserver('WU21_INSTALLED_ZIP_INBOX2', error => error.message);
const errors = pageErrors.fatal, assets = [], failedRequests = [];
let primaryExecutionError;
let retainedDetailFailure;
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  const probeUrl = new URL(env.GPP_INBOX2_HTTP_PROBE_URL);
  assert.equal(probeUrl.origin, env.WU21_BASE_URL);
  const probeResponse = await context.request.get(probeUrl.href, {maxRedirects: 0, timeout: 10000});
  assert.equal(probeResponse.status(), 200);
  const observedHttp = await probeResponse.json();
  const validatedHttp = JSON.parse(fs.readFileSync(path.join(env.WU21_ARTIFACT_DIR, 'gpp-inbox2-http-before-browser.json'), 'utf8'));
  assert.deepEqual(observedHttp, validatedHttp, 'browser HTTP identity differs from independently validated listener');
  assert.equal(observedHttp.pid, Number(env.GPP_INBOX2_HTTP_LISTENER_PID));
  assert.equal(observedHttp.addon_version, env.GPP_INBOX2_EXPECTED_VERSION);
  report.installedVersion = observedHttp.addon_version;
  report.httpRuntime = observedHttp;
  checks.push('independent_browser_context_http_runtime_identity');
  await context.addCookies(cookies(fixture.operator_id));
  const page = await context.newPage();
  // Test-only observer starts before the real footer bundle is evaluated.
  // It captures state transitions, not synthetic DOM events or replacement product logic.
  await page.addInitScript(() => {
    window.__ciq2InitTrace = [];
    let last = '';
    const trace = reason => {
      const root = document.querySelector('[data-ciq2-root]');
      if (!root || window.__ciq2InitTrace.length >= 65) return;
      const nodes = [...root.querySelectorAll('[data-ciq2-entry]')];
      const observation = {
        reason, at_ms: Math.round(performance.now()),
        state: root.dataset.ciq2State,
        core_present: typeof window.GPPInbox2?.initAll === 'function',
        cards: nodes.length, hidden: nodes.filter(n => n.hidden).length
      };
      const fingerprint = [observation.state, observation.core_present,
        observation.cards, observation.hidden].join('/');
      if (fingerprint !== last) { last = fingerprint; window.__ciq2InitTrace.push(observation); }
    };
    const observer = new MutationObserver(() => trace('dom_mutation'));
    observer.observe(document, {subtree:true, childList:true, attributes:true,
      attributeFilter:['hidden','data-ciq2-state']});
    document.addEventListener('DOMContentLoaded', () => trace('dom_content_loaded'), {once:true});
  });
  page.on('requestfailed', request => failedRequests.push({
    url: request.url().replace(/\?.*$/, ''), failure: request.failure()?.errorText ?? null
  }));
  pageErrors.attach(page);
  page.on('response', response => {
    if (response.url().includes('/gpp-inbox2.')) assets.push({url: response.url(), status: response.status()});
  });
  const response = await page.goto(fixture.url, {waitUntil: 'networkidle'});
  assert.equal(response.status(), 200);
  assert.equal(new URL(response.url()).origin, env.WU21_BASE_URL);
  assert.match(response.headers()['cache-control'] || '', /\bno-store\b/i);
  checks.push('personalized_shortcode_page_has_no_store_response_header');
  assert.equal(await page.locator('[data-ciq2-root][data-ciq2-state="current"]').count(), 1);
  const received = await ids(page);
  const expected = fixture.expected_native_ids;
  assert.deepEqual([...received].sort((a,b)=>a-b), expected);
  assert.equal(new Set(received).size, received.length);
  // Persist the exact observed boundary BEFORE the 20/5 rejecting assertion.
  // Server-rendered "current" is not accepted as evidence of JS draw().
  report.initial_observation = await page.evaluate(() => {
    const root = document.querySelector('[data-ciq2-root]');
    const cards = [...root.querySelectorAll('[data-ciq2-entry]')];
    return {
      ready_state: document.readyState, root_state: root.dataset.ciq2State,
      core_present: typeof window.GPPInbox2?.initAll === 'function',
      scripts: [...document.scripts].map(s => s.src).filter(s => /gpp-inbox2/.test(s)),
      cards: cards.length, hidden_ids: cards.filter(n => n.hidden).map(n => n.dataset.ciq2Entry),
      shown_ids: cards.filter(n => !n.hidden).map(n => n.dataset.ciq2Entry),
      computed_visible: cards.filter(n => getComputedStyle(n).display !== 'none').length,
      init_trace: window.__ciq2InitTrace ?? []
    };
  });
  report.asset_responses = assets;
  report.failed_requests = failedRequests;
  report.page_errors = errors;
  report.upstream_known_errors = pageErrors.known;
  console.log('GPP_INBOX2_PREASSERT_DIAGNOSTICS ' + JSON.stringify({
    head: env.GPP_WU21_REPOSITORY_SHA || null,
    version: fixture.version, observation: report.initial_observation,
    asset_responses: assets, failed_requests: failedRequests, page_errors: errors
  }));
  assert.equal((await visible(page)).length, Math.min(20, received.length));
  assert.ok(assets.some(x => x.url.includes('gpp-inbox2.js') && x.status === 200));
  assert.ok(assets.some(x => x.url.includes('gpp-inbox2.css') && x.status === 200));
  checks.push('real_installed_zip_with_native_authorized_task_identity_and_assets');
  // An authentic 25-task *single-form* Native Inbox must paginate 20/5,
  // preserve server FIFO order, and reset to page one when searching.
  assert.ok(Array.isArray(fixture.expected_fifo_ids) && fixture.expected_fifo_ids.length >= 25);
  assert.deepEqual(received, fixture.expected_fifo_ids, 'initial server FIFO differs from Native chronology');
  assert.deepEqual(await visible(page), fixture.expected_fifo_ids.slice(0, 20));
  await page.locator('[data-ciq2-next]').click();
  assert.deepEqual(await visible(page), fixture.expected_fifo_ids.slice(20, 40));
  assert.match(await page.locator('[data-ciq2-pager] [data-ciq2-page]').innerText(), /۲ از ۲/);
  await page.locator('[data-ciq2-search]').fill('Paging 24');
  assert.equal((await visible(page)).length, 1);
  assert.match(await page.locator('[data-ciq2-pager] [data-ciq2-page]').innerText(), /۱ از ۱/);
  await page.locator('[data-ciq2-search]').fill('');
  assert.deepEqual(await visible(page), fixture.expected_fifo_ids.slice(0, 20));
  checks.push('installed_zip_25_authorized_single_form_fifo_pagination_and_search_reset');

  const visibilityRecords=[];
  const recordVisibility=(name,status,details)=>visibilityRecords.push({name,status,...details});
  await independentBrowser(recordVisibility,async({cdp,neutral,visibility})=>{
    assert.ok(visibility,'NATIVE_SHORTCODE_VISIBILITY_UNPROVEN');
    await nativeContext(cdp,async id=>{
      const other=await tab(cdp,id);await other.activate();await other.navigate(neutral+'/away');
      const shortcode=await tab(cdp,id);await shortcode.activate();
      for(const cookie of cookies(fixture.operator_id)){
        assert.equal((await shortcode.send('Network.setCookie',cookie)).success,true);
      }
      await shortcode.navigate(fixture.url);
      await selectSecondPage(shortcode,fixture.form_id,'SYN-');
      const before=await inboxView(shortcode,fixture.form_id);
      assert.deepEqual(before.entries,fixture.expected_fifo_ids);
      const hidden=await transition(shortcode,other.activate,'hidden');
      const hiddenView=await inboxView(shortcode,fixture.form_id);
      assert.deepEqual(hiddenView.entries,before.entries,'SHORTCODE_HIDDEN_VERIFIED_VIEW_LOST');

      const changed=before.entries[0];
      assert.ok(Number.isSafeInteger(changed)&&changed>0);
      const setStatus=status=>wp('if (!GFAPI::update_entry_property('+changed+',"status","'+status+'") || '+
        'GFAPI::get_entry('+changed+')["status"]!=="'+status+'") throw new RuntimeException("SHORTCODE_FIXTURE_STATUS");');
      assert.ok(Number.isSafeInteger(fixture.operator_id)&&Number.isSafeInteger(fixture.form_id));
      let subjectError;
      try{
        setStatus('trash');
        const native=JSON.parse(wp('wp_set_current_user('+fixture.operator_id+');'+
          '$args=apply_filters("gravityflow_inbox_args",array_merge(Gravity_Flow_Inbox::get_defaults(),'+
          '["form_id"=>'+fixture.form_id+',"paging"=>["offset"=>0,"page_size"=>2001]]));'+
          '$total=0;$entries=Gravity_Flow_API::get_inbox_entries($args,$total);'+
          'if(!is_array($entries)||$total!==count($entries))throw new RuntimeException("SHORTCODE_NATIVE_ORACLE");'+
          '$ids=array_map("intval",array_column($entries,"id"));sort($ids,SORT_NUMERIC);echo wp_json_encode($ids);'));
        assert.deepEqual(native,fixture.expected_native_ids.filter(entry=>entry!==changed));
        const hold=await holdReadResponses(cdp,shortcode,env.WU21_BASE_URL);
        let shown,pending,responses;
        try{
          shown=await transition(shortcode,shortcode.activate,'visible');
          assert.equal(shown.doc,hidden.doc);
          responses=await hold.responses(1);
          pending=await inboxView(shortcode,fixture.form_id);
          assert.ok(retainedWhilePending(before,pending,responses,String(fixture.form_id)),
            'SHORTCODE_PENDING_VERIFIED_VIEW_LOST');
        }finally{await hold.release();}
        const after=await poll('SHORTCODE_RECONCILIATION_UNPROVEN',async()=>{
          const view=await inboxView(shortcode,fixture.form_id);
          return view?.state==='current'?view:null;
        });
        assert.deepEqual([...after.entries].sort((a,b)=>a-b),native);
        assert.equal(after.query,before.query);assert.equal(after.page,before.page);assert.equal(after.focus,before.focus);
        // Observe the actual departure handler after GPP's capture has run.
        await shortcode.evaluate(`window.addEventListener('pagehide',event=>{
          const root=document.querySelector('[data-ciq2-root]');
          sessionStorage.setItem('gpp-wu21-pagehide',JSON.stringify({trusted:event.isTrusted,
            state:root.dataset.ciq2State,cards:root.querySelectorAll('[data-ciq2-entry]').length}));
        })`);
        await shortcode.navigate(env.WU21_BASE_URL+'/wp-login.php',true);
        const departure=await shortcode.evaluate(`(()=>{
          const result=JSON.parse(sessionStorage.getItem('gpp-wu21-pagehide'));
          sessionStorage.removeItem('gpp-wu21-pagehide');return result;
        })()`);
        assert.deepEqual(departure,{trusted:true,state:'stale',cards:0});
        report.ordinary_visibility={hidden,shown,before,pending,responses,after,departure};
      }catch(error){
        subjectError=error;
        throw error;
      }finally{
        try{setStatus('active');}
        catch(error){throw preserveFailures(subjectError,[stagedFailure('FIXTURE_RESTORATION',error)]);}
      }
    });
  });
  report.ordinary_visibility.browser=visibilityRecords.find(record=>record.name==='INDEPENDENT_BROWSER_IDENTITY');
  checks.push('genuine_shortcode_tab_return_retains_verified_view_and_reconciles_native_change');

  // Independently read the pinned Native Task Model at setup; compare every
  // final permitted text cell against the actual installed shortcode DOM.
  const actualCells = await page.locator('[data-ciq2-entry]').evaluateAll(nodes =>
    Object.fromEntries(nodes.map(node => [
      node.dataset.ciq2Entry,
      {
        student_name: node.querySelector('[data-ciq2-name]').textContent.trim(),
        national_id: node.querySelector('[data-ciq2-national-id]').textContent.trim(),
        school_grade: node.querySelector('[data-ciq2-school-grade]').textContent.trim()
      }
    ])));
  for (const [id, cells] of Object.entries(fixture.expected_final_cells)) {
    assert.deepEqual(actualCells[id], {
      student_name: cells.student_name.trim(),
      national_id: cells.national_id.trim(),
      school_grade: cells.school_grade.trim()
    }, 'final Native Task Model cells diverged on entry ' + id);
  }
  assert.equal(Object.keys(actualCells).length, Object.keys(fixture.expected_final_cells).length);
  checks.push('installed_shortcode_exact_final_native_task_model_cell_parity');

  // The installed shortcode must retain focus on the SAME authorized case
  // when a server-confirmed redraw replaces the old element.
  const focusedId = await page.locator('[data-ciq2-entry]').first().getAttribute('data-ciq2-entry');
  await page.locator('[data-ciq2-detail]').first().focus();
  await page.evaluate(() => document.querySelector('[data-ciq2-refresh]').closest('form').requestSubmit());
  await page.waitForFunction(() => document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'current');
  assert.equal(await page.evaluate(() =>
    document.activeElement.closest('[data-ciq2-entry]')?.dataset.ciq2Entry), focusedId);
  checks.push('same_entry_keyboard_focus_survives_authoritative_refresh');

  // Two independently rendered PHP shortcodes on the same authenticated page:
  // IDs/labels, search, controls, and requested data remain per instance.
  const multi = await context.newPage();
  const multiResponse = await multi.goto(fixture.multi_url, {waitUntil:'networkidle'});
  assert.equal(multiResponse.status(), 200);
  assert.match(multiResponse.headers()['cache-control'] || '', /\bno-store\b/i);
  const roots = multi.locator('[data-ciq2-root]');
  assert.equal(await roots.count(), 2);
  const headingIds = await roots.locator('h2').evaluateAll(nodes => nodes.map(node => node.id));
  const searchIds = await roots.locator('[data-ciq2-search]').evaluateAll(nodes => nodes.map(node => node.id));
  assert.equal(new Set(headingIds).size, 2);
  assert.equal(new Set(searchIds).size, 2);
  await roots.nth(0).locator('[data-ciq2-search]').fill('متن-ساختگی-بدون-تطابق-۹۹۹');
  assert.equal(await roots.nth(0).locator('[data-ciq2-entry]:visible').count(), 0);
  assert.ok((await roots.nth(1).locator('[data-ciq2-entry]:visible').count()) > 0);
  await roots.nth(0).locator('[data-ciq2-search]').fill('');
  checks.push('two_shortcode_instances_have_unique_ids_and_isolated_search');

  // Avoid a screen-reader status burst for each intermediate search keystroke.
  const announcements = await multi.evaluate(async () => {
    const root = document.querySelector('[data-ciq2-root]');
    const output = root.querySelector('[data-ciq2-announcement]');
    const search = root.querySelector('[data-ciq2-search]');
    let changes = 0;
    const observer = new MutationObserver(mutations => { changes += mutations.length; });
    observer.observe(output, {childList:true,characterData:true,subtree:true});
    for (const value of ['الف-یک', 'الف-دو', 'الف-سه']) {
      search.value = value;
      search.dispatchEvent(new Event('input', {bubbles:true}));
    }
    await new Promise(resolve => setTimeout(resolve, 500));
    observer.disconnect();
    search.value = '';
    search.dispatchEvent(new Event('input', {bubbles:true}));
    return changes;
  });
  assert.equal(announcements, 1, 'rapid search emitted repetitive live announcements');
  checks.push('debounced_accessible_search_status_announcements');


  // Dynamic Elementor-like insertion is NOT a widget qualification: no
  // personalized copied HTML may remain while the new root revalidates.
  let releaseRead;
  let signalHeld;
  const requestHeld = new Promise(resolve => { signalHeld = resolve; });
  const readGate = new Promise(resolve => { releaseRead = resolve; });
  await multi.route('**/admin-ajax.php', async route => {
    if (route.request().postData()?.includes('gpp_inbox2_read')) {
      signalHeld();
      await readGate;
    }
    await route.continue();
  });
  await multi.evaluate(() => {
    const clone = document.querySelector('[data-ciq2-root]').cloneNode(true);
    clone.querySelectorAll('[id]').forEach(node => { node.id += '-dynamic'; });
    clone.querySelectorAll('label[for]').forEach(node => { node.htmlFor += '-dynamic'; });
    document.body.appendChild(clone);
  });
  await requestHeld;
  assert.equal(await roots.count(), 3);
  assert.equal(await roots.nth(2).locator('[data-ciq2-entry]').count(), 0);
  assert.equal(await roots.nth(2).getAttribute('data-ciq2-state'), 'syncing');
  releaseRead();
  await multi.waitForFunction(() => {
    const candidate = [...document.querySelectorAll('[data-ciq2-root]')].at(-1);
    return candidate?.dataset.ciq2State === 'current' &&
      candidate.querySelectorAll('[data-ciq2-entry]').length > 0;
  });
  await multi.unroute('**/admin-ajax.php');
  await multi.evaluate(() => {
    window.GPPInbox2.initAll(document);
    window.GPPInbox2.initAll(document);
  });
  let refreshCalls = 0;
  multi.on('request', request => {
    if (request.url().includes('admin-ajax.php') &&
        request.postData()?.includes('gpp_inbox2_read')) refreshCalls++;
  });
  await roots.nth(2).locator('[data-ciq2-refresh]').click();
  await multi.waitForFunction(() =>
    [...document.querySelectorAll('[data-ciq2-root]')].at(-1)?.dataset.ciq2State === 'current');
  assert.equal(refreshCalls, 1, 'repeated initialization duplicated refresh listeners');
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  await multi.waitForFunction(() => document.querySelectorAll('[data-ciq2-root]').length === 2);
  checks.push('dynamic_instance_clears_old_cells_idempotent_init_and_removal');

  // Local test helper: copies only synthetic authorized cards in this
  // disposable browser host. Every inserted copy has distinct DOM IDs.
  await multi.evaluate(() => {
    let serial = 0;
    window.__ciq2SyntheticClone = () => {
      const clone = document.querySelector('[data-ciq2-root]').cloneNode(true);
      const suffix = '-copy-' + (++serial);
      clone.querySelectorAll('[id]').forEach(el => { el.id += suffix; });
      clone.querySelectorAll('label[for]').forEach(el => { el.htmlFor += suffix; });
      const labelled = clone.getAttribute('aria-labelledby');
      if (labelled) clone.setAttribute('aria-labelledby', labelled + suffix);
      return clone;
    };
  });

  // T1/T2: call public initAll synchronously before observer delivery.
  // A mixed authorized+copied-stale list must be blank before any AJAX reply.
  let allowT1, seenT1;
  const t1Request = new Promise(resolve => { seenT1 = resolve; });
  const t1Gate = new Promise(resolve => { allowT1 = resolve; });
  const t1Route = async route => {
    if (route.request().postData()?.includes('gpp_inbox2_read')) {
      seenT1();
      await t1Gate;
    }
    await route.continue();
  };
  await multi.route('**/admin-ajax.php', t1Route);
  const t1 = await multi.evaluate(() => {
    const clone = window.__ciq2SyntheticClone();
    const copied = clone.querySelector('[data-ciq2-entry]').cloneNode(true);
    copied.dataset.ciq2Entry = '999999';
    copied.querySelector('[data-ciq2-name]').textContent = 'SYNTHETIC-COPIED-STALE';
    clone.querySelector('[data-ciq2-list]').appendChild(copied);
    document.body.appendChild(clone);
    window.GPPInbox2.initAll(document); // same JS task; observer not delivered
    return {
      state:clone.dataset.ciq2State,
      cards:clone.querySelectorAll('[data-ciq2-entry]').length,
      hasOld:clone.textContent.includes('SYNTHETIC-COPIED-STALE')
    };
  });
  assert.equal(t1.state, 'syncing');
  assert.equal(t1.cards, 0);
  assert.equal(t1.hasOld, false);
  await t1Request;
  assert.equal(await roots.last().locator('[data-ciq2-entry]').count(), 0);
  allowT1();
  await multi.waitForFunction(() =>
    [...document.querySelectorAll('[data-ciq2-root]')].at(-1)?.dataset.ciq2State === 'current');
  assert.equal(await roots.last().locator('[data-ciq2-entry]').count(), fixture.expected_count);
  await multi.unroute('**/admin-ajax.php', t1Route);
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  checks.push('T1_T2_public_init_clears_mixed_stale_copied_cards_pre_observer');

  // T4: loading the same script twice must never re-enable trusted hydration.
  const exactScript = fs.readFileSync(path.resolve('assets/js/gpp-inbox2.js'), 'utf8');
  const t4 = await multi.evaluate(script => {
    const clone = window.__ciq2SyntheticClone();
    document.body.appendChild(clone);
    (0, eval)(script);
    return {state:clone.dataset.ciq2State, count:clone.querySelectorAll('[data-ciq2-entry]').length};
  }, exactScript);
  assert.equal(t4.count, 0);
  assert.equal(t4.state, 'syncing');
  await multi.waitForFunction(() =>
    [...document.querySelectorAll('[data-ciq2-root]')].at(-1)?.dataset.ciq2State === 'current');
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  checks.push('T4_duplicate_script_cannot_trust_new_copied_root');

  // T5/T7: neither a narrow public mount nor a boolean passed from outside
  // grants initial-server authority.
  const t5 = await multi.evaluate(() => {
    const clone = window.__ciq2SyntheticClone();
    document.body.appendChild(clone);
    window.GPPInbox2.initAll(clone);
    return {state:clone.dataset.ciq2State, cards:clone.querySelectorAll('[data-ciq2-entry]').length};
  });
  assert.equal(t5.state, 'syncing'); assert.equal(t5.cards, 0);
  await multi.waitForFunction(() =>
    [...document.querySelectorAll('[data-ciq2-root]')].at(-1)?.dataset.ciq2State === 'current');
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  const t7 = await multi.evaluate(() => {
    const clone = window.__ciq2SyntheticClone();
    document.body.appendChild(clone);
    window.GPPInbox2.initAll(document, false);
    return {state:clone.dataset.ciq2State, cards:clone.querySelectorAll('[data-ciq2-entry]').length};
  });
  assert.equal(t7.state, 'syncing'); assert.equal(t7.cards, 0);
  await multi.waitForFunction(() =>
    [...document.querySelectorAll('[data-ciq2-root]')].at(-1)?.dataset.ciq2State === 'current');
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  checks.push('T5_T7_public_initialization_has_no_trust_override');

  // T9: malformed roots are sanitized even when missing an essential control.
  const t9 = await multi.evaluate(() => {
    const clone = window.__ciq2SyntheticClone();
    clone.querySelector('[data-ciq2-announcement]').remove();
    document.body.appendChild(clone);
    window.GPPInbox2.initAll(clone);
    return {state:clone.dataset.ciq2State, cards:clone.querySelectorAll('[data-ciq2-entry]').length,
      text:clone.textContent, alerts:clone.querySelectorAll('[role=alert]').length};
  });
  assert.equal(t9.state, 'stale'); assert.equal(t9.cards, 0); assert.equal(t9.alerts, 1);
  assert.doesNotMatch(t9.text, /WU21 Alpha|SYN-PAGING/);
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  checks.push('T9_malformed_root_fail_closed_without_old_cells');
  const malformedDuplicate = await multi.evaluate(() => {
    const clone = window.__ciq2SyntheticClone();
    clone.appendChild(clone.querySelector('[data-ciq2-list]').cloneNode(true));
    document.body.appendChild(clone);
    window.GPPInbox2.initAll(clone);
    return {state:clone.dataset.ciq2State, cards:clone.querySelectorAll('[data-ciq2-entry]').length,
      alerts:clone.querySelectorAll('[role=alert]').length};
  });
  assert.deepEqual(malformedDuplicate, {state:'stale', cards:0, alerts:1});
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  checks.push('T9_duplicate_list_malformed_root_fails_closed');

  // A tampered dynamic scope is rejected by the actual WordPress AJAX
  // admission check, with no pre-confirmation display in the browser.
  const wrongScope = await multi.evaluate(() => {
    const clone = window.__ciq2SyntheticClone();
    clone.dataset.ciq2Form = String(Number(clone.dataset.ciq2Form) + 99999);
    document.body.appendChild(clone);
    window.GPPInbox2.initAll(clone);
    return {state:clone.dataset.ciq2State, cards:clone.querySelectorAll('[data-ciq2-entry]').length};
  });
  assert.equal(wrongScope.state, 'syncing'); assert.equal(wrongScope.cards, 0);
  await multi.waitForFunction(() =>
    [...document.querySelectorAll('[data-ciq2-root]')].at(-1)?.dataset.ciq2State === 'stale');
  assert.equal(await roots.last().locator('[data-ciq2-entry]').count(), 0);
  await multi.evaluate(() => [...document.querySelectorAll('[data-ciq2-root]')].at(-1).remove());
  checks.push('dynamic_wrong_scope_cannot_display_copied_cards');

  // Pending response must never resurrect a destroyed/remounted instance.
  let releaseAbort, sawAbort;
  const abortSeen = new Promise(resolve => { sawAbort = resolve; });
  const abortGate = new Promise(resolve => { releaseAbort = resolve; });
  const abortRoute = async route => {
    if (route.request().postData()?.includes('gpp_inbox2_read')) {
      sawAbort();
      await abortGate;
    }
    try { await route.continue(); } catch (_) { /* Request aborted by the client. */ }
  };
  await multi.route('**/admin-ajax.php', abortRoute);
  const teardown = await multi.evaluate(() => {
    const root = window.__ciq2SyntheticClone();
    document.body.appendChild(root);
    window.GPPInbox2.initAll(root);
    window.__ciq2DisposedRoot = root;
    return {state:root.dataset.ciq2State, cards:root.querySelectorAll('[data-ciq2-entry]').length};
  });
  assert.equal(teardown.state, 'syncing'); assert.equal(teardown.cards, 0);
  await abortSeen;
  await multi.evaluate(() => {
    window.GPPInbox2.destroy(window.__ciq2DisposedRoot);
    window.__ciq2DisposedRoot.remove();
  });
  releaseAbort();
  await multi.unroute('**/admin-ajax.php', abortRoute);
  await multi.waitForTimeout(100);
  const afterAbort = await multi.evaluate(() => ({
    state:window.__ciq2DisposedRoot.dataset.ciq2State,
    cards:window.__ciq2DisposedRoot.querySelectorAll('[data-ciq2-entry]').length
  }));
  assert.equal(afterAbort.state, 'stale');
  assert.equal(afterAbort.cards, 0);
  checks.push('destroy_aborts_pending_read_without_resurrecting_old_cards');

  // T8/T10: in-place *host* edits of a mounted root are explicitly unsupported,
  // not claimed fail-closed. A supported rebind uses destroy + new root and
  // always begins with cleared cards. GPP's own draw() mutations are unchanged.
  const unsupported = await multi.evaluate(() => {
    const root = document.querySelector('[data-ciq2-root]');
    const originalScope = root.dataset.ciq2Form;
    const oldCount = root.querySelectorAll('[data-ciq2-entry]').length;
    const extra = root.querySelector('[data-ciq2-entry]').cloneNode(true);
    extra.dataset.ciq2Entry = '999998';
    root.querySelector('[data-ciq2-list]').appendChild(extra);
    root.dataset.ciq2Form = '999997';
    const snapshot = {state:root.dataset.ciq2State,
      cardCount:root.querySelectorAll('[data-ciq2-entry]').length,
      scope:root.dataset.ciq2Form};
    extra.remove();
    root.dataset.ciq2Form = originalScope;
    return {...snapshot, oldCount};
  });
  assert.equal(unsupported.state, 'current');
  assert.equal(unsupported.cardCount, unsupported.oldCount + 1);
  assert.equal(unsupported.scope, '999997');
  const t8t10 = await multi.evaluate(() => {
    const previous = document.querySelector('[data-ciq2-root]');
    const replacement = window.__ciq2SyntheticClone();
    window.GPPInbox2.destroy(previous);
    previous.replaceWith(replacement);
    window.GPPInbox2.initAll(replacement);
    return {state:replacement.dataset.ciq2State,
      cards:replacement.querySelectorAll('[data-ciq2-entry]').length};
  });
  assert.equal(t8t10.state, 'syncing'); assert.equal(t8t10.cards, 0);
  await multi.waitForFunction(() =>
    document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'current');
  assert.equal(await roots.count(), 2);
  checks.push('T8_T10_unsupported_inplace_mutation_and_supported_replacement_revalidation');

  // Parent-constrained layout at desktop viewport: genuine CSS container query,
  // not only a narrow device-width media query.
  await multi.setViewportSize({width:1440,height:900});
  await multi.evaluate(() => {
    const parent = document.querySelector('[data-ciq2-root]').parentElement;
    parent.style.width = '390px';
    parent.style.maxWidth = '390px';
  });
  const columns = await roots.first().locator('[data-ciq2-entry]').first().evaluate(node =>
    getComputedStyle(node).gridTemplateColumns.trim().split(/\s+/).length);
  assert.equal(columns, 2, 'narrow parent did not stack the case row');
  checks.push('desktop_viewport_with_390px_parent_uses_mobile_card_columns');
  await multi.close();

  // A valid nonce for this page/form must not authorize a different target.
  const tamperResults = await page.evaluate(async () => {
    const root = document.querySelector('[data-ciq2-root]');
    const args = {
      action: 'gpp_inbox2_read', nonce: root.dataset.ciq2Nonce,
      page_id: root.dataset.ciq2Page, form_id: root.dataset.ciq2Form,
      native_page_id: root.dataset.ciq2NativePage
    };
    const outcomes = [];
    for (const property of ['form_id', 'native_page_id']) {
      const params = {...args, [property]: String(Number(args[property]) + 1)};
      const response = await fetch(root.dataset.ciq2Ajax, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'},
        body: new URLSearchParams(params)
      });
      outcomes.push({status: response.status, payload: await response.json()});
    }
    return outcomes;
  });
  for (const check of tamperResults) {
    assert.equal(check.status, 403);
    assert.equal(check.payload.success, false);
    assert.equal(check.payload.data?.reason, 'authorization_required');
  }
  checks.push('forged_form_and_native_page_ajax_targets_rejected');

  const firstName = await page.locator('[data-ciq2-name]').first().innerText();
  assert.ok(firstName.trim().length > 0);
  assert.ok(await page.locator('[data-ciq2-national-id]').first().innerText());
  assert.ok(await page.locator('[data-ciq2-school-grade]').first().innerText());
  await page.locator('[data-ciq2-search]').fill(firstName);
  assert.ok((await visible(page)).length > 0);
  await page.locator('[data-ciq2-search]').fill('');
  checks.push('final_native_cells_and_bounded_local_search');

  const detail = await page.locator('a[data-ciq2-detail]').first().getAttribute('href');
  const native = new URL(detail);
  assert.equal(native.searchParams.get('page'), 'gravityflow-inbox');
  assert.equal(native.searchParams.get('view'), 'entry');
  assert.equal(Number(native.searchParams.get('id')), fixture.form_id);
  assert.ok(received.includes(Number(native.searchParams.get('lid'))));
  const [detailResponse] = await Promise.all([page.waitForNavigation({waitUntil: 'domcontentloaded'}), page.locator('a[data-ciq2-detail]').first().click()]);
  assert.equal(detailResponse?.status(), 200);
  const landed = new URL(page.url());
  assert.equal(landed.origin, native.origin);
  for (const key of ['page', 'view', 'id', 'lid']) assert.equal(landed.searchParams.get(key), native.searchParams.get(key));
  try {
    // The host may float children out of a zero-height wrapper. Qualify
    // the actual native content and controls, not the wrapper's box.
    const entryId = Number(native.searchParams.get('lid'));
    const expectedId = fixture.expected_final_cells[String(entryId)]?.national_id?.trim();
    assert.ok(expectedId, 'Independent native task oracle lacks national ID');
    const root = page.locator('.gravityflow_workflow_detail');
    assert.equal(await root.count(), 1);
    const table = root.locator('.entry-detail-view');
    await table.waitFor({state:'visible', timeout:15000});
    const heading = table.locator('thead th').first();
    await heading.waitFor({state:'visible'});
    const headingText = await heading.innerText();
    assert.match(headingText, new RegExp('(^|\\D)' + entryId + '(\\D|$)'), 'Native detail heading has wrong entry identity');
    const nationalId = table.getByText(expectedId, {exact:true});
    await nationalId.waitFor({state:'visible',timeout:15000});
    await nationalId.scrollIntoViewIfNeeded();
    assert.ok(await nationalId.evaluate(el => {
      for (let n=el;n;n=n.parentElement) {
        const s=getComputedStyle(n);
        if(s.display==='none'||s.visibility!=='visible'||Number(s.opacity)===0) return false;
      }
      const range=document.createRange(); range.selectNodeContents(el);
      return [...range.getClientRects()].some(r=>{
        const x=(r.left+r.right)/2, y=(r.top+r.bottom)/2;
        return r.width>0&&r.height>0&&x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&el.contains(document.elementFromPoint(x,y));
      });
    }), 'Expected entry value is clipped or covered');
    const buttons = root.locator('.gravityflow-action-buttons').locator('button:visible,input[type="submit"]:visible,input[type="button"]:visible');
    assert.ok(await buttons.count() >= 2, 'Expected native approval controls missing');
    for (const control of await buttons.all()) {
      assert.ok(await control.isEnabled(), 'Native approval control disabled');
      await control.click({trial:true,timeout:5000});
    }
    report.entry_detail_behavior={entryId,expectedValueVisible:true,approvalControlsActionable:await buttons.count(),
      wrapperHeight:await root.evaluate(el=>el.getBoundingClientRect().height),status:'PASS'};
  } catch (detailFailure) {
    // Diagnostic only: preserve the original behavioral assertion and failure.
    // Compare the same synthetic actor and native route with/without GPP.
    const observeDetail = async p => p.evaluate(() => {
      const summarize = node => {
        if (!node) return null;
        const cs = getComputedStyle(node), rect = node.getBoundingClientRect();
        return {tag:node.tagName,id:node.id,className:String(node.className),hidden:node.hidden,
          display:cs.display,visibility:cs.visibility,opacity:cs.opacity,
          width:rect.width,height:rect.height,inline:node.getAttribute('style')};
      };
      const root = document.querySelector('.gravityflow_workflow_detail');
      const chain = [];
      for(let node=root;node;node=node.parentElement) chain.push(summarize(node));
      const matches=[];
      for(const sheet of document.styleSheets) {
        try {
          const walk = rules => {
            for(const rule of rules) {
              if(rule.selectorText && rule.style && /(?:display|visibility|height|opacity)\s*:/.test(rule.style.cssText)) {
                for(let node=root;node;node=node.parentElement) {
                  try {if(node.matches(rule.selectorText)) matches.push({node:node.tagName,id:node.id,selector:rule.selectorText,style:rule.style.cssText,source:sheet.href});} catch {}
                }
              }
              if(rule.cssRules) walk(rule.cssRules);
            }
          };
          walk(sheet.cssRules);
        } catch {}
      }
      return {url:location.href,chain,matchedRules:matches.slice(0,120),form:summarize(root?.querySelector('form')),
        action:summarize(root?.querySelector('.gravityflow-action-buttons')),
        dossier:summarize(root?.querySelector('.gpp-entry-dossier')),
        poststuff:summarize(root?.querySelector('#poststuff')),postBody:summarize(root?.querySelector('#post-body')),
        content:summarize(root?.querySelector('#post-body-content')),entryView:summarize(root?.querySelector('.entry-detail-view')),
        sidebar:summarize(root?.querySelector('#postbox-container-1')),
        rootTextLength:root?.innerText.length ?? 0};
    });
    try {
      report.detail_visibility_discriminator={with_gpp:await observeDetail(page)};
      const targetUrl=page.url();
      assert.equal(new URL(targetUrl).origin,env.WU21_BASE_URL);
      const plugin='gravity-presentation-profiles/gravity-presentation-profiles.php';
      const originalActive=JSON.parse(wp('echo wp_json_encode(array_values(get_option("active_plugins")));'));
      assert.ok(originalActive.includes(plugin));
      try {
        wp('deactivate_plugins("'+plugin+'");');
        const active=JSON.parse(wp('echo wp_json_encode(array_values(get_option("active_plugins")));'));
        assert.ok(!active.includes(plugin));
        const bare=await context.newPage();
        try {
          const response=await bare.goto(targetUrl,{waitUntil:'networkidle'});
          report.detail_visibility_discriminator.without_gpp={status:response?.status(),...await observeDetail(bare)};
        } finally {await bare.close();}
      } finally {
        wp('activate_plugin("'+plugin+'");');
        assert.deepEqual(JSON.parse(wp('echo wp_json_encode(array_values(get_option("active_plugins")));')).sort(),originalActive.sort());
      }
    } catch (diagnosticError) {
      report.detail_visibility_discriminator_error=String(diagnosticError?.stack||diagnosticError);
    }
    // A failed behavioral assertion remains a qualification failure.
    // Continue independent controls only where the actual table/action are
    // present in this authenticated route. Never count a failed check 22 as PASS.
    retainedDetailFailure=detailFailure;
    await page.locator('.gravityflow_workflow_detail .entry-detail-view').waitFor({state:'visible',timeout:15000});
    await page.locator('.gravityflow_workflow_detail .gravityflow-action-buttons').waitFor({state:'visible',timeout:15000});
    report.independent_remainder_after_entry_detail_behavior_failure=true;
  }
  const detailText = await page.locator('.gravityflow_workflow_detail').innerText();
  assert.doesNotMatch(detailText, /You don't have permission to view this entry\./);
  if(!retainedDetailFailure) checks.push('authentic_native_entry_detail_renderer_and_navigation');

  await page.goBack({waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'current');
  await page.locator('[data-ciq2-refresh]').click();
  await page.waitForFunction(() => document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'current');
  assert.deepEqual([...await ids(page)].sort((a,b)=>a-b), expected);
  checks.push('manual_refresh_and_detail_return');

  // Real-browser quarantine and same-card recovery on the installed Shortcode ZIP.
  const quarantineEntryId = Number(fixture.expected_fifo_ids[0]);
  const nidFieldId = Number(fixture.national_id_field_id);
  const originalRowCells = fixture.expected_final_cells[String(quarantineEntryId)];
  const expectedOriginalNid = originalRowCells?.national_id?.trim();
  assert.ok(Number.isSafeInteger(quarantineEntryId) && quarantineEntryId > 0, 'QUARANTINE_ENTRY_ID_INVALID');
  assert.ok(Number.isSafeInteger(nidFieldId) && nidFieldId > 0, 'QUARANTINE_NID_FIELD_ID_INVALID');
  assert.ok(typeof expectedOriginalNid === 'string' && expectedOriginalNid.length > 0, 'QUARANTINE_ORIGINAL_NID_MISSING');
  const readNidField = () => wp(
    '$e=GFAPI::get_entry(' + quarantineEntryId + ');' +
    'if(!is_array($e))throw new RuntimeException("SHORTCODE_Q_ENTRY_MISSING");' +
    'echo (string)rgar($e,"' + nidFieldId + '");'
  );
  const setNidField = value => wp(
    '$ok=GFAPI::update_entry_field(' + quarantineEntryId + ',"' + nidFieldId + '",' + JSON.stringify(value) + ');' +
    'if(!$ok||is_wp_error($ok))throw new RuntimeException("SHORTCODE_Q_UPDATE_FAILED");' +
    '$e=GFAPI::get_entry(' + quarantineEntryId + ');' +
    'if(!is_array($e)||(string)rgar($e,"' + nidFieldId + '")!==' + JSON.stringify(value) + ')throw new RuntimeException("SHORTCODE_Q_READBACK_MISMATCH");'
  );
  const refreshShortcode = async () => {
    const [resp] = await Promise.all([
      page.waitForResponse(
        r => r.url().includes('/admin-ajax.php') && (r.request().postData() || '').includes('gpp_inbox2_read'),
        {timeout: 30000}
      ),
      page.locator('[data-ciq2-refresh]').click(),
    ]);
    assert.equal(resp.status(), 200, 'SHORTCODE_Q_REFRESH_HTTP_STATUS');
    await page.waitForFunction(() => document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'current', null, {timeout: 30000});
  };
  assert.equal(readNidField(), expectedOriginalNid, 'SHORTCODE_Q_BASELINE_NID_MISMATCH');
  const sortAsc = list => [...list].sort((a, b) => a - b);
  let quarantineMutated = false;
  let primaryQError = null;
  try {
    quarantineMutated = true;
    setNidField('');
    await refreshShortcode();
    assert.equal(await page.locator('[data-ciq2-entry]').count(), fixture.expected_count, 'SHORTCODE_Q_TOTAL_COUNT_CHANGED');
    const qState = await page.locator('[data-ciq2-entry]').evaluateAll((nodes, targetId) => {
      const quarantined = nodes.filter(n => n.dataset.ciq2Quarantined === 'true');
      const healthy = nodes.filter(n => n.dataset.ciq2Entry !== String(targetId));
      const target = nodes.find(n => n.dataset.ciq2Entry === String(targetId));
      const warn = target?.querySelector('[data-ciq2-warning]');
      const warnStyle = warn ? getComputedStyle(warn) : null;
      const warnRect = warn ? warn.getBoundingClientRect() : null;
      const detailLink = target?.querySelector('a[data-ciq2-detail]');
      return {
        allIds: nodes.map(n => Number(n.dataset.ciq2Entry)),
        healthyIds: healthy.map(n => Number(n.dataset.ciq2Entry)),
        quarantinedIds: quarantined.map(n => n.dataset.ciq2Entry),
        healthyHasFlag: healthy.some(n => n.hasAttribute('data-ciq2-quarantined') || n.classList.contains('ciq2-case--quarantined') || !!n.querySelector('[data-ciq2-warning]')),
        healthyCount: healthy.length,
        hasClass: !!target?.classList.contains('ciq2-case--quarantined'),
        invalidFields: target?.dataset.ciq2InvalidFields || '',
        name: target?.querySelector('[data-ciq2-name]')?.textContent.trim() || '',
        nid: target?.querySelector('[data-ciq2-national-id]')?.textContent.trim() || '',
        schoolGrade: target?.querySelector('[data-ciq2-school-grade]')?.textContent.trim() || '',
        detailHref: detailLink?.getAttribute('href') || '',
        detailVisible: !!detailLink && detailLink.checkVisibility({opacityProperty: true, visibilityProperty: true}),
        warningPresent: !!warn,
        warningRole: warn?.getAttribute('role') || '',
        warningText: warn?.textContent.trim() || '',
        warningVisible: !!warn && warnStyle?.display !== 'none' && warnStyle?.visibility === 'visible' && (warnRect?.width || 0) > 0 && (warnRect?.height || 0) > 0,
      };
    }, quarantineEntryId);
    assert.deepEqual(sortAsc(qState.allIds), expected, 'SHORTCODE_Q_EXACT_ALL_IDS_MISMATCH');
    assert.deepEqual(sortAsc(qState.healthyIds), expected.filter(id => id !== quarantineEntryId), 'SHORTCODE_Q_EXACT_HEALTHY_IDS_MISMATCH');
    assert.deepEqual(qState.quarantinedIds, [String(quarantineEntryId)], 'SHORTCODE_Q_WRONG_CARD_QUARANTINED');
    assert.equal(qState.healthyHasFlag, false, 'SHORTCODE_Q_HEALTHY_CARD_TAINTED');
    assert.equal(qState.hasClass, true, 'SHORTCODE_Q_CLASS_MISSING');
    assert.equal(qState.invalidFields, 'national_id', 'SHORTCODE_Q_INVALID_FIELDS_MISMATCH');
    assert.equal(qState.nid, 'نامشخص', 'SHORTCODE_Q_PLACEHOLDER_MISSING');
    assert.equal(qState.name, originalRowCells.student_name.trim(), 'SHORTCODE_Q_HEALTHY_NAME_LOST');
    assert.equal(qState.schoolGrade, originalRowCells.school_grade.trim(), 'SHORTCODE_Q_HEALTHY_GRADE_LOST');
    assert.equal(qState.detailVisible, true, 'SHORTCODE_Q_DETAIL_NOT_VISIBLE');
    const qDetailUrl = new URL(qState.detailHref);
    assert.equal(qDetailUrl.searchParams.get('page'), 'gravityflow-inbox', 'SHORTCODE_Q_DETAIL_PAGE');
    assert.equal(qDetailUrl.searchParams.get('view'), 'entry', 'SHORTCODE_Q_DETAIL_VIEW');
    assert.equal(Number(qDetailUrl.searchParams.get('lid')), quarantineEntryId, 'SHORTCODE_Q_DETAIL_LID');
    assert.equal(qState.warningPresent, true, 'SHORTCODE_Q_WARNING_MISSING');
    assert.equal(qState.warningVisible, true, 'SHORTCODE_Q_WARNING_NOT_VISIBLE');
    assert.notEqual(qState.warningRole, 'alert', 'SHORTCODE_Q_WARNING_MUST_NOT_USE_ALERT_ROLE');
    assert.match(qState.warningText, /نیاز به بررسی/, 'SHORTCODE_Q_BADGE_MISSING');
    assert.match(qState.warningText, /فیلد ناقص یا نامعتبر: کد ملی/, 'SHORTCODE_Q_WARNING_TEXT_MISMATCH');

    setNidField(expectedOriginalNid);
    quarantineMutated = false;
    await refreshShortcode();
    assert.equal(await page.locator('[data-ciq2-quarantined="true"]').count(), 0, 'SHORTCODE_Q_NOT_RECOVERED');
    assert.equal(await page.locator('[data-ciq2-warning]').count(), 0, 'SHORTCODE_Q_WARNING_STILL_PRESENT');
    const recovered = await page.locator('[data-ciq2-entry="' + quarantineEntryId + '"]').evaluate(node => ({
      hasClass: node.classList.contains('ciq2-case--quarantined'),
      nid: node.querySelector('[data-ciq2-national-id]')?.textContent.trim() || '',
    }));
    assert.equal(recovered.hasClass, false, 'SHORTCODE_Q_RECOVERY_CLASS_RETAINED');
    assert.equal(recovered.nid, expectedOriginalNid, 'SHORTCODE_Q_RECOVERY_NID_MISMATCH');
    assert.deepEqual([...await ids(page)].sort((a,b)=>a-b), expected, 'SHORTCODE_Q_RECOVERY_SET_MISMATCH');
    report.shortcode_quarantine_recovery = {
      entryId: quarantineEntryId,
      quarantinedCount: qState.quarantinedIds.length,
      healthyCount: qState.healthyCount,
      healthyIdsExactMatch: true,
      warningVisible: qState.warningVisible,
      recoveredSameEntry: true,
    };
  } catch (err) {
    primaryQError = err;
    throw err;
  } finally {
    if (quarantineMutated) {
      try { setNidField(expectedOriginalNid); }
      catch (restoreError) {
        if (!primaryQError) throw restoreError;
        console.error('SHORTCODE_Q_RESTORE_FAILED', restoreError);
      }
    }
  }
  checks.push('installed_zip_shortcode_real_quarantine_and_recovery');

  await page.evaluate(() => document.querySelector('[data-ciq2-root]').dataset.ciq2Nonce = 'invalid');
  await page.locator('[data-ciq2-refresh]').click();
  await page.waitForFunction(() => document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'stale');
  assert.deepEqual(await ids(page), []);
  checks.push('invalid_nonce_clears_stale_task_cards');

  await page.reload({waitUntil: 'networkidle'});
  assert.deepEqual([...await ids(page)].sort((a,b)=>a-b), expected);
  await context.clearCookies();
  await page.locator('[data-ciq2-refresh]').click();
  await page.waitForFunction(() => document.querySelector('[data-ciq2-root]')?.dataset.ciq2State === 'stale');
  assert.deepEqual(await ids(page), []);
  checks.push('expired_login_clears_old_authorized_cells');
  // Preserve native failure separately from a genuinely empty authorized list.
  const viewerEvidence = report.second_actor_authorization_parity = {
    stage:'fixture', expected_actor_id:fixture.viewer_id, form_id:fixture.form_id,
    page_id:fixture.page_id, native_page_id:fixture.native_page_id,
    tested_head:env.GPP_INBOX2_TESTED_HEAD || null,
    repository_sha:env.GPP_WU21_REPOSITORY_SHA || null,
    fixture_version:fixture.version, installed_version:report.installedVersion,
    native:{status:'NOT_OBSERVED'}, http:null, session:null, inbox:null
  };
  let viewerContext, viewerError;
  try {
    const validId = id => Number.isSafeInteger(id) && id > 0;
    assert.ok([fixture.viewer_id, fixture.operator_id, fixture.form_id, fixture.page_id,
      fixture.native_page_id].every(validId), 'SECOND_ACTOR_FIXTURE_ID_INVALID');
    assert.notEqual(fixture.viewer_id, fixture.operator_id, 'SECOND_ACTOR_FIXTURE_NOT_DISTINCT');
    const expectedUrl = new URL(fixture.url);
    assert.equal(expectedUrl.origin, env.WU21_BASE_URL, 'SECOND_ACTOR_FIXTURE_ORIGIN');
    viewerEvidence.stage = 'native_read';
    const viewerQuery = `
      wp_set_current_user(${fixture.viewer_id});
      $out=['status'=>'ACTOR_MISMATCH','actor_id'=>get_current_user_id(),
        'authenticated'=>is_user_logged_in(),'count'=>null,'ids'=>null];
      if ($out['authenticated'] && $out['actor_id']===${fixture.viewer_id}) {
        try {
          $a=apply_filters('gravityflow_inbox_args',array_merge(Gravity_Flow_Inbox::get_defaults(),
            ['form_id'=>${fixture.form_id},'paging'=>['offset'=>0,'page_size'=>2001]]));
          $n=-1;
          $p=Gravity_Flow_API::get_inbox_entries($a,$n);
          $out['count']=is_int($n) ? $n : null;
          if (is_wp_error($p)) { $out['status']='WP_ERROR'; }
          elseif (!is_array($p)) { $out['status']='INVALID_RESPONSE'; }
          else {
            $out['ids']=[];
            foreach ($p as $entry) {
              $id=is_array($entry) ? ($entry['id'] ?? null) : null;
              if (!(is_int($id)||is_string($id)) || !preg_match('/^[1-9][0-9]*$/D',(string)$id)
                  || (string)(int)$id!==(string)$id || (int)$id>9007199254740991) {
                $out['ids']=null; break;
              }
              $out['ids'][]=(int)$id;
            }
            $out['status']=$out['ids']===null ? 'INVALID_ID' :
              ($out['count']!==count($p) ? 'INCOMPLETE_COUNT' : 'OK');
          }
        } catch (Throwable $e) { $out['status']='NATIVE_EXCEPTION'; }
      }
      echo wp_json_encode($out);`;
    try {
      const observed = JSON.parse(wp(viewerQuery));
      const statuses = ['OK','WP_ERROR','INVALID_RESPONSE','INCOMPLETE_COUNT','INVALID_ID',
        'ACTOR_MISMATCH','NATIVE_EXCEPTION'];
      viewerEvidence.native = {
        status:statuses.includes(observed?.status) ? observed.status : 'INVALID_ENVELOPE',
        actor_id:validId(observed?.actor_id) ? observed.actor_id : null,
        authenticated:typeof observed?.authenticated==='boolean' ? observed.authenticated : null,
        count:Number.isSafeInteger(observed?.count) ? observed.count : null,
        ids:Array.isArray(observed?.ids) && observed.ids.every(validId) ? observed.ids : null
      };
    } catch (error) {
      // Do not copy subprocess stdout/stderr into this witness.
      viewerEvidence.native = {status:'CLI_OR_JSON_FAILURE'};
    }

    viewerEvidence.stage = 'browser_navigation';
    viewerContext = await browser.newContext({viewport: {width: 390, height: 844}});
    await viewerContext.addCookies(cookies(fixture.viewer_id));
    const viewerPage = await viewerContext.newPage();
    const viewerResponse = await viewerPage.goto(fixture.url, {waitUntil:'networkidle'});
    viewerEvidence.http = {
      status:viewerResponse?.status() ?? null,
      route_matches:viewerResponse?.url()===expectedUrl.href && viewerPage.url()===expectedUrl.href,
      no_store:/\bno-store\b/i.test(viewerResponse?.headers()['cache-control'] || '')
    };
    assert.equal(viewerEvidence.http.status, 200, 'SECOND_ACTOR_HTTP_STATUS');
    assert.ok(viewerEvidence.http.route_matches, 'SECOND_ACTOR_HTTP_ROUTE');
    assert.ok(viewerEvidence.http.no_store, 'SECOND_ACTOR_HTTP_NO_STORE');

    // WordPress core's users/me resolves the actor independently of GPP.
    // Playwright's context.request shares the page's cookie jar; no nonce or
    // cookie is copied to the report (including the failure path).
    viewerEvidence.stage = 'browser_session';
    const session = viewerEvidence.session = {
      status:'NONCE_REQUEST_FAILED', nonce_http:null, actor_http:null, actor_id:null
    };
    try {
      const nonceUrl = new URL('/wp-admin/admin-ajax.php?action=rest-nonce', expectedUrl.origin);
      const actorUrl = new URL('/wp-json/wp/v2/users/me?context=embed&_fields=id', expectedUrl.origin);
      const options = {maxRedirects:0, timeout:10000, headers:{'Cache-Control':'no-store'}};
      const nonceResponse = await viewerContext.request.get(nonceUrl.href, options);
      session.nonce_http = nonceResponse.status();
      session.status = 'NONCE_HTTP_FAILURE';
      if (session.nonce_http===200) {
        session.status = 'INVALID_NONCE_RESPONSE';
        const nonce = (await nonceResponse.text()).trim();
        if (/^[a-f0-9]{10}$/.test(nonce)) {
          session.status = 'ACTOR_REQUEST_FAILED';
          const actorResponse = await viewerContext.request.get(actorUrl.href,
            {...options, headers:{...options.headers,'X-WP-Nonce':nonce}});
          session.actor_http = actorResponse.status();
          session.status = 'ACTOR_HTTP_FAILURE';
          if (session.actor_http===200) {
            session.status = 'INVALID_ACTOR_RESPONSE';
            const actor = await actorResponse.json();
            if (validId(actor?.id)) { session.actor_id=actor.id; session.status='OK'; }
          }
        }
      }
    } catch (error) { /* retain sanitized stage/status, never request logs or response bodies */ }

    viewerEvidence.stage = 'current_inbox';
    viewerEvidence.inbox = await viewerPage.evaluate(expectedHref => {
      const roots = [...document.querySelectorAll('[data-ciq2-root]')];
      const root = roots[0];
      const lists = root ? [...root.querySelectorAll('[data-ciq2-list]')] : [];
      const cards = lists[0] ? [...lists[0].querySelectorAll('[data-ciq2-entry]')] : [];
      const id = value => /^[1-9][0-9]*$/.test(value || '') && Number.isSafeInteger(Number(value))
        ? Number(value) : null;
      const shown = node => !!node && !node.closest('[hidden],[aria-hidden="true"]') &&
        node.checkVisibility({opacityProperty:true,visibilityProperty:true});
      const state = root?.dataset.ciq2State;
      return {
        route_matches:location.href===expectedHref, document_visible:!document.hidden,
        root_count:roots.length, root_visible:shown(root),
        state:['current','stale','pending','syncing'].includes(state) ? state : null,
        verified:!!root?.dataset.ciq2VerifiedAt, core_present:typeof window.GPPInbox2?.initAll==='function',
        page_id:id(root?.dataset.ciq2Page), form_id:id(root?.dataset.ciq2Form),
        native_page_id:id(root?.dataset.ciq2NativePage), shortcode:!!root && !root.dataset.ciq2Element,
        list_count:lists.length,
        search_empty:root?.querySelector('[data-ciq2-search]')?.value==='',
        empty_visible:shown(root?.querySelector('[data-ciq2-empty]')),
        no_results_visible:shown(root?.querySelector('[data-ciq2-no-results]')),
        ids:cards.map(node=>id(node.dataset.ciq2Entry)),
        document_ids:[...document.querySelectorAll('[data-ciq2-entry]')].map(node=>id(node.dataset.ciq2Entry)),
        visible_ids:cards.filter(shown).map(node=>id(node.dataset.ciq2Entry))
      };
    }, expectedUrl.href);

    viewerEvidence.stage = 'native_assertions';
    const native = viewerEvidence.native;
    if (native?.status==='CLI_OR_JSON_FAILURE') {
      throw stagedFailure('SECOND_ACTOR_NATIVE_CLI', new Error('Native subprocess or JSON decoding failed'));
    }
    assert.equal(native?.status, 'OK', 'SECOND_ACTOR_NATIVE_READ_INCOMPLETE');
    assert.equal(native.actor_id, fixture.viewer_id, 'SECOND_ACTOR_NATIVE_IDENTITY');
    assert.equal(native.authenticated, true, 'SECOND_ACTOR_NATIVE_NOT_AUTHENTICATED');
    assert.ok(Array.isArray(native.ids) && native.ids.every(validId), 'SECOND_ACTOR_NATIVE_IDS_INVALID');
    assert.equal(native.count, native.ids.length, 'SECOND_ACTOR_NATIVE_COUNT');
    assert.equal(new Set(native.ids).size, native.ids.length, 'SECOND_ACTOR_NATIVE_DUPLICATES');

    viewerEvidence.stage = 'session_assertions';
    assert.equal(viewerEvidence.session.status, 'OK', 'SECOND_ACTOR_SESSION_UNVERIFIED');
    assert.equal(viewerEvidence.session.actor_id, fixture.viewer_id, 'SECOND_ACTOR_BROWSER_IDENTITY');
    viewerEvidence.stage = 'inbox_assertions';
    const inbox = viewerEvidence.inbox;
    assert.ok(inbox.route_matches && inbox.document_visible && inbox.root_visible && inbox.verified &&
      inbox.core_present && inbox.shortcode && inbox.search_empty, 'SECOND_ACTOR_CURRENT_VIEW_INVALID');
    assert.equal(inbox.root_count, 1, 'SECOND_ACTOR_ROOT_COUNT');
    assert.equal(inbox.list_count, 1, 'SECOND_ACTOR_LIST_COUNT');
    assert.equal(inbox.state, 'current', 'SECOND_ACTOR_ROOT_NOT_CURRENT');
    assert.deepEqual([inbox.page_id,inbox.form_id,inbox.native_page_id],
      [fixture.page_id,fixture.form_id,fixture.native_page_id], 'SECOND_ACTOR_VIEW_SCOPE');
    assert.ok(inbox.ids.every(validId) && inbox.document_ids.every(validId), 'SECOND_ACTOR_UI_IDS_INVALID');
    assert.equal(new Set(inbox.ids).size, inbox.ids.length, 'SECOND_ACTOR_UI_DUPLICATES');
    const sorted = values => [...values].sort((a,b)=>a-b);
    assert.deepEqual(sorted(inbox.document_ids), sorted(inbox.ids), 'SECOND_ACTOR_CARDS_OUTSIDE_LIST');
    assert.deepEqual(sorted(inbox.ids), sorted(native.ids), 'SECOND_ACTOR_EXACT_NATIVE_IDS');
    assert.equal(inbox.empty_visible, native.ids.length===0, 'SECOND_ACTOR_EMPTY_STATE');
    assert.equal(inbox.no_results_visible, false, 'SECOND_ACTOR_FILTERED_VIEW');
    assert.equal(inbox.visible_ids.length, Math.min(20,native.ids.length), 'SECOND_ACTOR_VISIBLE_PAGE_COUNT');
    viewerEvidence.stage = 'parity_verified';
  } catch (error) {
    viewerError = error instanceof assert.AssertionError || error?.phase
      ? error : stagedFailure('SECOND_ACTOR_OBSERVATION', new Error(viewerEvidence.stage));
  } finally {
    let viewerCloseError;
    try { if (viewerContext) await viewerContext.close(); }
    catch (error) {
      viewerEvidence.cleanup='FAILED';
      viewerCloseError=stagedFailure('SECOND_ACTOR_CONTEXT_CLOSE',new Error('Context cleanup failed'));
    }
    const failure = preserveFailures(viewerError, [viewerCloseError]);
    if (failure) throw failure;
  }
  checks.push('second_actor_exact_native_list_authorization_parity');
  // The existing WU21 installed-package identity, native task oracle and
  // listener checks still govern this run. Reuse the connected admin journey;
  // do not change the Atomic/BFCache harness or its existing assertions.
  const journeyAdmin = await browser.newContext({viewport:{width:1280,height:900}});
  const journeyViewer = await browser.newContext({viewport:{width:1280,height:900}});
  try {
    await journeyAdmin.addCookies(cookies(fixture.operator_id));
    await journeyViewer.addCookies(cookies(fixture.viewer_id));
    report.gpp18_connected = await runConnectedAdminJourney({
      page:await journeyAdmin.newPage(),baseUrl:env.WU21_BASE_URL,installedFixture:fixture,
      viewerPage:await journeyViewer.newPage()
    });
    checks.push('gpp18_connected_admin_print_inbox_installed_zip');
  } finally {
    await journeyAdmin.close();
    await journeyViewer.close();
  }
  await pageErrors.flush();
  pageErrors.assertClean();
  checks.push(
    pageErrors.known.length === 0
      ? 'no_page_javascript_exceptions'
      : 'no_unclassified_page_javascript_exceptions_with_isolated_upstream_gf_limitation'
  );
  report.client_script_health = {
    unclassified_page_error_count: pageErrors.fatal.length,
    upstream_known_error_count: pageErrors.known.length,
    entry_detail_client_script_clean: pageErrors.fatal.length === 0 && pageErrors.known.length === 0,
    complete_client_runtime_clean: pageErrors.fatal.length === 0 && pageErrors.known.length === 0,
  };
  report.pageerror_negative_control = await provePageErrorGateStaysFatal(context, detail, 'WU21_INSTALLED_ZIP_INBOX2');
  checks.push('other_page_javascript_exceptions_stay_fatal');
  if(retainedDetailFailure) throw retainedDetailFailure;
  report.status = 'PASS';
} catch (error) {
  primaryExecutionError=retainedDetailFailure && retainedDetailFailure!==error ? preserveFailures(retainedDetailFailure,[error]) : error;
  report.error = String(error?.stack || error);
  report.failure_evidence = failureEvidence(error);
  console.error('GPP_INBOX2_FAILURE_DIAGNOSTICS ' + JSON.stringify({
    head: env.GPP_WU21_REPOSITORY_SHA || null,
    version: fixture.version, initial: report.initial_observation ?? null,
    asset_responses: assets, failed_requests: failedRequests, page_errors: errors,
    failures:report.failure_evidence
  }));
} finally {
  let closeError,reportError;
  try{await browser.close();}
  catch(error){closeError=stagedFailure('PLAYWRIGHT_BROWSER_SHUTDOWN',error);}
  if(closeError){
    report.status='FAIL';
    report.browser_shutdown_failure=failureEvidence(closeError);
  }
  try{
    fs.writeFileSync(path.join(env.WU21_ARTIFACT_DIR, 'gpp-inbox2-installed-browser.json'), JSON.stringify(report, null, 2));
  }catch(error){reportError=stagedFailure('REPORT_FINALIZATION',error);}
  const failure=preserveFailures(primaryExecutionError,[closeError,reportError]);
  if(failure)throw failure;
}
