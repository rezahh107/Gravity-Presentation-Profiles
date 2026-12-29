/**
 * Real browser on WordPress 6.8.3 / admitted Gravity Forms + Gravity Flow /
 * Elementor Core 4.4.0. No mocked service endpoints.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';

const env=process.env, origin=env.WU21_BASE_URL, dir=env.WU21_ARTIFACT_DIR;
const m=JSON.parse(fs.readFileSync(path.join(dir,'p1c-atomic-fixture.json'),'utf8'));
const admittedHost=JSON.parse(fs.readFileSync(path.join(dir,'p1c-selected-host-runtime.json'),'utf8'));
assert.equal(admittedHost.gravity_forms,env.WU21_GF_VERSION,'GF runtime/selected source drift');
assert.equal(admittedHost.gravity_flow,env.WU21_FLOW_VERSION,'Flow runtime/selected source drift');
assert.equal(admittedHost.gravity_forms_zip_sha256,env.WU21_GF_SHA256,'GF ZIP provenance drift');
assert.equal(admittedHost.gravity_flow_zip_sha256,env.WU21_FLOW_SHA256,'Flow ZIP provenance drift');
const url=origin+'/?page_id='+m.post_id;
const ajax=origin+'/wp-admin/admin-ajax.php',checks=[];
function wp(code) {
  const r=spawnSync('php',[env.WU21_WP_CLI,'--path='+env.WU21_WP_PATH,'eval',code],
    {encoding:'utf8',env,timeout:60000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  return r.stdout.trim();
}
function cookies(id) {
  const source="$u=get_user_by('id',"+Number(id)+");$e=time()+3600;echo wp_json_encode([['name'=>AUTH_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'auth')],['name'=>LOGGED_IN_COOKIE,'value'=>wp_generate_auth_cookie($u->ID,$e,'logged_in')]]);";
  return JSON.parse(wp(source)).map(x=>({...x,url:origin}));
}
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let failure=null;
let sameStepReassignment=null;
const resources=[],requests=[],pageErrors=[];
async function context(id=null) {
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  if(id!==null)await ctx.addCookies(cookies(id));
  return ctx;
}
async function load(ctx,name,htmlReplay=null) {
  const page=await ctx.newPage();
  if(htmlReplay!==null) {
    await page.route(url,route=>route.fulfill({status:200,contentType:'text/html',
      headers:{'Cache-Control':'public, max-age=3600'},body:htmlReplay}));
  }
  page.on('pageerror',error=>pageErrors.push({actor:name,error:String(error).slice(0,240)}));
  page.on('request',req=>{
    if(!req.url().includes('/admin-ajax.php') ||
       !req.postData()?.includes('gpp_inbox2_'))return;
    const data=new URLSearchParams(req.postData());
    requests.push({actor:name,action:data.get('action'),form_id:data.get('form_id'),
      element_id:data.get('element_id')});
  });
  page.on('response',resp=>{
    if(!resp.url().includes('/admin-ajax.php') ||
      !resp.request().postData()?.includes('gpp_inbox2_'))return;
    resources.push({actor:name,status:resp.status(),
      action:new URLSearchParams(resp.request().postData()).get('action'),
      cache:resp.headers()['cache-control']||'',vary:resp.headers()['vary']||''});
  });
  const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  assert.ok(response?.ok(),'Frontend failed for '+name);
  if (htmlReplay === null) {
    const cacheControl = response.headers()['cache-control'] || '';
    const vary = response.headers()['vary'] || '';
    assert.match(cacheControl, /\bno-store\b/i, 'Atomic initial HTML must send Cache-Control: no-store (' + name + ')');
    assert.match(cacheControl, /\bprivate\b/i, 'Atomic initial HTML must send Cache-Control: private (' + name + ')');
    assert.match(vary, /\bcookie\b/i, 'Atomic initial HTML must send Vary: Cookie (' + name + ')');
  }
  const source=htmlReplay??await response.text();
  assert.ok(source.includes('data-gpp-atomic-inbox2'),'No static Twig Atomic placeholder');
  // This assertion fails on the original P1-C failure: a V4 Atomic Twig
  // root without Elementor's data-e-type/data-id can never bootstrap.
  const atomicIdentity=await page.locator('[data-gpp-atomic-inbox2]').evaluateAll(nodes=>
    nodes.map(node=>{
      const nearest=node.closest('[data-id]');
      return {type:node.getAttribute('data-e-type'),
        id:node.getAttribute('data-id'),
        element_type:node.getAttribute('data_element_type')||node.getAttribute('data-element_type'),
        attrs:node.getAttributeNames().filter(name=>name.startsWith('data-')).sort(),
        nearest_id:nearest?.getAttribute('data-id')||null,
        nearest_type:nearest?.getAttribute('data-e-type')||nearest?.getAttribute('data-widget_type')||null,
        parent_id:node.parentElement?.getAttribute('data-id')||null,
        parent_type:node.parentElement?.getAttribute('data-e-type')||null};
    }));
  assert.equal(atomicIdentity.length,2,
    'Exactly two persisted Atomic widget roots required: '+JSON.stringify(atomicIdentity));
  const staticIdentity=await page.locator('[data-gpp-atomic-inbox2]').evaluateAll(nodes=>
    nodes.map(node=>({
      id:node.getAttribute('data-gpp-atomic-element-id'),
      type:node.getAttribute('data-gpp-atomic-widget-type')
    })));
  assert.ok(staticIdentity.every(x=>x.type==='e-gpp-inbox-2' &&
    /^[a-zA-Z0-9]{6,32}$/.test(x.id||'')),
    'Missing official Has_Template id/type on Atomic root: '+JSON.stringify({staticIdentity,atomicIdentity}));
  assert.deepEqual(staticIdentity.map(x=>x.id).sort(),
    Object.values(m.element_ids_by_form).sort(),
    'Twig element identities differ from independently read persisted Elementor document');
  assert.ok(!source.includes('data-ciq2-nonce') && !source.includes('SYN-P1C-'),
    'Initial cacheable HTML disclosed user-specific task data or a GPP read nonce');
  return {page,source};
}
const ids=async root=>root.locator('[data-ciq2-entry]').evaluateAll(nodes=>
  nodes.map(x=>Number(x.dataset.ciq2Entry)).sort((a,b)=>a-b));
async function waitForCurrent(page) {
  try {
    await page.waitForFunction(() => {
      const roots=[...document.querySelectorAll('[data-ciq2-root]')];
      return roots.length===2 && roots.every(x=>x.dataset.ciq2State==='current');
    },null,{timeout:45000});
  } catch(error) {
    const state=await page.locator('[data-gpp-atomic-inbox2]').evaluateAll(nodes=>
      nodes.map(node=>({type:node.getAttribute('data-e-type'),id:node.getAttribute('data-id'),
        status:node.dataset.gppAtomicInbox2,rootStates:[...node.querySelectorAll('[data-ciq2-root]')].map(x=>x.dataset.ciq2State),
        text:node.textContent.trim().slice(0,100)})));
    throw new Error('ATOMIC_WAIT_NOT_CURRENT '+JSON.stringify({state,resources})+' '+String(error));
  }
}
async function assertActor(page,actor) {
  await waitForCurrent(page);
  const roots=page.locator('[data-ciq2-root]');
  assert.equal(await roots.count(),2);
  const seenIds=[],labels=[];
  for(const key of ['a','b']){
    const root=roots.filter({has:page.locator('[data-ciq2-form="'+m.forms[key]+'"]')});
    // filter by root attribute directly (no nested-selector assumptions).
    const target=page.locator('[data-ciq2-root][data-ciq2-form="'+m.forms[key]+'"]');
    assert.equal(await target.count(),1,'Missing independently scoped Atomic instance');
    assert.deepEqual(await ids(target),m.native_oracle[actor][key],
      'Adapter task set differs from independently read Gravity Flow oracle');
    seenIds.push(...await ids(target));
    labels.push(await target.locator('h2').getAttribute('id'));
    assert.equal(await target.getAttribute('data-ciq2-element'),m.element_ids_by_form[String(m.forms[key])]);
  }
  assert.equal(new Set(labels).size,2,'DOM heading ID collision');
  assert.equal(await page.locator('[data-gpp-atomic-inbox2="ready"]').count(),2,
    'Native Elementor class-bearing shell was removed during bootstrap');
  return seenIds;
}
async function refreshAtomicForm(page, formId) {
  const target = page.locator('[data-ciq2-root][data-ciq2-form="' + formId + '"]');
  const matches = r => {
    if (!r.url().includes('/admin-ajax.php')) return false;
    const data = new URLSearchParams(r.request().postData() || '');
    return data.get('action') === 'gpp_inbox2_read' && data.get('form_id') === String(formId);
  };
  const [resp] = await Promise.all([
    page.waitForResponse(matches, {timeout: 30000}),
    target.locator('form').evaluate(form => form.requestSubmit()),
  ]);
  assert.equal(resp.status(), 200, 'ATOMIC_REFRESH_HTTP_STATUS form=' + formId);
  await page.waitForFunction(fid => {
    const el = document.querySelector('[data-ciq2-root][data-ciq2-form="' + fid + '"]');
    return el?.dataset.ciq2State === 'current';
  }, String(formId), {timeout: 30000});
  return target;
}
async function post(ctx,values) {
  return ctx.request.post(ajax,{form:values});
}
try {
  const a=await context(m.users.a);
  const aLoaded=await load(a,'a');
  const aIds=await assertActor(aLoaded.page,'a');
  assert.deepEqual(aIds,m.native_oracle.a.a);
  checks.push('A_REAL_AUTHORIZED_NATIVE_MEMBERSHIP','TWO_INDEPENDENT_ATOMIC_ROOTS');
  // The same existing renderer/JS, exercised on the real Atomic adapter:
  // 25 Native-authorized tasks -> 20/5 pagination, search reset, detail
  // and an independently verified read round trip.
  const aRoot=aLoaded.page.locator('[data-ciq2-root][data-ciq2-form="'+m.forms.a+'"]');
  const cards=aRoot.locator('[data-ciq2-entry]');
  const visibleIds=()=>aRoot.locator('[data-ciq2-entry]:visible').evaluateAll(nodes=>
    nodes.map(node=>Number(node.dataset.ciq2Entry)));
  assert.deepEqual(await cards.evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.ciq2Entry))),m.native_fifo_a);
  assert.deepEqual(await visibleIds(),m.native_fifo_a.slice(0,20));
  const cells=await cards.evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[
    node.dataset.ciq2Entry,Object.fromEntries(['name','national-id','school-grade'].map(cell=>
      [cell,node.querySelector('[data-ciq2-'+cell+']').textContent.trim()]))
  ])));
  const expectedCells=Object.fromEntries(Object.entries(m.native_cells_a).map(([id,row])=>
    [id,Object.fromEntries(Object.entries(row).map(([cell,value])=>[cell,value.trim()]))]));
  assert.deepEqual(cells,expectedCells,'Atomic final permitted text must match Native Task Model cells');
  await aRoot.locator('[data-ciq2-next]').click();
  assert.deepEqual(await visibleIds(),m.native_fifo_a.slice(20));
  assert.match(await aRoot.locator('[data-ciq2-pager] [data-ciq2-page]').textContent(),/۲ از ۲/);
  await aRoot.locator('[data-ciq2-search]').fill('SYN-P1C-A-0024');
  assert.equal(await aRoot.locator('[data-ciq2-entry]:visible').count(),1);
  assert.match(await aRoot.locator('[data-ciq2-pager] [data-ciq2-page]').textContent(),/۱ از ۱/);
  const detail=await aRoot.locator('[data-ciq2-entry]:visible [data-ciq2-detail]').first().getAttribute('href');
  assert.ok(detail && detail.includes('page=gravityflow-inbox') &&
    detail.includes('id='+m.forms.a) && detail.includes('view=entry'),
    'Detail must remain native Gravity Flow, not an independent GPP action');
  await aRoot.locator('[data-ciq2-search]').fill('synthetic-query-without-a-match');
  assert.equal(await aRoot.locator('[data-ciq2-entry]:visible').count(),0);
  assert.equal(await aRoot.locator('[data-ciq2-no-results]').isVisible(),true);
  await aRoot.locator('[data-ciq2-search]').fill('');
  assert.equal(await aRoot.locator('[data-ciq2-entry]:visible').count(),20);
  const isAtomicRead=request=>{
    const data=new URLSearchParams(request.postData()||'');
    return request.url().includes('admin-ajax.php') && data.get('action')==='gpp_inbox2_read' &&
      data.get('form_id')===String(m.forms.a);
  };
  let releaseRead;
  const holdRead=new Promise(resolve=>{releaseRead=resolve;});
  const holdAtomicRead=async route=>{
    if(isAtomicRead(route.request()))await holdRead;
    await route.continue();
  };
  const routes='**/wp-admin/admin-ajax.php';
  await aLoaded.page.route(routes,holdAtomicRead);
  try {
    const verifiedAt=await aRoot.getAttribute('data-ciq2-verified-at');
    await Promise.all([
      aLoaded.page.waitForRequest(isAtomicRead,{timeout:15000}),
      aRoot.locator('form').evaluate(form=>form.requestSubmit())
    ]);
    const status=aRoot.locator('[data-ciq2-status]');
    const announcement=aRoot.locator('[data-ciq2-announcement]');
    const syncing=await status.textContent(), live=await announcement.textContent();
    assert.equal(await aRoot.getAttribute('data-ciq2-state'),'syncing');
    assert.equal(await cards.count(),25,'Ordinary refresh retains the last validated snapshot');
    await aRoot.locator('[data-ciq2-next]').click();
    assert.deepEqual(await visibleIds(),m.native_fifo_a.slice(20));
    await aRoot.locator('[data-ciq2-search]').fill('SYN-P1C-A-0024');
    assert.deepEqual(await visibleIds(),[m.entry_ids.a[23]]);
    assert.equal(await aRoot.getAttribute('data-ciq2-state'),'syncing');
    assert.equal(await aRoot.getAttribute('data-ciq2-verified-at'),verifiedAt);
    assert.equal(await status.textContent(),syncing);
    assert.equal(await announcement.textContent(),live);
    await aRoot.locator('[data-ciq2-search]').fill('');
    const response=aLoaded.page.waitForResponse(resp=>isAtomicRead(resp.request()),{timeout:30000});
    releaseRead();
    assert.equal((await response).status(),200,'Real existing Inbox2 read/refresh path failed');
  } catch(error) {
    const state=await aRoot.evaluate(node=>({
      state:node.dataset.ciq2State,
      cards:node.querySelectorAll('[data-ciq2-entry]').length,
      action:node.querySelector('form')?.getAttribute('action')
    }));
    throw new Error('ATOMIC_REFRESH_FAILURE '+JSON.stringify({
      state,requests,resources,pageErrors,url:aLoaded.page.url()
    })+' '+String(error));
  } finally {
    releaseRead();
    await aLoaded.page.unroute(routes,holdAtomicRead);
  }
  await aLoaded.page.waitForFunction(form=>{
    const root=document.querySelector('[data-ciq2-root][data-ciq2-form="'+form+'"]');
    return root?.dataset.ciq2State==='current' && root.querySelectorAll('[data-ciq2-entry]').length===25;
  },String(m.forms.a),{timeout:30000});
  checks.push('ATOMIC_REAL_25_TASK_FIFO_SEARCH_PAGINATION_DETAIL_REFRESH');
  checks.push('ATOMIC_FINAL_NATIVE_TEXT_CELLS_AND_PENDING_REFRESH_STATE');

  const b=await context(m.users.b);
  const bLoaded=await load(b,'b');
  const bIds=await assertActor(bLoaded.page,'b');
  assert.deepEqual(bIds,m.native_oracle.b.b);
  assert.ok(aIds.every(id=>!bIds.includes(id)),'A/B task sets overlap');
  checks.push('ATOMIC_INITIAL_DOCUMENT_NO_STORE_AND_VARY_COOKIE');
  checks.push('B_REAL_AUTHORIZED_NATIVE_MEMBERSHIP_AND_AB_NONOVERLAP');

  // Real-browser Atomic quarantine and same-card recovery on form A.
  const qId = Number(m.native_fifo_a[0]);
  const qOriginalCells = m.native_cells_a[String(qId)];
  const qOriginalNid = qOriginalCells['national-id'].trim();
  assert.ok(Number.isSafeInteger(qId) && qId > 0 && qOriginalNid.length > 0, 'ATOMIC_Q_FIXTURE_INVALID');
  const setAtomicNid = value => wp(
    '$ok=GFAPI::update_entry_field(' + qId + ',"4",' + JSON.stringify(value) + ');' +
    'if(!$ok||is_wp_error($ok))throw new RuntimeException("ATOMIC_Q_UPDATE_FAILED");' +
    '$e=GFAPI::get_entry(' + qId + ');' +
    'if(!is_array($e)||(string)rgar($e,"4")!==' + JSON.stringify(value) + ')throw new RuntimeException("ATOMIC_Q_READBACK_MISMATCH");'
  );
  const sortNums = arr => [...arr].sort((x, y) => x - y);
  let atomicQMutated = false;
  let primaryAtomicQError = null;
  try {
    atomicQMutated = true;
    setAtomicNid('');
    await refreshAtomicForm(aLoaded.page, m.forms.a);
    assert.equal(await aRoot.locator('[data-ciq2-entry]').count(), 25, 'ATOMIC_Q_TOTAL_COUNT_CHANGED');
    const qState = await aRoot.locator('[data-ciq2-entry]').evaluateAll((nodes, targetId) => {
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
    }, qId);
    assert.deepEqual(sortNums(qState.allIds), m.native_oracle.a.a, 'ATOMIC_Q_EXACT_ALL_IDS_MISMATCH');
    assert.deepEqual(sortNums(qState.healthyIds), m.native_oracle.a.a.filter(id => id !== qId), 'ATOMIC_Q_EXACT_HEALTHY_IDS_MISMATCH');
    assert.deepEqual(qState.quarantinedIds, [String(qId)], 'ATOMIC_Q_WRONG_CARD_QUARANTINED');
    assert.equal(qState.healthyHasFlag, false, 'ATOMIC_Q_HEALTHY_CARD_TAINTED');
    assert.equal(qState.hasClass, true, 'ATOMIC_Q_CLASS_MISSING');
    assert.equal(qState.invalidFields, 'national_id', 'ATOMIC_Q_INVALID_FIELDS_MISMATCH');
    assert.equal(qState.nid, 'نامشخص', 'ATOMIC_Q_PLACEHOLDER_MISSING');
    assert.equal(qState.name, qOriginalCells.name.trim(), 'ATOMIC_Q_HEALTHY_NAME_LOST');
    assert.equal(qState.schoolGrade, qOriginalCells['school-grade'].trim(), 'ATOMIC_Q_HEALTHY_GRADE_LOST');
    assert.equal(qState.detailVisible, true, 'ATOMIC_Q_DETAIL_NOT_VISIBLE');
    const qAtomicDetail = new URL(qState.detailHref);
    assert.equal(qAtomicDetail.searchParams.get('page'), 'gravityflow-inbox', 'ATOMIC_Q_DETAIL_PAGE');
    assert.equal(qAtomicDetail.searchParams.get('view'), 'entry', 'ATOMIC_Q_DETAIL_VIEW');
    assert.equal(Number(qAtomicDetail.searchParams.get('lid')), qId, 'ATOMIC_Q_DETAIL_LID');
    assert.equal(qState.warningPresent, true, 'ATOMIC_Q_WARNING_MISSING');
    assert.equal(qState.warningVisible, true, 'ATOMIC_Q_WARNING_NOT_VISIBLE');
    assert.notEqual(qState.warningRole, 'alert', 'ATOMIC_Q_WARNING_MUST_NOT_USE_ALERT_ROLE');
    assert.match(qState.warningText, /نیاز به بررسی/, 'ATOMIC_Q_BADGE_MISSING');
    assert.match(qState.warningText, /فیلد ناقص یا نامعتبر: کد ملی/, 'ATOMIC_Q_WARNING_TEXT_MISMATCH');

    setAtomicNid(qOriginalNid);
    atomicQMutated = false;
    await refreshAtomicForm(aLoaded.page, m.forms.a);
    assert.equal(await aRoot.locator('[data-ciq2-quarantined="true"]').count(), 0, 'ATOMIC_Q_NOT_RECOVERED');
    assert.equal(await aRoot.locator('[data-ciq2-warning]').count(), 0, 'ATOMIC_Q_WARNING_STILL_PRESENT');
    const qRecovered = await aRoot.locator('[data-ciq2-entry="' + qId + '"]').evaluate(node => ({
      hasClass: node.classList.contains('ciq2-case--quarantined'),
      nid: node.querySelector('[data-ciq2-national-id]')?.textContent.trim() || '',
    }));
    assert.equal(qRecovered.hasClass, false, 'ATOMIC_Q_RECOVERY_CLASS_RETAINED');
    assert.equal(qRecovered.nid, qOriginalNid, 'ATOMIC_Q_RECOVERY_NID_MISMATCH');
    assert.deepEqual(await ids(aRoot), m.native_oracle.a.a, 'ATOMIC_Q_RECOVERY_SET_MISMATCH');
  } catch (err) {
    primaryAtomicQError = err;
    throw err;
  } finally {
    if (atomicQMutated) {
      try { setAtomicNid(qOriginalNid); }
      catch (restoreError) {
        if (!primaryAtomicQError) throw restoreError;
        console.error('ATOMIC_Q_RESTORE_FAILED', restoreError);
      }
    }
  }
  checks.push('ATOMIC_REAL_QUARANTINE_AND_SAME_CARD_RECOVERY');

  // Same-step assignee reassignment A -> B on Gravity Flow 3.1.3 via conditional routing + restart_step().
  // Preserves the exact same Step ID and Entry ID (no second step, no send_to_step()).
  const nativeFormAOracle = actorUid => JSON.parse(wp(
    'wp_set_current_user(' + Number(actorUid) + ');' +
    '$args=apply_filters("gravityflow_inbox_args",array_merge(Gravity_Flow_Inbox::get_defaults(),["form_id"=>' + Number(m.forms.a) + ',"paging"=>["offset"=>0,"page_size"=>2001]]));' +
    '$total=-1;$rows=Gravity_Flow_API::get_inbox_entries($args,$total);' +
    'if(!is_array($rows)||$total!==count($rows))throw new RuntimeException("REASSIGN_ORACLE_FAILED");' +
    '$ids=array_map("intval",array_column($rows,"id"));sort($ids,SORT_NUMERIC);echo wp_json_encode($ids);'
  ));
  const inspectStepAndAssignees = entryId => JSON.parse(wp(
    '$api=new Gravity_Flow_API(' + Number(m.forms.a) + ');' +
    '$step=$api->get_current_step(GFAPI::get_entry(' + Number(entryId) + '));' +
    'if(!$step)throw new RuntimeException("REASSIGN_CURRENT_STEP_MISSING");' +
    '$details=[];' +
    'foreach($step->get_assignees() as $assignee){' +
      '$details[]=[' +
        '"key"=>(string)$assignee->get_key(),' +
        '"type"=>method_exists($assignee,"get_type")?(string)$assignee->get_type():null,' +
        '"id"=>method_exists($assignee,"get_id")?(string)$assignee->get_id():null,' +
        '"status"=>method_exists($assignee,"get_status")?$assignee->get_status():null,' +
      '];' +
    '}' +
    'usort($details,static function($x,$y){return strcmp($x["key"],$y["key"]);});' +
    '$keys=array_values(array_column($details,"key"));' +
    'echo wp_json_encode(["step_id"=>(int)$step->get_id(),"step_type"=>(string)$step->get_type(),"assignees"=>$keys,"assignee_details"=>$details]);'
  ));
  const bFormARoot = bLoaded.page.locator('[data-ciq2-root][data-ciq2-form="' + m.forms.a + '"]');
  const bFormBRoot = bLoaded.page.locator('[data-ciq2-root][data-ciq2-form="' + m.forms.b + '"]');
  const fixtureStepAId = Number(m.steps?.a);
  assert.ok(Number.isSafeInteger(fixtureStepAId) && fixtureStepAId > 0, 'REASSIGN_FIXTURE_STEP_A_MISSING');
  const origStepInfo = JSON.parse(wp(
    '$api=new Gravity_Flow_API(' + Number(m.forms.a) + ');' +
    '$steps_raw=$api->get_steps();' +
    '$inv=array_values(array_map(static function($s){' +
      'return [' +
        '"id"=>(int)$s->get_id(),' +
        '"type"=>(string)$s->get_type(),' +
        '"name"=>method_exists($s,"get_name")?(string)$s->get_name():"",' +
        '"form_id"=>method_exists($s,"get_form_id")?(int)$s->get_form_id():null,' +
      '];' +
    '},is_array($steps_raw)?$steps_raw:[]));' +
    '$step=$api->get_step(' + fixtureStepAId + ');' +
    '$current=$api->get_current_step(GFAPI::get_entry(' + Number(m.native_fifo_a[0]) + '));' +
    'echo wp_json_encode([' +
      '"steps_inventory"=>$inv,' +
      '"step_id"=>$step?(int)$step->get_id():null,' +
      '"step_type"=>$step?(string)$step->get_type():null,' +
      '"current_step_id"=>$current?(int)$current->get_id():null,' +
      '"current_step_type"=>$current?(string)$current->get_type():null,' +
      '"meta_b64"=>$step?base64_encode(wp_json_encode($step->get_feed_meta())):"",' +
    ']);'
  ));
  sameStepReassignment = {
    form_a_id: Number(m.forms.a),
    fixture_step_a_id: fixtureStepAId,
    form_a_steps_inventory: origStepInfo.steps_inventory,
    current_step_on_first_entry: origStepInfo.current_step_id,
    entry_id: 0,
    before: null,
    after: null,
    oracle_before: null,
    oracle_after: null,
    ui_before: null,
    ui_after: null,
    cleanup: null,
  };
  assert.equal(origStepInfo.step_id, fixtureStepAId, 'REASSIGN_STEP_A_LOOKUP_MISMATCH');
  assert.equal(origStepInfo.current_step_id, fixtureStepAId, 'REASSIGN_STEP_A_CURRENT_MISMATCH');
  assert.equal(origStepInfo.step_type, 'approval', 'REASSIGN_STEP_A_TYPE_MISMATCH');
  const stepAId = fixtureStepAId;
  const origStepAMetaB64 = String(origStepInfo.meta_b64 || '');
  assert.ok(origStepAMetaB64.length > 0, 'REASSIGN_STEP_A_META_EMPTY');
  const origStepAMeta = JSON.parse(Buffer.from(origStepAMetaB64, 'base64').toString('utf8'));
  let stepAMutated = false;
  let reassignedId = 0;
  let primaryReassignError = null;
  try {
    stepAMutated = true;
    wp(
      '$meta=json_decode(base64_decode(' + JSON.stringify(origStepAMetaB64) + '),true);' +
      'if(!is_array($meta))throw new RuntimeException("REASSIGN_ORIG_META_DECODE_FAILED");' +
      '$meta["type"]="routing";' +
      '$meta["routing"]=[' +
        '["assignee"=>"user_id|' + Number(m.users.b) + '","fieldId"=>"4","operator"=>"is","value"=>"SYN-P1C-REASSIGN-TO-B","type"=>""],' +
        '["assignee"=>"user_id|' + Number(m.users.a) + '","fieldId"=>"4","operator"=>"isnot","value"=>"SYN-P1C-REASSIGN-TO-B","type"=>""],' +
      '];' +
      '$updated=GFAPI::update_feed(' + stepAId + ',$meta,' + Number(m.forms.a) + ');' +
      'if(is_wp_error($updated)||false===$updated)throw new RuntimeException("REASSIGN_STEP_A_ROUTING_UPDATE_FAILED:".(is_wp_error($updated)?$updated->get_error_message():"false"));'
    );
    reassignedId = Number(wp(
      '$eid=GFAPI::add_entry(["form_id"=>' + Number(m.forms.a) + ',"created_by"=>' + Number(m.users.a) + ',"1"=>"P1C","2"=>"Same-Step Reassign","4"=>"SYN-P1C-REASSIGN-TO-A","5"=>"گروه انتقال","6"=>"مدرسه انتقال"]);' +
      'if(!$eid||is_wp_error($eid))throw new RuntimeException("REASSIGN_ENTRY_CREATE_FAILED");echo (int)$eid;'
    ));
    assert.ok(Number.isSafeInteger(reassignedId) && reassignedId > 0, 'REASSIGN_ENTRY_ID_INVALID');
    sameStepReassignment.entry_id = reassignedId;
    wp(
      '$api=new Gravity_Flow_API(' + Number(m.forms.a) + ');' +
      '$api->process_workflow(' + reassignedId + ');'
    );
    const beforeStep = inspectStepAndAssignees(reassignedId);
    sameStepReassignment.before = beforeStep;
    assert.equal(beforeStep.step_id, stepAId, 'REASSIGN_BEFORE_STEP_ID');
    assert.equal(beforeStep.step_type, 'approval', 'REASSIGN_BEFORE_STEP_TYPE');
    assert.deepEqual(beforeStep.assignees, ['user_id|' + m.users.a], 'REASSIGN_BEFORE_ASSIGNEE_A');
    const expectedAWithTask = sortNums([...m.native_oracle.a.a, reassignedId]);
    const oracleBeforeA = nativeFormAOracle(m.users.a);
    const oracleBeforeB = nativeFormAOracle(m.users.b);
    sameStepReassignment.oracle_before = {
      a_count: oracleBeforeA.length,
      a_contains_entry: oracleBeforeA.includes(reassignedId),
      b_count: oracleBeforeB.length,
      b_contains_entry: oracleBeforeB.includes(reassignedId),
    };
    assert.deepEqual(oracleBeforeA, expectedAWithTask, 'REASSIGN_ORACLE_BEFORE_A');
    assert.deepEqual(oracleBeforeB, [], 'REASSIGN_ORACLE_BEFORE_B');

    await refreshAtomicForm(aLoaded.page, m.forms.a);
    await refreshAtomicForm(bLoaded.page, m.forms.a);
    // Before reassignment: Completeness (A) and Soundness (B).
    const aIdsBefore = await ids(aRoot);
    const bFormAIdsBefore = await ids(bFormARoot);
    sameStepReassignment.ui_before = {
      a_count: aIdsBefore.length,
      a_contains_entry: aIdsBefore.includes(reassignedId),
      b_count: bFormAIdsBefore.length,
      b_contains_entry: bFormAIdsBefore.includes(reassignedId),
    };
    assert.deepEqual(aIdsBefore, expectedAWithTask, 'REASSIGN_BEFORE_COMPLETENESS_A');
    assert.deepEqual(bFormAIdsBefore, [], 'REASSIGN_BEFORE_SOUNDNESS_B');
    assert.deepEqual(await ids(bFormBRoot), m.native_oracle.b.b, 'REASSIGN_BEFORE_FORM_B_UNTOUCHED');

    // Reassign the EXACT SAME entry on the EXACT SAME step from Actor A to Actor B.
    wp(
      '$ok=GFAPI::update_entry_field(' + reassignedId + ',"4","SYN-P1C-REASSIGN-TO-B");' +
      'if(!$ok||is_wp_error($ok))throw new RuntimeException("REASSIGN_FIELD_UPDATE_FAILED");' +
      '$api=new Gravity_Flow_API(' + Number(m.forms.a) + ');' +
      '$api->restart_step(GFAPI::get_entry(' + reassignedId + '));'
    );
    const afterStep = inspectStepAndAssignees(reassignedId);
    sameStepReassignment.after = afterStep;
    assert.equal(afterStep.step_id, stepAId, 'REASSIGN_AFTER_SAME_STEP_ID_REQUIRED');
    assert.equal(afterStep.step_type, 'approval', 'REASSIGN_AFTER_STEP_TYPE');
    assert.deepEqual(afterStep.assignees, ['user_id|' + m.users.b], 'REASSIGN_AFTER_ASSIGNEE_B');
    const oracleAfterA = nativeFormAOracle(m.users.a);
    const oracleAfterB = nativeFormAOracle(m.users.b);
    sameStepReassignment.oracle_after = {
      a_count: oracleAfterA.length,
      a_contains_entry: oracleAfterA.includes(reassignedId),
      b_count: oracleAfterB.length,
      b_contains_entry: oracleAfterB.includes(reassignedId),
    };
    assert.deepEqual(oracleAfterA, m.native_oracle.a.a, 'REASSIGN_ORACLE_AFTER_A');
    assert.deepEqual(oracleAfterB, [reassignedId], 'REASSIGN_ORACLE_AFTER_B');

    await refreshAtomicForm(aLoaded.page, m.forms.a);
    await refreshAtomicForm(bLoaded.page, m.forms.a);
    const aIdsAfter = await ids(aRoot);
    const bFormAIdsAfter = await ids(bFormARoot);
    sameStepReassignment.ui_after = {
      a_count: aIdsAfter.length,
      a_contains_entry: aIdsAfter.includes(reassignedId),
      b_count: bFormAIdsAfter.length,
      b_contains_entry: bFormAIdsAfter.includes(reassignedId),
    };
    // After reassignment: Soundness & Completeness checked separately for A and B.
    assert.equal(aIdsAfter.includes(reassignedId), false, 'REASSIGN_AFTER_SOUNDNESS_A');
    assert.deepEqual(aIdsAfter, m.native_oracle.a.a, 'REASSIGN_AFTER_COMPLETENESS_A');
    assert.deepEqual(bFormAIdsAfter, [reassignedId], 'REASSIGN_AFTER_COMPLETENESS_AND_SOUNDNESS_B');
    assert.deepEqual(await ids(bFormBRoot), m.native_oracle.b.b, 'REASSIGN_AFTER_FORM_B_UNTOUCHED');
    const bDetailHref = await bFormARoot.locator('[data-ciq2-entry="' + reassignedId + '"] a[data-ciq2-detail]').getAttribute('href');
    const bDetailUrl = new URL(bDetailHref);
    assert.equal(bDetailUrl.searchParams.get('page'), 'gravityflow-inbox', 'REASSIGN_B_DETAIL_PAGE');
    assert.equal(bDetailUrl.searchParams.get('view'), 'entry', 'REASSIGN_B_DETAIL_VIEW');
    assert.equal(Number(bDetailUrl.searchParams.get('lid')), reassignedId, 'REASSIGN_B_DETAIL_LID');
  } catch (err) {
    primaryReassignError = err;
    throw err;
  } finally {
    const cleanupErrors = [];
    let entryDeleted = false;
    let metaRestoredExactMatch = false;
    let restoredStepType = null;
    let restoredAssignees = [];
    if (reassignedId > 0) {
      try {
        wp('$d=GFAPI::delete_entry(' + reassignedId + ');if(is_wp_error($d)||$d===false)throw new RuntimeException("REASSIGN_ENTRY_CLEANUP_FAILED");');
        entryDeleted = true;
      } catch (e) { cleanupErrors.push(e); }
    }
    if (stepAMutated) {
      try {
        const restoredMeta = JSON.parse(wp(
          '$orig=json_decode(base64_decode(' + JSON.stringify(origStepAMetaB64) + '),true);' +
          'if(!is_array($orig))throw new RuntimeException("REASSIGN_ORIG_META_RESTORE_DECODE_FAILED");' +
          '$r=GFAPI::update_feed(' + stepAId + ',$orig,' + Number(m.forms.a) + ');' +
          'if(is_wp_error($r)||false===$r)throw new RuntimeException("REASSIGN_STEP_A_RESTORE_FAILED:".(is_wp_error($r)?$r->get_error_message():"false"));' +
          '$api=new Gravity_Flow_API(' + Number(m.forms.a) + ');' +
          '$restored_step=$api->get_step(' + stepAId + ');' +
          'if(!$restored_step)throw new RuntimeException("REASSIGN_STEP_A_RESTORE_READBACK_MISSING");' +
          'echo wp_json_encode($restored_step->get_feed_meta());'
        ));
        restoredStepType = restoredMeta?.type || null;
        restoredAssignees = Array.isArray(restoredMeta?.assignees) ? restoredMeta.assignees : [];
        assert.deepEqual(restoredMeta, origStepAMeta, 'REASSIGN_STEP_A_RESTORE_META_DRIFT');
        metaRestoredExactMatch = true;
      } catch (e) { cleanupErrors.push(e); }
    }
    sameStepReassignment.cleanup = {
      entry_deleted: entryDeleted,
      meta_restored_exact_match: metaRestoredExactMatch,
      restored_step_type: restoredStepType,
      restored_assignees: restoredAssignees,
    };
    if (!primaryReassignError && cleanupErrors.length === 0) {
      assert.deepEqual(nativeFormAOracle(m.users.a), m.native_oracle.a.a, 'REASSIGN_CLEANUP_ORACLE_A');
      assert.deepEqual(nativeFormAOracle(m.users.b), [], 'REASSIGN_CLEANUP_ORACLE_B');
      await refreshAtomicForm(aLoaded.page, m.forms.a);
      await refreshAtomicForm(bLoaded.page, m.forms.a);
      assert.deepEqual(await ids(aRoot), m.native_oracle.a.a, 'REASSIGN_CLEANUP_UI_A');
      assert.deepEqual(await ids(bFormARoot), [], 'REASSIGN_CLEANUP_UI_B');
    } else if (!primaryReassignError && cleanupErrors.length > 0) {
      throw cleanupErrors[0];
    } else if (cleanupErrors.length > 0) {
      console.error('REASSIGN_CLEANUP_ERRORS_AFTER_PRIMARY_FAILURE', cleanupErrors.map(e => String(e?.message || e)));
    }
  }
  checks.push('ATOMIC_SAME_STEP_REASSIGNMENT_A_TO_B_SOUNDNESS_AND_COMPLETENESS');

  // A's cached *initial* page is intentionally replayed to B. Only B's
  // authenticated bootstrap/read may fill the static shell.
  const replay=await context(m.users.b);
  const replayed=await load(replay,'b_cached_a',aLoaded.source);
  assert.deepEqual(await assertActor(replayed.page,'b'),m.native_oracle.b.b);
  checks.push('CACHED_A_DOCUMENT_REPLAY_TO_B_NO_PRIVATE_TASK_LEAK');

  const anonymous=await context();
  const anonymousPage=await load(anonymous,'anon_cached_a',aLoaded.source);
  await anonymousPage.page.waitForFunction(() => {
    return [...document.querySelectorAll('[data-gpp-atomic-inbox2]')].every(x=>
      x.textContent.includes('فهرست در دسترس نیست'));
  },null,{timeout:30000});
  assert.equal(await anonymousPage.page.locator('[data-ciq2-entry]').count(),0);
  checks.push('ANONYMOUS_CACHED_DOCUMENT_HAS_NO_TASKS_OR_GPP_NONCE');

  for(const actor of ['a','b','b_cached_a','anon_cached_a']){
    const expected=actor.startsWith('anon')?403:200;
    const seen=resources.filter(x=>x.actor===actor);
    assert.ok(seen.some(x=>x.action==='gpp_inbox2_atomic_bootstrap' && x.status===expected),
      'Missing authentic bootstrap response for '+actor);
    for (const x of seen) {
      assert.match(x.cache,/\bno-store\b/i,'Private AJAX response was cacheable');
    }
    if(expected===200) {
      assert.ok(seen.some(x=>x.action==='gpp_inbox2_read' && x.status===200),
        'Authorized Atomic did not reuse Inbox 2 authenticated read');
    }
  }
  checks.push('BOOTSTRAP_AND_READ_RESPONSES_PRIVATE_NO_STORE');

  const element=m.element_ids_by_form[String(m.forms.a)];
  const current=aLoaded.page.locator('[data-ciq2-root][data-ciq2-form="'+m.forms.a+'"]');
  const nonce=await current.getAttribute('data-ciq2-nonce');
  const validRead={action:'gpp_inbox2_read',page_id:String(m.post_id),
    form_id:String(m.forms.a),native_page_id:String(m.native_page_id),
    element_id:element,nonce};
  const negatives=[
    ['wrong_element',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.post_id),element_id:'deadbeef'}],
    ['wrong_document',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.native_page_id),element_id:element}],
    ['draft_document',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.negative_pages.draft),element_id:element}],
    ['non_elementor_page',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.negative_pages.plain),element_id:element}],
    ['password_protected_page_without_wp_postpass',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.negative_pages.protected),element_id:element}],
    ['password_protected_native_page_without_wp_postpass',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.negative_pages.protected_native_owner),element_id:element}],
    ['duplicate_element',{action:'gpp_inbox2_atomic_bootstrap',page_id:String(m.negative_pages.duplicate),element_id:element}],
    ['wrong_nonce',{...validRead,nonce:'invalid'}],
    ['wrong_form',{...validRead,form_id:String(m.forms.b)}],
    ['wrong_native_page',{...validRead,native_page_id:String(m.post_id)}],
    ['wrong_read_element',{...validRead,element_id:'deadbeef'}],
  ];
  for(const [label,values] of negatives){
    const resp=await post(a,values);
    assert.equal(resp.status(),403,'Negative control failed closed: '+label);
    const body=await resp.text();
    assert.ok(!body.includes('SYN-P1C-') && !body.includes('data-ciq2-entry'),
      'Denied response disclosed task data: '+label);
  }
  checks.push('ELEVEN_REAL_SERVER_SIDE_IDENTITY_SCOPE_NONCE_NEGATIVE_CONTROLS');

  // Two real Atomic siblings are placed in a native Elementor mobile flex
  // COLUMN by the editor UI. This is a supported page-layout precondition,
  // not a GPP-owned override of the page builder's responsive rules.
  const layout=await aLoaded.page.locator('[data-gpp-atomic-inbox2]').first().evaluate(node=>
    getComputedStyle(node.parentElement).flexDirection);
  assert.equal(layout,'column','Native Elementor responsive layout not applied to real frontend');
  checks.push('NATIVE_ELEMENTOR_MOBILE_TWO_WIDGET_COLUMN_LAYOUT');

  // Revoke A's cookies after cards were drawn: subsequent native read must
  // clear every prior authorized card rather than keep stale private HTML.
  // First verify that the native Elementor flex layout leaves this actual
  // control clickable at 390px; prior run had a sibling button covering it.
  const refreshButton=current.locator('[data-ciq2-refresh]');
  await refreshButton.scrollIntoViewIfNeeded();
  const hit=await refreshButton.evaluate(button=>{
    const box=button.getBoundingClientRect();
    const x=box.left+box.width/2, y=box.top+box.height/2;
    const top=document.elementFromPoint(x,y);
    const holder=button.closest('[data-gpp-atomic-element-id]');
    const rect=element=>{
      const r=element?.getBoundingClientRect();
      return r?{x:r.x,y:r.y,w:r.width,h:r.height}:null;
    };
    return {clickable:button===top||button.contains(top),
      button:rect(button),wrapper:rect(holder),
      topTag:top?.tagName||null,
      topWidget:top?.closest('[data-gpp-atomic-element-id]')?.getAttribute('data-gpp-atomic-element-id')||null,
      buttonWidget:holder?.getAttribute('data-gpp-atomic-element-id')||null};
  });
  assert.ok(hit.clickable,'ATOMIC_MOBILE_REFRESH_OVERLAP '+JSON.stringify(hit));
  await aLoaded.page.screenshot({
    path:path.join(dir,'p1c-atomic-mobile-before-session-revocation.png'),fullPage:true
  });
  await a.clearCookies();
  await refreshButton.click();
  await aLoaded.page.waitForFunction(()=> {
    const x=document.querySelector('[data-ciq2-root][data-ciq2-state="stale"]');
    return x && x.querySelectorAll('[data-ciq2-entry]').length===0;
  },null,{timeout:30000});
  assert.equal(await current.locator('[data-ciq2-entry]').count(),0);
  checks.push('MOBILE_390_ATOMIC_REFRESH_POINTER_REACHABLE','REVOKED_SESSION_CLEARS_PREVIOUS_ATOMIC_CARDS');

  await bLoaded.page.screenshot({path:path.join(dir,'p1c-atomic-frontend-b-390.png'),fullPage:true});
  // GPP-22, independent operational audit: use the already authenticated
  // synthetic B operator and the existing published Atomic page. Enable the
  // shipped Entry Detail profile via its normal setup service in this
  // disposable lab only, after the original P1-C checks.
  const evidenceUrl = raw => {
    const u = new URL(raw);
    u.searchParams.delete('gpp_return_proof');
    return u.href;
  };
  const redactProof = value => String(value).replace(/([?&]gpp_return_proof=)[^&\s"'<>]+/g, '$1[redacted]');
  const journey = {
    head: env.GPP_WU21_REPOSITORY_SHA,
    scenario: 'ATOMIC_B_REVIEW_RETURN',
    status: 'NOT_PROVEN',
    phase: 'fixture',
    origin_page_id: m.post_id,
    native_page_id: m.native_page_id,
    viewport: bLoaded.page.viewportSize(),
  };
  try {
    const page = bLoaded.page;
    const form = Number(m.forms.b);
    assert.ok(Number.isSafeInteger(form) && form > 0);
    // Entry Detail setup can advance the shared immutable binding version.
    // Measure the actual active identity and native Inbox geometry in fresh
    // WP-CLI processes, not a stale PHP or previously rendered browser cache.
    function bindingState() {
      return JSON.parse(wp(
        '$ops=\\GravityPresentationProfiles\\GravityForms\\OperationsSetupService::forWordPress();' +
        '$reader=new \\GravityPresentationProfiles\\Core\\Lifecycle\\BindingSetLifecycle(new \\GravityPresentationProfiles\\Core\\Lifecycle\\WordPressOptionStateStore(\\GravityPresentationProfiles\\Core\\Lifecycle\\BindingSetLifecycle::OPTION_NAME),new \\GravityPresentationProfiles\\Core\\Lifecycle\\EvidenceReferenceGate(array()));' +
        '$active=$reader->resolve($ops->bindingContext('+form+'));' +
        '$contract=\\GravityPresentationProfiles\\SRWF\\GravityFlow\\InboxTableHeaderPresentation::initialGeometryContract(array("form_id"=>'+form+'));' +
        'echo wp_json_encode(array("binding_id"=>$active["binding_set_id"]??null,"binding_version"=>$active["binding_set_version"]??null,"geometry"=>$contract));'
      ));
    }
    const beforeDetail = bindingState();
    journey.setup_transition = {before_detail:beforeDetail};
    assert.ok(beforeDetail.binding_version && beforeDetail.geometry?.column_ids?.length===5,
      'Journey fixture: initial Inbox binding is not qualified');
    // Exercise the actual administrator entry point, not a direct setup
    // invocation. The independent readback and fresh B browser remain the
    // oracle for the exact binding and the operational effect.
    const adminWitness={kind:'GPP22_ADMIN_ENTRY_DETAIL_SETUP_AND_DIAGNOSTICS',status:'NOT_PROVEN',phase:'login'};
    journey.admin=adminWitness;
    const settingsUrl=origin+'/wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
    const admin=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
    const adminPage=await admin.newPage();
    const diagState=()=>JSON.parse(wp(
      'echo wp_json_encode(\\GravityPresentationProfiles\\GravityForms\\EntryDetailSetupDiagnosticStore::forWordPress()->snapshot());'
    ));
    let setup;
    let initialAdminLocale=null;
    try {
      await adminPage.goto(origin+'/wp-login.php',{waitUntil:'domcontentloaded',timeout:45000});
      await adminPage.locator('#user_login').fill(env.P1C_ADMIN_USERNAME);
      await adminPage.locator('#user_pass').fill(env.P1C_ADMIN_PASSWORD);
      await Promise.all([adminPage.waitForURL(/\/wp-admin\//,{timeout:45000}),adminPage.locator('#wp-submit').click()]);
      adminWitness.phase='settings';
      const response=await adminPage.goto(settingsUrl,{waitUntil:'networkidle',timeout:45000});
      assert.ok(response?.ok());
      const selector=adminPage.getByLabel('Initialize / Adopt Entry Detail presentation',{exact:true});
      await selector.waitFor({state:'visible',timeout:30000});
      assert.equal(await selector.count(),1);
      const formTitle=wp('echo (string)rgar(GFAPI::get_form('+form+'),"title");');
      assert.ok(formTitle.startsWith('P1C Synthetic'));
      const option=selector.locator('option[value="form:'+form+'"]');
      assert.equal(await option.count(),1);
      assert.ok((await option.innerText()).includes(formTitle),'Setup choice must identify selected form');
      const previousDiag=diagState();
      const resultMarker=adminPage.locator('[data-gpp-entry-detail-setup-result="completed"]');
      assert.equal(await resultMarker.count(),0,'Fresh settings cannot claim setup success');
      assert.ok((await adminPage.locator('body').innerText()).includes('No Entry Detail setup action has completed in this settings request.'));
      adminWitness.phase='save';
      await selector.focus();
      assert.equal(await selector.evaluate(node=>node===document.activeElement),true);
      await selector.selectOption('form:'+form);
      const settingsForm=selector.locator('xpath=ancestor::form');
      assert.equal(await settingsForm.count(),1);
      const submit=settingsForm.locator('button[type="submit"],input[type="submit"]').last();
      await submit.waitFor({state:'visible',timeout:15000});
      await Promise.all([adminPage.waitForNavigation({waitUntil:'networkidle',timeout:45000}),submit.click()]);
      const afterDiag=diagState();
      const record=afterDiag.latest_attempt;
      assert.ok(afterDiag.revision>previousDiag.revision,'No fresh setup attempt recorded');
      assert.equal(record.selected_form_id,form);
      assert.equal(record.result,'COMPLETED');
      assert.equal(record.reason_code,'entry_detail_setup_completed');
      assert.equal(record.binding_set.binding_set_id,beforeDetail.binding_id);
      assert.equal(record.binding_set.binding_set_version,bindingState().binding_version);
      assert.equal(record.entry_detail_activation.profile_id,'srwf.operations.entry-detail.v1');
      adminWitness.phase='success_feedback_en_US';
      await resultMarker.waitFor({state:'visible',timeout:15000});
      assert.equal(await resultMarker.count(),1);
      assert.equal(await resultMarker.getAttribute('role'),'status');
      const englishFeedback=await resultMarker.innerText();
      assert.ok(englishFeedback.includes('Entry Detail setup/adoption completed for '+formTitle+' (Form '+form+').'));
      assert.ok(englishFeedback.includes('This confirms configuration only.'));
      setup={status:record.result,completed:true};
      journey.setup=setup;
      adminWitness.setup={selected_form_id:record.selected_form_id,result:record.result,
        binding_set:record.binding_set,reason_code:record.reason_code};
      // A successful action must not remain selected and silently rerun on
      // a later ordinary settings save.
      await adminPage.goto(settingsUrl,{waitUntil:'networkidle',timeout:45000});
      assert.equal(await selector.inputValue(),'','Setup action must be reset on fresh settings render');
      assert.equal(await resultMarker.count(),0,'A new GET must not present old setup success as a current action');
      adminWitness.phase='diagnostics_download';
      const diagnostic=adminPage.locator('[data-gpp-diagnostics="local"]');
      await diagnostic.waitFor({state:'visible',timeout:15000});
      const support=diagnostic.locator('[data-gpp-support-bundle-download]');
      await support.waitFor({state:'visible',timeout:15000});
      assert.equal(await support.count(),1);
      assert.ok((await support.innerText()).trim().length>0,'Support download must have a visible accessible label');
      const [download]=await Promise.all([adminPage.waitForEvent('download',{timeout:30000}),support.click()]);
      assert.equal(download.suggestedFilename(),'gpp-support-bundle.json');
      const raw=fs.readFileSync(await download.path(),'utf8');
      const bundle=JSON.parse(raw);
      assert.equal(bundle.schema_version,'1.1.0');
      assert.equal(bundle.bundle_type,'gpp.support_bundle');
      assert.deepEqual(bundle.observed.entry_detail_setup,record);
      for(const key of ['submitted_entry_values','uploaded_file_names_and_contents','cookies_tokens_credentials_headers',
        'absolute_server_paths','exception_messages_and_stack_arguments']) {
        assert.equal(bundle.privacy_boundary[key],'OMITTED');
      }
      const forbidden=['SYN-P1C-','SYN-B-',env.P1C_ADMIN_PASSWORD,
        ...(await admin.cookies()).map(cookie=>cookie.value)].filter(Boolean);
      assert.ok(forbidden.every(value=>!raw.includes(value)),'Support download contains prohibited fixture values');
      adminWitness.diagnostics={schema:bundle.schema_version,selected_form_id:record.selected_form_id,
        binding_version:record.binding_set.binding_set_version,privacy_boundary:bundle.privacy_boundary,
        actual_download:true,setup_record_matches:true};
      // Test only the new request-local feedback in the other shipped locale.
      // This is not the held bilingual Help inventory operation.
      adminWitness.phase='success_feedback_fa_IR';
      initialAdminLocale=wp('echo (string)get_user_meta(get_user_by("login","bootstrap_admin")->ID,"locale",true);');
      assert.equal(wp('$u=get_user_by("login","bootstrap_admin");update_user_meta($u->ID,"locale","fa_IR");echo get_user_locale($u);'),'fa_IR');
      await adminPage.goto(settingsUrl,{waitUntil:'networkidle',timeout:45000});
      const faSelector=adminPage.getByLabel('آماده‌سازی / فعال‌سازی جزئیات پرونده',{exact:true});
      await faSelector.waitFor({state:'visible',timeout:30000});
      assert.equal(await resultMarker.count(),0);
      assert.ok((await adminPage.locator('body').innerText()).includes('در این درخواست تنظیمات، هیچ عملیات راه‌اندازی جزئیات پرونده کامل نشده است.'));
      const beforeFa=bindingState(), beforeFaDiag=diagState();
      await faSelector.selectOption('form:'+form);
      const faSubmit=faSelector.locator('xpath=ancestor::form').locator('#gform-settings-save');
      await Promise.all([adminPage.waitForNavigation({waitUntil:'networkidle',timeout:45000}),faSubmit.click()]);
      await resultMarker.waitFor({state:'visible',timeout:15000});
      const faFeedback=await resultMarker.innerText();
      assert.ok(faFeedback.includes('راه‌اندازی جزئیات پرونده برای '+formTitle+' (فرم '+form+') کامل شد.'));
      assert.ok(faFeedback.includes('این پیام فقط تأیید تنظیمات است.'));
      assert.equal(await resultMarker.getAttribute('role'),'status');
      const faDiag=diagState();
      assert.ok(faDiag.revision>beforeFaDiag.revision);
      assert.equal(faDiag.latest_attempt.result,'COMPLETED');
      assert.deepEqual(bindingState(),beforeFa,'Localized explicit rerun must be idempotent');
      adminWitness.localized_feedback={en_US:true,fa_IR:true,request_local:true,semantic_status:true,
        selected_form:true,configuration_only:true,idempotent_fa_rerun:true};
      adminWitness.status='PASS';
      checks.push(adminWitness.kind,'GPP22_ENTRY_DETAIL_SETUP_FEEDBACK_BOTH_LOCALES');
    } catch(error) {
      adminWitness.status='FAIL';
      // Do not persist the raw support response or a possible secret in
      // assertion output. The named phase localizes the failing UI seam.
      adminWitness.error=String(error?.name||'Error');
      throw new Error('GPP22 administrative qualification failed at '+adminWitness.phase);
    } finally {
      try {
        if(initialAdminLocale!==null) {
          wp('$u=get_user_by("login","bootstrap_admin");$locale='+JSON.stringify(initialAdminLocale)+';if($locale===""){delete_user_meta($u->ID,"locale");}else{update_user_meta($u->ID,"locale",$locale);}');
        }
      } finally { await admin.close(); }
    }
    assert.equal(setup.completed,true,'Entry Detail UI setup did not complete');
    const afterDetail = bindingState();
    journey.setup_transition.after_detail=afterDetail;
    // Observe the intermediate lifecycle state using a real fresh request.
    // Do not treat a previously displayed current snapshot as fresh proof.
    await page.reload({waitUntil:'domcontentloaded',timeout:30000});
    await page.waitForFunction(()=>{
      const roots=[...document.querySelectorAll('[data-ciq2-root]')];
      return roots.length===2 && roots.every(root=>['current','stale'].includes(root.dataset.ciq2State));
    },null,{timeout:45000});
    journey.setup_transition.intermediate_browser=await page.locator('[data-ciq2-root]').evaluateAll(roots=>
      roots.map(root=>({form:Number(root.dataset.ciq2Form),state:root.dataset.ciq2State,
        cards:root.querySelectorAll('[data-ciq2-entry]').length})));
    journey.setup_transition.binding_version_advanced=beforeDetail.binding_version!==afterDetail.binding_version;
    journey.setup_transition.inbox_geometry_lost=!!beforeDetail.geometry && !afterDetail.geometry;
    const readinessPreserved=JSON.stringify(afterDetail.geometry)===JSON.stringify(beforeDetail.geometry) &&
      journey.setup_transition.intermediate_browser.length===2 &&
      journey.setup_transition.intermediate_browser.every(root=>root.state==='current' &&
        root.cards===(root.form===form?m.native_oracle.b.b.length:m.native_oracle.b.a.length));
    journey.setup_transition.status=readinessPreserved?'PASS':'FAIL';

    // If preservation failed, record it as FAIL and recover only the disposable
    // fixture so independent navigation checks can still run. The final gate
    // remains failed regardless of successful fixture recovery.
    if (!afterDetail.geometry) {
      const inboxSetup=JSON.parse(wp(
        '$r=\\GravityPresentationProfiles\\GravityForms\\InboxSetupService::forWordPress()->initialize(array("form_id"=>'+form+'));' +
        'echo wp_json_encode(array("status"=>$r["status"],"readiness"=>$r["steps"]["runtime_readiness"]["outcome"]??null,"completed"=>$r["status"]===\\GravityPresentationProfiles\\GravityForms\\InboxSetupService::STATUS_COMPLETED));'
      ));
      journey.setup_transition.inbox_setup=inboxSetup;
      assert.equal(inboxSetup.completed,true,'Journey fixture: Inbox setup did not complete');
      assert.ok(['qualified','already_qualified'].includes(inboxSetup.readiness),'Journey fixture: Inbox readiness not qualified');
    }
    const afterInbox=bindingState();
    journey.setup_transition.after_inbox=afterInbox;
    assert.deepEqual(afterInbox.geometry,beforeDetail.geometry,'Journey fixture: qualified native columns were not restored');
    await page.reload({waitUntil:'domcontentloaded',timeout:30000});
    await assertActor(page,'b');
    checks.push('GPP22_FRESH_DUAL_SURFACE_FIXTURE_READY');
    journey.origin = page.url();
    const task = page.locator('[data-ciq2-root][data-ciq2-form="'+form+'"] [data-ciq2-entry]:visible').first();
    const entry = Number(await task.getAttribute('data-ciq2-entry'));
    assert.ok(m.native_oracle.b.b.includes(entry), 'Journey fixture: selected task must belong to the authorized synthetic operator');
    journey.entry_id = entry;

    journey.phase = 'open_detail';
    await Promise.all([
      page.waitForNavigation({waitUntil: 'domcontentloaded', timeout: 30000}),
      task.locator('a[data-ciq2-detail]').click()
    ]);
    const detailUrl = new URL(page.url());
    journey.detail = evidenceUrl(detailUrl.href);
    journey.status = 'FAIL';
    assert.equal(detailUrl.searchParams.get('view'), 'entry');
    assert.equal(Number(detailUrl.searchParams.get('lid')), entry);
    journey.status = 'NOT_PROVEN';
    await page.locator('.gravityflow_workflow_detail').waitFor({state: 'visible', timeout: 15000});
    await page.locator('[data-gpp-entry-detail="ready"]').first().waitFor({state: 'attached', timeout: 15000});

    journey.phase = 'product_return';
    const control = page.locator('a.gpp-entry-journey__return:visible, .gravityflow-back-link-container a.back-link:visible');
    await control.first().waitFor({state: 'visible', timeout: 15000});
    assert.equal(await control.count(), 1, 'Journey fixture: expected one unambiguous product return control');
    journey.control_text = (await control.innerText()).trim();
    journey.control_kind = await control.evaluate(node =>
      node.classList.contains('gpp-entry-journey__return') ? 'gpp' : 'native');
    await Promise.all([
      page.waitForNavigation({waitUntil: 'domcontentloaded', timeout: 30000}),
      control.click()
    ]);
    journey.destination = evidenceUrl(page.url());
    journey.phase = 'destination';
    await page.waitForFunction(() =>
      !!document.querySelector('[data-gpp-atomic-inbox2], [data-js="gflow-inbox"] .ag-root-wrapper'),
      null, {timeout: 30000});
    journey.destination_atomic = await page.locator('[data-gpp-atomic-inbox2]').count();
    journey.destination_native = await page.locator('[data-js="gflow-inbox"] .ag-root-wrapper').count();
    if (!journey.destination_atomic && journey.destination_native) {
      journey.status = 'FAIL';
      journey.finding = 'OBSERVED_RETURN_TO_NATIVE_INBOX_INSTEAD_OF_ATOMIC_ORIGIN';
      assert.fail('GPP-22: actual return control reached Native Inbox instead of the Atomic origin');
    }
    journey.status = 'FAIL';
    const canonical = raw => {
      const u = new URL(raw);
      u.hash = '';
      u.searchParams.sort();
      return u.href;
    };
    const samePage = canonical(journey.destination) === canonical(journey.origin)
      || await page.locator('body').evaluate((body, id) => body.classList.contains('page-id-'+id), m.post_id);
    assert.ok(samePage, 'Returned Atomic page is not the originating published page');
    assert.equal(new URL(journey.destination).searchParams.has('view'), false);
    assert.equal(new URL(journey.destination).searchParams.has('lid'), false);
    journey.destination_status = 'PASS';
    journey.phase = 'returned_membership';
    const returned = await assertActor(page, 'b');
    assert.deepEqual(returned, m.native_oracle.b.b, 'Return without action must preserve the authorized task list');
    journey.status = 'PASS';
    checks.push('GPP22_ATOMIC_ACTUAL_REVIEW_RETURN_AND_MEMBERSHIP');
    // Preserve a direct native return, and reject an invalid navigation hint.
    // Reuse the same synthetic user, entry and real native Detail, without
    // mutating any workflow state or substituting browser history.
    journey.controls = [];
    const returnControl = p => p.locator('a.gpp-entry-journey__return:visible, .gravityflow-back-link-container a.back-link:visible');
    async function nativeReturnControl(kind, target) {
      const witness = {kind, status:'NOT_PROVEN', phase:'open_detail'};
      journey.controls.push(witness);
      try {
        const resp = await page.goto(target.href,{waitUntil:'domcontentloaded',timeout:30000});
        assert.ok(resp?.ok(), 'Native Detail fixture did not load');
        await page.locator('[data-gpp-entry-detail="ready"]').first().waitFor({state:'attached',timeout:15000});
        witness.phase = 'product_return';
        const back = returnControl(page);
        await back.first().waitFor({state:'visible',timeout:15000});
        assert.equal(await back.count(),1);
        await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),back.click()]);
        witness.destination = evidenceUrl(page.url());
        witness.phase = 'destination';
        await page.waitForFunction(() => !!document.querySelector('[data-gpp-atomic-inbox2], [data-js="gflow-inbox"] .ag-root-wrapper'),null,{timeout:30000});
        witness.status = 'FAIL';
        assert.equal(await page.locator('[data-gpp-atomic-inbox2]').count(),0,'Native return must not be globally redirected');
        assert.ok(await page.locator('[data-js="gflow-inbox"] .ag-root-wrapper').count()>0,'Native Inbox grid missing');
        const dest = new URL(page.url());
        assert.ok(Number(dest.searchParams.get('page_id'))===m.native_page_id ||
          await page.locator('body').evaluate((body,id)=>body.classList.contains('page-id-'+id),m.native_page_id),
          'Native return must reach configured native page');
        assert.equal(dest.searchParams.has('view'),false);
        assert.equal(dest.searchParams.has('lid'),false);
        witness.status='PASS';
        checks.push(kind);
      } catch(error) {
        witness.error=redactProof(error?.message||error).slice(0,1000);
        throw error;
      }
    }
    const direct = new URL(detailUrl.href);
    for(const key of ['gpp_return_page','gpp_return_element','gpp_return_proof']) direct.searchParams.delete(key);
    await nativeReturnControl('GPP22_DIRECT_NATIVE_RETURN_PRESERVED',direct);
    const invalid = new URL(detailUrl.href);
    invalid.searchParams.set('gpp_return_proof','invalid');
    await nativeReturnControl('GPP22_INVALID_ORIGIN_HINT_NATIVE_FALLBACK',invalid);

    // Shortcode shares the renderer but has its own saved-page admission.
    // Exercise it separately on a disposable published WordPress page.
    const shortcode = {kind:'GPP22_SHORTCODE_ACTUAL_REVIEW_RETURN',status:'NOT_PROVEN',phase:'fixture'};
    journey.controls.push(shortcode);
    let shortcodeFixture;
    try {
      const nativePage = Number(m.native_page_id);
      assert.ok(Number.isSafeInteger(nativePage) && nativePage>0);
      const fixture = JSON.parse(wp('wp_set_current_user(1);$p=wp_insert_post(array("post_type"=>"page","post_status"=>"publish","post_title"=>"GPP22 Synthetic Shortcode Return","post_content"=>\'[gpp_inbox_2 form="'+form+'" native_page="'+nativePage+'"]\'),true);if(is_wp_error($p)){throw new RuntimeException("GPP22_SHORTCODE_FIXTURE");}echo wp_json_encode(array("id"=>(int)$p,"url"=>get_permalink($p)));'));
      shortcodeFixture=fixture;
      await page.goto(fixture.url,{waitUntil:'domcontentloaded',timeout:30000});
      const root=page.locator('[data-ciq2-root][data-ciq2-form="'+form+'"]');
      await root.waitFor({state:'visible',timeout:15000});
      await page.waitForFunction(()=>document.querySelector('[data-ciq2-root]')?.dataset.ciq2State==='current',null,{timeout:30000});
      assert.deepEqual(await ids(root),m.native_oracle.b.b);
      shortcode.origin=evidenceUrl(page.url());
      shortcode.phase='open_detail';
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),root.locator('a[data-ciq2-detail]').first().click()]);
      shortcode.detail=evidenceUrl(page.url());
      await page.locator('[data-gpp-entry-detail="ready"]').first().waitFor({state:'attached',timeout:15000});
      shortcode.phase='product_return';
      const back=returnControl(page);
      await back.first().waitFor({state:'visible',timeout:15000});
      assert.equal(await back.count(),1);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),back.click()]);
      shortcode.destination=evidenceUrl(page.url());
      shortcode.phase='destination';
      await page.waitForFunction(()=>!!document.querySelector('[data-ciq2-root], [data-js="gflow-inbox"] .ag-root-wrapper'),null,{timeout:30000});
      shortcode.status='FAIL';
      assert.ok(canonical(page.url())===canonical(fixture.url) ||
        await page.locator('body').evaluate((body,id)=>body.classList.contains('page-id-'+id),fixture.id),
        'Shortcode return must reach its own origin');
      assert.equal(new URL(page.url()).searchParams.has('view'),false);
      assert.equal(new URL(page.url()).searchParams.has('lid'),false);
      await page.waitForFunction(()=>document.querySelector('[data-ciq2-root]')?.dataset.ciq2State==='current',null,{timeout:30000});
      assert.deepEqual(await ids(root),m.native_oracle.b.b);
      shortcode.status='PASS';
      checks.push(shortcode.kind);
    } catch(error) {
      shortcode.error=redactProof(error?.message||error).slice(0,1000);
      throw error;
    }

    // Use distinct newly seeded cases for native actions; do not consume the
    // original B oracle used by the subsequent P1-C browser-lifecycle job.
    const originalQueue=[...m.native_oracle.b.b];
    const actionFixture=m.action_fixture;
    assert.ok(actionFixture?.confirmation_prompt && Number.isSafeInteger(actionFixture.review_id)
      && Number.isSafeInteger(actionFixture.correction_id),'Native action fixture lacks persisted settings');
    const sorted=values=>[...values].sort((a,b)=>a-b);
    async function openTask(root, entryId) {
      await Promise.all([page.waitForNavigation({waitUntil:'networkidle',timeout:30000}),
        root.locator('[data-ciq2-entry="'+entryId+'"] a[data-ciq2-detail]').click()]);
      assert.equal(Number(new URL(page.url()).searchParams.get('lid')),entryId);
      await page.locator('.gravityflow_workflow_detail').waitFor({state:'visible',timeout:15000});
    }
    // The two independently persisted source pages have distinct return
    // contracts. Share the native action sequence, not the destination oracle.
    const surfaces=[
      {key:'ATOMIC',url,origin:journey.origin,pageId:m.post_id},
      {key:'SHORTCODE',url:shortcodeFixture.url,origin:shortcodeFixture.url,pageId:shortcodeFixture.id}
    ];
    async function currentSurface(surface) {
      if(surface.key==='ATOMIC')await waitForCurrent(page);
      else {
        await page.waitForFunction(()=> {
          const roots=document.querySelectorAll('[data-ciq2-root]');
          return roots.length===1 && roots[0].dataset.ciq2State==='current';
        },null,{timeout:45000});
        assert.equal(await page.locator('[data-gpp-atomic-inbox2]').count(),0);
      }
    }
    async function returnSurface(surface,witness,expectedQueue) {
      const back=returnControl(page);
      await back.first().waitFor({state:'visible',timeout:15000});
      assert.equal(await back.count(),1);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),back.click()]);
      const destination=evidenceUrl(page.url());
      witness.destination=destination;
      assert.ok(canonical(destination)===canonical(surface.origin) ||
        await page.locator('body').evaluate((body,id)=>body.classList.contains('page-id-'+id),surface.pageId),
        'Native action journey must return to its originating '+surface.key+' page');
      assert.equal(new URL(page.url()).searchParams.has('view'),false);
      assert.equal(new URL(page.url()).searchParams.has('lid'),false);
      await currentSurface(surface);
      assert.deepEqual(await ids(page.locator('[data-ciq2-root][data-ciq2-form="'+form+'"]')),expectedQueue);
      if(surface.key==='ATOMIC')assert.deepEqual(await ids(page.locator('[data-ciq2-root][data-ciq2-form="'+m.forms.a+'"]')),m.native_oracle.b.a);
    }
    async function nativeAction(value, witness, dismiss=false) {
      const button=page.locator('.gravityflow-status-box .gravityflow-action-buttons button[value="'+value+'"]:visible').first();
      await button.waitFor({state:'visible',timeout:15000});
      witness.control=await button.evaluate(node=>({value:node.value,enabled:!node.disabled,
        native_handler:(node.getAttribute('onclick')||'').includes('handleApprovalStepButtonClick')}));
      assert.equal(witness.control.value,value);
      assert.equal(witness.control.enabled,true);
      assert.equal(witness.control.native_handler,true,'Native approval handler missing');
      const confirm=page.waitForEvent('dialog',{timeout:15000}).then(async dialog=>{
        witness.dialog_type=dialog.type();
        if(dismiss)await dialog.dismiss();else await dialog.accept();
      });
      if(dismiss)await Promise.all([button.click(),confirm]);
      else await Promise.all([page.waitForNavigation({waitUntil:'networkidle',timeout:30000}),button.click(),confirm]);
      assert.equal(witness.dialog_type,'confirm','Native confirmation was not observed');
    }
    // Match the existing MR-6 print witness: only suppress the physical
    // print dialog, never the real dispatcher, native request or response.
    await page.context().addInitScript(()=>{ window.print=()=>{}; });
    async function printAndReturn(surface,root,entryId,hostState,expectedQueue) {
      const witness={kind:'GPP22_'+surface.key+'_PRINT_AND_RETURN',status:'FAIL',phase:'print'};
      journey.controls.push(witness);
      const before=hostState();
      const detailBefore=page.url();
      const button=page.locator('[data-gpp-print-utility="dossier"] [data-gpp-dossier-print-button]:visible');
      await button.waitFor({state:'visible',timeout:15000});
      assert.equal(await button.count(),1);
      const target=new URL(await button.getAttribute('data-gpp-dossier-print-url'),origin);
      assert.equal(target.origin,new URL(origin).origin);
      assert.equal(target.pathname,'/wp-admin/admin-ajax.php');
      assert.equal(target.searchParams.get('action'),'gravityflow_print_entries');
      assert.equal(target.searchParams.get('gpp_presentation'),'dossier');
      assert.equal(Number(target.searchParams.get('lid')),entryId);
      const expectedValue=wp('echo (string)rgar(GFAPI::get_entry('+entryId+'),"4");');
      assert.ok(expectedValue.startsWith('SYN-P1C-ACTION-'));
      const existing=new Set(page.context().pages());
      const nativeAvailable=await page.evaluate(()=>typeof window.printPage==='function');
      const [response]=await Promise.all([
        page.context().waitForEvent('response',{predicate:r=>r.url()===target.href,timeout:30000}),
        button.click()
      ]);
      assert.equal(response.request().method(),'GET');
      assert.equal(response.status(),200);
      const html=await response.text();
      assert.ok(/data-gpp-print-state=["']ready["']/.test(html),'Actual Print response must contain a ready dossier');
      assert.ok(html.includes(expectedValue),'Actual Print response must contain the selected synthetic entry');
      const traceMatch=html.match(/<script[^>]*class=["']gpp-print-decision-trace["'][^>]*>([\s\S]*?)<\/script>/i);
      assert.ok(traceMatch,'Print response must contain native post-permission decision evidence');
      const trace=JSON.parse(traceMatch[1]);
      assert.ok(trace.some(x=>x.stage==='HOST_PRINT_CONTEXT_ADMITTED'&&x.outcome==='post_permission_seam_reached'));
      assert.ok(trace.some(x=>x.stage==='PRINT_COMPOSITION_READY'&&x.outcome==='ready_two_pages'));
      if(nativeAvailable) {
        await page.waitForFunction(expected=>[...document.querySelectorAll('iframe')].some(frame=>frame.src===expected),
          target.href,{timeout:15000});
      } else {
        const popup=page.context().pages().find(p=>!existing.has(p));
        assert.ok(popup,'Native fallback must open a separate print page');
        await popup.waitForLoadState('domcontentloaded');
        await popup.close();
      }
      await page.waitForFunction(()=>document.querySelector('[data-gpp-dossier-print-button]')?.getAttribute('aria-busy')==='false',
        null,{timeout:20000});
      assert.equal(page.url(),detailBefore,'Printing must leave the originating Detail intact');
      assert.deepEqual(hostState(),before,'Printing must not change native workflow state');
      witness.print={entry_id:entryId,status:response.status(),ready_two_pages:true,
        native_dispatch:nativeAvailable,physical_dialog:'NOT_PROVEN'};
      witness.phase='product_return';
      await returnSurface(surface,witness,expectedQueue);
      witness.status='PASS';
      checks.push(witness.kind);
      await openTask(root,entryId);
      await page.locator('[data-gpp-entry-detail="ready"]').first().waitFor({state:'attached',timeout:15000});
    }
    for (const surface of surfaces) for (const action of ['approved','rejected']) {
      const witness={kind:'GPP22_'+surface.key+'_NATIVE_'+action.toUpperCase()+'_RETURN',status:'NOT_PROVEN',phase:'fixture'};
      journey.controls.push(witness);
      let hostState=null;
      try {
        const actionEntry=Number(wp(
          'wp_set_current_user('+Number(m.users.b)+');$id=GFAPI::add_entry(array("form_id"=>'+form+',"created_by"=>'+Number(m.users.b)+',"1"=>"P1C ACTION","2"=>"'+action+'","4"=>"SYN-P1C-ACTION-'+surface.key+'-'+action+'","5"=>"Synthetic grade","6"=>"Synthetic school"));' +
          'if(is_wp_error($id)||!$id){throw new RuntimeException("GPP22_ACTION_ENTRY");}$api=new Gravity_Flow_API('+form+');$api->process_workflow((int)$id);' +
          '$sent=$api->send_to_step(GFAPI::get_entry($id),'+actionFixture.review_id+');if(false===$sent||is_wp_error($sent)){throw new RuntimeException("GPP22_ACTION_REVIEW_SEED");}echo (int)$id;'
        ));
        assert.ok(Number.isSafeInteger(actionEntry)&&actionEntry>0&&!originalQueue.includes(actionEntry));
        witness.entry_id=actionEntry;
        const expectedPending=sorted([...originalQueue,actionEntry]);
        hostState=()=>JSON.parse(wp(
          'wp_set_current_user('+Number(m.users.b)+');$entry=GFAPI::get_entry('+actionEntry+');$api=new Gravity_Flow_API('+form+');$step=$api->get_current_step($entry);$meta=$step?$step->get_feed_meta():array();' +
          'echo wp_json_encode(array("step"=>$step?(string)$step->get_type():null,"step_id"=>$step?(int)$step->get_id():null,"final"=>(string)gform_get_meta('+actionEntry+',"workflow_final_status"),"api"=>(string)$api->get_status($entry),"field_1"=>(string)rgar($entry,"1"),"confirmation_prompt"=>(string)($meta["confirmation_prompt"]??"")));'
        ));
        witness.before=hostState();
        assert.equal(witness.before.step_id,actionFixture.review_id);
        assert.equal(witness.before.step,'approval');
        assert.equal(witness.before.confirmation_prompt,'1','Fixture must enable native confirmation');
        await page.goto(surface.url,{waitUntil:'domcontentloaded',timeout:30000});
        await currentSurface(surface);
        const root=page.locator('[data-ciq2-root][data-ciq2-form="'+form+'"]');
        assert.deepEqual(await ids(root),expectedPending);
        witness.origin=evidenceUrl(page.url());
        witness.phase='open_detail';
        await openTask(root,actionEntry);
        await page.locator('[data-gpp-entry-detail="ready"]').first().waitFor({state:'attached',timeout:15000});
        if(action==='approved') {
          witness.phase='print_and_return';
          await printAndReturn(surface,root,actionEntry,hostState,expectedPending);
          const cancel={kind:'GPP22_'+surface.key+'_NATIVE_CANCEL',status:'FAIL',phase:'native_action'};
          journey.controls.push(cancel);
          witness.phase='cancel';
          cancel.before=hostState();
          await nativeAction('approved',cancel,true);
          cancel.after=hostState();
          assert.deepEqual(cancel.after,cancel.before,'Native cancellation must not mutate workflow');
          assert.equal(await page.locator('[data-gpp-entry-journey-result]:visible').count(),0);
          cancel.status='PASS';
          checks.push(cancel.kind);
          const correction={kind:'GPP22_'+surface.key+'_CORRECTION_RETURN_AND_UPDATE',status:'FAIL',phase:'revert'};
          journey.controls.push(correction);
          witness.phase='correction';
          await nativeAction('revert',correction);
          correction.reverted=hostState();
          assert.equal(correction.reverted.step,'user_input');
          assert.equal(correction.reverted.step_id,actionFixture.correction_id);
          await page.locator('[data-gpp-entry-journey="correction"]:visible').waitFor({state:'visible',timeout:15000});
          correction.phase='correction_return';
          await returnSurface(surface,correction,expectedPending);
          correction.phase='reopen_and_update';
          await openTask(root,actionEntry);
          await page.locator('[data-gpp-entry-journey="correction"]:visible').waitFor({state:'visible',timeout:15000});
          const input=page.locator('input[name="input_1"]:visible').first();
          await input.fill('P1C CORRECTED');
          const submit=page.locator('#gravityflow_update_button:visible');
          await submit.waitFor({state:'visible',timeout:15000});
          await Promise.all([page.waitForNavigation({waitUntil:'networkidle',timeout:30000}),submit.click()]);
          correction.updated=hostState();
          assert.equal(correction.updated.step_id,actionFixture.review_id);
          assert.equal(correction.updated.step,'approval');
          assert.equal(correction.updated.field_1,'P1C CORRECTED');
          correction.phase='review_return';
          await returnSurface(surface,correction,expectedPending);
          correction.status='PASS';
          checks.push(correction.kind);
          await openTask(root,actionEntry);
          await page.locator('[data-gpp-entry-detail="ready"]').first().waitFor({state:'attached',timeout:15000});
        }
        witness.phase='native_action';
        witness.status='FAIL';
        await nativeAction(action,witness);
        witness.after=hostState();
        assert.equal(witness.after.step,null);
        assert.equal(witness.after.final,action);
        assert.equal(witness.after.api,action);
        witness.phase='result';
        await page.locator('[data-gpp-entry-journey-result="'+action+'"]:visible').first().waitFor({state:'visible',timeout:15000});
        witness.result=evidenceUrl(page.url());
        witness.phase='product_return';
        await returnSurface(surface,witness,originalQueue);
        witness.status='PASS';
        checks.push(witness.kind);
      } catch(error) {
        witness.error=redactProof(error?.message||error).slice(0,1000);
        // Record actual post-click state even if a dialog/navigation assertion
        // fails. No retry or simulated completion of a native action.
        if(hostState) {
          try { witness.failure_host_state=hostState(); }
          catch(readbackError) { witness.failure_host_state_error=redactProof(readbackError?.message||readbackError).slice(0,500); }
        }
        throw error;
      }
    }
    assert.equal(readinessPreserved,true,'Entry Detail setup must preserve previously qualified Inbox readiness without fixture recovery');
    checks.push('GPP22_ENTRY_DETAIL_SETUP_PRESERVES_INBOX_READINESS');
  } catch(error) {
    journey.error = redactProof(error?.message || error).slice(0, 1000);
    throw error;
  } finally {
    fs.writeFileSync(path.join(dir, 'gpp22-atomic-review-return.json'), JSON.stringify(journey, null, 2));
  }

  await Promise.all([a.close(),b.close(),replay.close(),anonymous.close()]);
} catch(e) {
  failure=String(e?.stack||e).replace(/([?&]gpp_return_proof=)[^&\s"'<>]+/g, '$1[redacted]');
  process.stderr.write(failure.slice(0,1600)+'\n');
} finally {
  fs.writeFileSync(path.join(dir,'p1c-atomic-runtime.json'),JSON.stringify({
    head:env.GPP_WU21_REPOSITORY_SHA,versions:{
      wordpress:admittedHost.wordpress,gravityforms:admittedHost.gravity_forms,
      gravityflow:admittedHost.gravity_flow,elementor:env.P1C_ELEMENTOR_VERSION},
    selected_host_package_sha256:{gravityforms:admittedHost.gravity_forms_zip_sha256,
      gravityflow:admittedHost.gravity_flow_zip_sha256},
    checks,same_step_reassignment:sameStepReassignment,private_requests:requests,private_responses:resources,pageErrors,failure
  },null,2));
  await browser.close();
}
if(failure)process.exit(1);
console.log('P1C_AUTHENTIC_ATOMIC_NATIVE_AB_CACHE_NEGATIVE_CONTROLS_PASS');
