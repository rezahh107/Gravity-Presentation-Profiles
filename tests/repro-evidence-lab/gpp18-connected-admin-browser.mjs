import {spawnSync} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';

export async function bindingRow(page, formTitle, slot = 'student.national_id') {
  const heading = page.locator('h4', { hasText: formTitle }).first();
  await heading.waitFor({ state: 'visible', timeout: 15000 });
  const table = heading.locator('xpath=following-sibling::table[1]');
  if (await table.count() !== 1) throw new Error(`Binding health table not found for form ${formTitle}.`);
  const row = table.locator(`tr[data-gpp-semantic-slot=${JSON.stringify(slot)}]`).first();
  if (await row.count() !== 1) throw new Error(`Binding health row ${slot} not found for form ${formTitle}.`);
  return row;
}

export async function findRowMappingAction(page, formTitle, slot, fragments) {
  const row = await bindingRow(page, formTitle, slot);
  const select = row.locator('select[name^="gpp_binding_row["]').first();
  if (await select.count() !== 1) throw new Error(`Row mapping selector is missing for ${slot}.`);
  const option = await select.evaluate((element, wanted) => {
    for (const item of element.options) {
      const text = String(item.textContent || '').replace(/\s+/g, ' ').trim();
      if (wanted.every(fragment => text.includes(fragment))) return { value: item.value, label: text };
    }
    return null;
  }, fragments);
  if (!option) return null;
  const apply = row.locator('button[name="gpp_binding_row_action"]').first();
  if (await apply.count() !== 1) throw new Error(`Row mapping Apply control is missing for ${slot}.`);
  const token = await apply.getAttribute('value');
  if (!token) throw new Error(`Row mapping Apply control has no row token for ${slot}.`);
  return { ...option, token };
}

export async function submitRowMappingAction(page, formTitle, slot, action) {
  const row = await bindingRow(page, formTitle, slot);
  const select = row.locator('select[name^="gpp_binding_row["]').first();
  const apply = row.locator('button[name="gpp_binding_row_action"]').first();
  if (await select.count() !== 1 || await apply.count() !== 1) throw new Error(`Exact row mapping controls are unavailable for ${slot}.`);
  if ((await apply.getAttribute('value')) !== action.token) throw new Error(`Row mapping token changed before ${slot} submission.`);
  await select.selectOption(action.value);
  const form = select.locator('xpath=ancestor::form[1]');
  if (await form.count() !== 1) throw new Error('Row mapping selector is not inside one Gravity Forms settings form.');
  await apply.click();
  await page.waitForLoadState('networkidle');
}

// Use the product's genuine row Apply controls, never inject GPP state.
async function submitPrintChoice(page, fixture, choiceLabel) {
  const row = await bindingRow(page, fixture.form_title, 'student.gender');
  const optionRow = row.locator('.gpp-print-option-row').filter({has: page.locator('code', {hasText: /^female$/})});
  if (await optionRow.count() !== 1) throw new Error('Exact female Print control unavailable.');
  const select = optionRow.locator('select');
  const button = optionRow.locator('button[name="gpp_binding_row_action"]');
  const value = await select.evaluate((el, label) => Array.from(el.options).find(o => o.textContent.includes(label))?.value, choiceLabel);
  if (!value || await button.count() !== 1) throw new Error('Expected explicit Print option unavailable.');
  await select.selectOption(value);
  const start = performance.now();
  await button.click();
  await page.waitForLoadState('networkidle');
  return Math.round(performance.now() - start);
}

async function observeConnectedBrowser(page, fixture, expectedChecked, baseUrl, installedFixture, viewerPage, observed) {
  const printUrl = `${baseUrl}/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=${fixture.entry_id}&gpp_presentation=dossier`;
  const response = await page.goto(printUrl, {waitUntil:'networkidle'});
  if (response?.status() !== 200) throw new Error('Connected native Print HTTP failure.');
  const dossier = page.locator('.gpp-print-dossier[data-gpp-print-state="ready"]');
  if (await dossier.count() !== 1) throw new Error('Connected native dossier not ready.');
  const choices = await dossier.locator('.paper-choice').evaluateAll(nodes => nodes.map(el => ({
    label:el.textContent.replace('✓','').trim(), checked:el.querySelector('i')?.dataset.gppChecked === '1'
  })));
  const female = choices.filter(x=>x.label==='زن');
  const male = choices.filter(x=>x.label==='مرد');
  if (female.length !== 1 || male.length !== 1 || female[0].checked !== expectedChecked || male[0].checked) {
    throw new Error('Connected canonical Print choice differs from expected admin operation.');
  }
  if ((await dossier.innerText()).includes(fixture.raw)) throw new Error('Connected Print exposed raw choice instead of canonical meaning.');
  const inboxUrl = baseUrl + '/wp-admin/admin.php?page=gravityflow-inbox';
  // Keep the native grid assertion. Collect independent evidence on failure;
  // absence of the old selector does not establish a behavioral substitute.
  const attachTrace = p => {
    const trace={responses:[],failed:[],errors:[]};
    const safePath = url => {try {return new URL(url).pathname;} catch {return 'unparseable';}};
    const onResponse = r => {if(trace.responses.length<160) trace.responses.push({path:safePath(r.url()),status:r.status(),type:r.request().resourceType()});};
    const onFailed = r => {if(trace.failed.length<80) trace.failed.push({path:safePath(r.url()),type:r.resourceType()});};
    const onError = e => {if(trace.errors.length<30) trace.errors.push({name:e.name,message:String(e.message).replace(/https?:\/\/\S+/g,'[url]').slice(0,200)});};
    p.on('response',onResponse);p.on('requestfailed',onFailed);p.on('pageerror',onError);
    return {trace,detach:()=>{p.off('response',onResponse);p.off('requestfailed',onFailed);p.off('pageerror',onError);}};
  };
  const snapshot = p => p.evaluate(title=>{
    const mount=document.querySelector('[data-js="gflow-inbox"]');
    const box=n=>{if(!n)return null;const r=n.getBoundingClientRect(),s=getComputedStyle(n);return {width:r.width,height:r.height,display:s.display,visibility:s.visibility};};
    return {path:location.pathname,queryPage:new URLSearchParams(location.search).get('page'),ready:document.readyState,
      mount:box(mount),wrapper:box(document.querySelector('[data-js="gflow-inbox"] .ag-root-wrapper')),
      grids:document.querySelectorAll('[role="grid"]').length,rows:document.querySelectorAll('[role="row"]').length,
      tableRows:document.querySelectorAll('table tbody tr').length,search:box(document.querySelector('[data-js="gflow-inbox-search"]')),
      login:!!document.querySelector('#loginform'),expectedFormText:(document.body?.innerText||'').includes(title),
      scripts:[...document.scripts].filter(n=>n.src).map(n=>new URL(n.src).pathname).filter(n=>/gravityflow|gravityforms|gpp|gravity-presentation/.test(n)).slice(0,100)};
  },fixture.form_title);
  const live = attachTrace(page);
  let inboxResponse;
  try {
    inboxResponse=await page.goto(inboxUrl,{waitUntil:'networkidle'});
    assert.equal(inboxResponse?.status(),200);
    await page.waitForSelector('[data-js="gflow-inbox"] .ag-root-wrapper',{timeout:30000});
  } catch (original) {
    // Deactivation is restricted to this existing disposable synthetic lab.
    // Always restore and verify the exact active set; never replace the failure.
    if(installedFixture && process.env.GPP23_FLOW_VERSION && baseUrl==='http://127.0.0.1:8080' && process.env.WU21_WP_PATH==='/tmp/wu21-wordpress'){
      const evidence={with_gpp:{status:inboxResponse?.status(),trace:live.trace}};
      const wp=code=>{
        const result=spawnSync('php',[process.env.WU21_WP_CLI,'--path='+process.env.WU21_WP_PATH,'eval',code],{env:process.env,encoding:'utf8',timeout:90000});
        assert.equal(result.status,0,'Native grid diagnostic WP-CLI failed');
        return result.stdout.trim();
      };
      const plugin='gravity-presentation-profiles/gravity-presentation-profiles.php';
      const active=()=>JSON.parse(wp('echo wp_json_encode(array_values(get_option("active_plugins")));')).sort();
      try{
        evidence.with_gpp.dom=await snapshot(page);
        const initial=active();assert.ok(initial.includes(plugin));
        try{
          wp('deactivate_plugins("'+plugin+'");');
          assert.deepEqual(active(),initial.filter(n=>n!==plugin));
          const bare=await page.context().newPage();
          const nativeTrace=attachTrace(bare);
          try{
            const r=await bare.goto(inboxUrl,{waitUntil:'networkidle'});
            let ready=true;
            try{await bare.waitForSelector('[data-js="gflow-inbox"] .ag-root-wrapper',{timeout:15000});}catch{ready=false;}
            evidence.without_gpp={status:r?.status(),gridVisible:ready,dom:await snapshot(bare),trace:nativeTrace.trace};
          }finally{nativeTrace.detach();await bare.close();}
        }finally{
          wp('activate_plugin("'+plugin+'");');
          assert.deepEqual(active(),initial);
          evidence.restored=true;
        }
      }catch(e){evidence.diagnosticError=e.name;if(!evidence.restored) evidence.restorationUnverified=true;}
      finally{fs.writeFileSync(path.join(process.env.WU21_ARTIFACT_DIR,'gpp23-native-grid-discriminator.json'),JSON.stringify(evidence,null,2));}
    }
    throw original;
  } finally { live.detach(); }
  const search = page.locator('[data-js="gflow-inbox-search"]');
  await search.fill(fixture.form_title);
  await search.dispatchEvent('keyup');
  const target = page.locator(`[data-js="gflow-inbox"] .ag-center-cols-container .ag-row[row-id="${fixture.entry_id}"]`);
  await target.waitFor({state:'visible', timeout:30000});
  const rowText = await target.innerText();
  if (!rowText.includes(fixture.form_title)) throw new Error('Connected native task row identity changed.');
  const result = {female_selected:female[0].checked, male_selected:male[0].checked, native_entry_visible:true};
  if (installedFixture) {
    // Same entry, same installed product, same confirmed/cleared artifact.
    const response = await page.goto(`${baseUrl}/wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=${fixture.form_id}&lid=${fixture.entry_id}`, {waitUntil:'networkidle'});
    if (response?.status() !== 200) throw new Error('Connected Entry Detail response failed.');
    const detail = page.locator('.gravityflow_workflow_detail');
    await detail.waitFor({state:'visible',timeout:15000});
    if ((await detail.innerText()).includes("You don't have permission to view this entry.")) throw new Error('Connected authorized Entry Detail unavailable.');
    result.native_entry_detail_visible = true;

    const url = new URL(installedFixture.url);
    if (url.origin !== baseUrl || installedFixture.form_id !== fixture.form_id) throw new Error('Connected installed shortcode fixture identity mismatch.');
    const response2 = await page.goto(url.href,{waitUntil:'networkidle'});
    if (response2?.status() !== 200) throw new Error('Connected installed shortcode response failed.');
    const root = page.locator('[data-ciq2-root][data-ciq2-state="current"]');
    await root.waitFor({state:'visible',timeout:30000});
    const ids = await root.locator('[data-ciq2-entry]').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.ciq2Entry)).sort((a,b)=>a-b));
    const expected = [...installedFixture.expected_native_ids].sort((a,b)=>a-b);
    if (JSON.stringify(ids)!==JSON.stringify(expected) || !ids.includes(fixture.entry_id)) throw new Error('Connected installed shortcode native membership differs.');
    const actualCells = await root.locator(`[data-ciq2-entry="${fixture.entry_id}"]`).evaluate(node=>({
      student_name:node.querySelector('[data-ciq2-name]').textContent.trim(),
      national_id:node.querySelector('[data-ciq2-national-id]').textContent.trim(),
      school_grade:node.querySelector('[data-ciq2-school-grade]').textContent.trim()
    }));
    const expectedCells = Object.fromEntries(Object.entries(installedFixture.expected_final_cells[String(fixture.entry_id)]).map(([k,v])=>[k,v.trim()]));
    if (Object.keys(expectedCells).some(k=>actualCells[k]!==expectedCells[k])) throw new Error('Connected installed shortcode task cells changed.');
    await viewerPage.goto(url.href,{waitUntil:'networkidle'});
    const viewerIds = await viewerPage.locator('[data-ciq2-entry]').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.ciq2Entry)).sort((a,b)=>a-b));
    const expectedViewer = observed.viewer_ids.filter(id=>expected.includes(id)).sort((a,b)=>a-b);
    if (JSON.stringify(viewerIds)!==JSON.stringify(expectedViewer) || viewerIds.includes(fixture.entry_id)) throw new Error('Connected second actor shortcode membership differs.');
    result.installed_shortcode_native_membership_and_cells = true;
    result.second_actor_excluded = true;
  }
  return result;
}


export function connectedControl(action) {
  const cp = spawnSync('php', [process.env.WU21_WP_CLI, '--path='+process.env.WU21_WP_PATH, 'eval-file', path.join(process.env.GITHUB_WORKSPACE || process.cwd(),'tests/repro-evidence-lab/diagnostics-admin-control.php')], {env:{...process.env,GPP_DIAGNOSTICS_CONTROL:action},encoding:'utf8',timeout:90000});
  if(cp.status!==0) throw new Error('Connected control '+action+' failed: '+cp.stderr+' '+cp.stdout);
  return JSON.parse(cp.stdout.trim());
}

// The independent review texts, not gettext lookup results, define the
// expected visible strings. Exercise the installed UI with actual native user
// locale, real form controls, nonce and revision validation.
async function qualifyS02InstalledAdmin(page, baseUrl, fixture, control) {
  const expected = JSON.parse(fs.readFileSync(new URL('../fixtures/gpp18-s02-localization.json', import.meta.url), 'utf8'));
  const settings = baseUrl+'/wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
  const results = {};
  const ctx = page.context();
  assert.equal(control('gpp18-s02-setup').status, 'prepared');
  const snapshot = () => control('gpp18-s02-snapshot');
  const checkedText = (body, id, lang) => {
    assert.ok(body.includes(expected[id][lang]), id+' missing expected '+lang+' text');
    assert.ok(!body.includes(expected[id][lang==='fa'?'en':'fa']), id+' exposed the other locale');
  };
  const batch = p => p.locator('[data-gpp-entry-detail-mapping-context]').filter({has: p.locator('h4',{hasText:fixture.form_title})});
  const submitBatch = async p => {
    const section = batch(p);
    assert.equal(await section.count(), 1);
    const submit = section.locator('[data-gpp-entry-detail-mapping-submit]');
    assert.equal(await submit.count(), 1);
    const [response] = await Promise.all([p.waitForNavigation({waitUntil:'domcontentloaded'}),submit.click()]);
    assert.equal(response?.status(),409,'native admin-post must reject invalid/stale revision');
    assert.equal(new URL(response.url()).pathname,'/wp-admin/admin-post.php');
    return p.locator('body').innerText();
  };
  for (const lang of ['en','fa']) {
    const locale=lang==='en'?'en_US':'fa_IR';
    assert.equal(control('gpp18-s02-locale-'+lang).locale,locale);
    const staleRow = await ctx.newPage(), staleBatch = await ctx.newPage(), invalidBatch = await ctx.newPage();
    try {
      for (const p of [page,staleRow,staleBatch,invalidBatch]) {
        const response = await p.goto(settings,{waitUntil:'networkidle'});
        assert.equal(response?.status(),200);
        assert.ok((await p.locator('body').getAttribute('class')||'').includes('locale-'+locale.toLowerCase().replace('_','-')), 'Native admin locale class differs');
      }
      const health = page.locator('table[data-gpp-binding-management]').first();
      assert.ok(await health.count());
      checkedText(await page.locator('body').innerText(),'L01',lang);
      const headers=await health.locator('thead th').allTextContents();
      assert.ok(headers.includes(expected.L02[lang]) && !headers.includes(expected.L02[lang==='fa'?'en':'fa']));
      const fact=await bindingRow(page,fixture.form_title,'student.national_id');
      for (const id of ['L03','L04']) checkedText(await fact.innerText(),id,lang);

      // Invalid revision: retain genuine context token, nonce and all other
      // inputs; change only the posted revision in this synthetic document.
      const invalid=batch(invalidBatch).locator('input[name$="[binding_revision]"]');
      assert.equal(await invalid.count(),1);
      await invalid.evaluate(el=>{el.value='invalid-revision';});
      const beforeInvalid=snapshot();
      checkedText(await submitBatch(invalidBatch),'L06',lang);
      assert.deepEqual(snapshot(),beforeInvalid,'invalid revision changed authoritative stores');

      // A legitimate supported Print operation advances the revision after both
      // stale documents were rendered. No direct writes to binding state.
      const beforeAdvance=snapshot();
      await submitPrintChoice(page,fixture,lang==='en'?fixture.raw:'تأیید نشده');
      const afterAdvance=snapshot();
      assert.ok(afterAdvance.revision>beforeAdvance.revision && afterAdvance.active.binding_set_version!==beforeAdvance.active.binding_set_version,'positive Print control did not advance revision');
      await submitPrintChoice(staleRow,fixture,fixture.raw);
      checkedText(await staleRow.locator('body').innerText(),'L05',lang);
      assert.deepEqual(snapshot(),afterAdvance,'stale row changed authoritative stores');
      checkedText(await submitBatch(staleBatch),'L07',lang);
      assert.deepEqual(snapshot(),afterAdvance,'stale Entry Detail batch changed authoritative stores');
      results[locale]={health:['L01','L02','L03','L04'],errors:['L05','L06','L07'],
        invalid_revision_unchanged:true, stale_row_unchanged:true, stale_batch_unchanged:true,
        http_batch_rejection:409, revision_before:beforeAdvance.revision, revision_after:afterAdvance.revision,
        before_invalid:beforeInvalid, after_advance:afterAdvance};
    } finally {
      for (const p of [staleRow,staleBatch,invalidBatch]) await p.close();
    }
  }
  console.log('GPP18_S02_INSTALLED_ADMIN_LOCALIZATION_PASS',JSON.stringify(results));
  return {status:'PASS',locales:results};
}

export async function runConnectedAdminJourney({page,baseUrl,control=connectedControl,installedFixture=null,viewerPage=null}) {
  const settingsUrl = baseUrl+'/wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
  const stages = [];
  let fixture = null;
  let growth = null;
  let localization = null;
  const hostFaults = [];
  try {
    fixture = control(installedFixture ? 'gpp18-prepare-installed' : 'gpp18-prepare');
    await page.goto(settingsUrl, {waitUntil:'networkidle'});
    const mapping = await findRowMappingAction(page, fixture.form_title, 'student.gender', [`Field ${fixture.field_id}`, 'GPP18 Synthetic Gender']);
    if (!mapping) throw new Error('Connected synthetic gender source not offered by real settings.');
    await submitRowMappingAction(page, fixture.form_title, 'student.gender', mapping);
    // Only preparation uses explicit Inbox qualification. Neither tested
    // Print operation nor any observation may invoke Setup again.
    control('gpp18-qualify');
    const baseline = control('gpp18-observe');
    const rejectHostRead = async (action, label, expectedMessage, before) => {
      let proof;
      try {
        const armed = control('gpp18-fault-arm-'+action);
        if (armed.status!=='armed') throw new Error('Host fault was not armed.');
        await page.goto(settingsUrl,{waitUntil:'networkidle'});
        await submitPrintChoice(page,fixture,label);
        const body = await page.locator('body').innerText();
        if (!body.includes(expectedMessage) || body.includes('GPP18_SYNTHETIC_HOST_READ_EXCEPTION')) throw new Error('Actionable localized host-read failure not visible or synthetic internals leaked.');
        proof = {message:expectedMessage, locale:armed.locale};
      } finally {
        const witness = control('gpp18-fault-disarm');
        if (witness.status!=='disarmed' || witness.hit!==1 || !witness.unchanged || witness.native_read_observed!==true || witness.model!=='inventory_read_boundary_exception') throw new Error('Host fault was not observed on exact real service path or altered authoritative stores: '+JSON.stringify(witness));
        if (proof) proof.witness = witness;
      }
      const after = control('gpp18-observe');
      for (const k of ['active','revision','artifact_hash','readiness','required_refs','print_map','operator_ids','viewer_ids','visual_activations','original_hash','step_id']) {
        if (JSON.stringify(after[k])!==JSON.stringify(before[k])) throw new Error('Host fault changed authoritative fact: '+k);
      }
      proof.consumer = await observeConnectedBrowser(page,fixture,action==='clear',baseUrl,null,null,after);
      return proof;
    };
    const assertStage = (observed, expected, previous) => {
      if (!observed.readiness?.ready || Object.keys(observed.required_refs).length !== 8
          || Object.values(observed.required_refs).some(x=>x!==true)) throw new Error('Connected current exact Inbox evidence is not ready.');
      if (observed.entry_id!==fixture.entry_id || observed.raw!==fixture.raw
          || Number(observed.gender_source?.field_id)!==fixture.field_id || !observed.step_id
          || !observed.operator_ids.includes(fixture.entry_id) || observed.viewer_ids.includes(fixture.entry_id)) throw new Error('Connected independent native source/assignment mismatch.');
      const map = Array.isArray(observed.print_map) && observed.print_map.length===0 ? {} : observed.print_map;
      if (JSON.stringify(map)!==JSON.stringify(expected)) throw new Error('Connected persisted Print mapping mismatch.');
      if (JSON.stringify(observed.visual_activations)!==JSON.stringify(baseline.visual_activations)
          || JSON.stringify(observed.operator_ids)!==JSON.stringify(baseline.operator_ids)
          || JSON.stringify(observed.viewer_ids)!==JSON.stringify(baseline.viewer_ids)
          || observed.step_id!==baseline.step_id || observed.original_hash!==baseline.original_hash) throw new Error('Connected operation changed unrelated authoritative facts.');
      if (previous && (observed.active.binding_set_id!==previous.active.binding_set_id || observed.active.binding_set_version===previous.active.binding_set_version
          || observed.revision<=previous.revision || observed.installed_versions!==previous.installed_versions+1)) throw new Error('Connected operation did not publish exactly one immutable successor.');
    };
    assertStage(baseline, {}, null);
    stages.push({stage:'baseline', persisted:baseline, browser:await observeConnectedBrowser(page, fixture, false, baseUrl, installedFixture, viewerPage, baseline)});
    await page.goto(settingsUrl, {waitUntil:'networkidle'});
    const confirmMs = await submitPrintChoice(page, fixture, 'raw: GPP18-F-01');
    const confirmed = control('gpp18-observe');
    assertStage(confirmed, {female:fixture.raw}, baseline);
    stages.push({stage:'confirmed', persisted:confirmed, browser:await observeConnectedBrowser(page, fixture, true, baseUrl, installedFixture, viewerPage, confirmed), admin_roundtrip_ms:confirmMs});
    await page.goto(settingsUrl, {waitUntil:'networkidle'});
    const clearMs = await submitPrintChoice(page, fixture, 'Not confirmed');
    const cleared = control('gpp18-observe');
    assertStage(cleared, {}, confirmed);
    stages.push({stage:'cleared', persisted:cleared, browser:await observeConnectedBrowser(page, fixture, false, baseUrl, installedFixture, viewerPage, cleared), admin_roundtrip_ms:clearMs});
    if (installedFixture) localization = await qualifyS02InstalledAdmin(page,baseUrl,fixture,control);
    if (!installedFixture) {
      // The independent storage and admin fault controls must both be attempted;
      // a fault-model setup failure must not hide the storage result.
      const independentFailures = [];
      try {
        growth = control('gpp18-growth');
        if (growth.status !== 'PASS') throw new Error('Bounded actual option persistence workload did not pass.');
        console.log('GPP18_DB_GROWTH_PASS', JSON.stringify(growth));
      } catch (error) {
        independentFailures.push('growth: '+String(error?.stack || error));
      }
      try {
        hostFaults.push(await rejectHostRead('confirm','raw: GPP18-F-01',"The bound form could not be read reliably. No new binding was activated. Check Gravity Forms and retry.",cleared));
        await page.goto(settingsUrl,{waitUntil:'networkidle'});
        await submitPrintChoice(page,fixture,'raw: GPP18-F-01');
        const retryConfirmed = control('gpp18-observe');
        assertStage(retryConfirmed,{female:fixture.raw},cleared);
        await observeConnectedBrowser(page,fixture,true,baseUrl,null,null,retryConfirmed);
        hostFaults.push(await rejectHostRead('clear','تأیید نشده',"خواندن فرم تنظیم‌شده برای حفظ آمادگی Inbox ممکن نبود. هیچ نگاشت تازه‌ای فعال نشد. فرم را بررسی کنید و پس از در دسترس شدن میزبان دوباره تلاش کنید.",retryConfirmed));
        await page.goto(settingsUrl,{waitUntil:'networkidle'});
        await submitPrintChoice(page,fixture,'Not confirmed');
        const retryCleared = control('gpp18-observe');
        assertStage(retryCleared,{},retryConfirmed);
        await observeConnectedBrowser(page,fixture,false,baseUrl,null,null,retryCleared);
        console.log('GPP18_ADMIN_HOST_FAULT_RECOVERY_PASS',JSON.stringify(hostFaults));
      } catch (error) {
        independentFailures.push('host fault: '+String(error?.stack || error));
      }
      if (independentFailures.length) throw new Error(independentFailures.join('\n'));
    }
  } finally {
    const cleanup = control('gpp18-restore');
    if (fixture && cleanup.status!=='restored') throw new Error('Connected fixture restoration not observed.');
  }
  console.log(installedFixture ? 'GPP18_CONNECTED_INSTALLED_ZIP_PASS' : 'GPP18_CONNECTED_ADMIN_PRINT_INBOX_PASS', JSON.stringify(stages.map(s=>({stage:s.stage,active:s.persisted.active,ready:s.persisted.readiness.ready,print:s.browser,option_bytes:s.persisted.option_bytes}))));
  return {source_linked_wordpress:!installedFixture, exact_installed_zip:!!installedFixture, stages, growth, host_faults:hostFaults, s02_localization:localization, setup_between_edits:false, fixture_restored:true};

}
