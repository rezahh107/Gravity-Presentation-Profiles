// Qualification-only: exercise the documented native shortcode, never onboarding or license APIs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const grid = '[data-js="gflow-inbox"]';
const rows = grid+' .ag-center-cols-container .ag-row';
const idPattern = /^[1-9]\d*$/;
const ids = values => {
  assert.ok(Array.isArray(values), 'ID array required');
  const result = values.map(String);
  assert.ok(result.every(id => idPattern.test(id)) && new Set(result).size === result.length, 'Invalid or duplicate task ID');
  return result.sort((a,b) => Number(a)-Number(b));
};
export function assertMembership(actual, expected) {
  assert.deepEqual(ids(actual), ids(expected), 'Native task membership differs from independent synthetic seed');
}
export function fixtureOracle(fixture) {
  assert.equal(fixture.data_class, 'SYNTHETIC_NON_PII');
  assert.equal(fixture.operator?.login, 'bootstrap_admin');
  assert.equal(fixture.viewer?.login, 'wu21_viewer');
  assert.notEqual(fixture.operator.id, fixture.viewer.id);
  assert.ok(Number.isInteger(fixture.frontend_inbox_page_id) && fixture.frontend_inbox_page_id > 0);
  assert.equal(fixture.base_entry_count, 25);
  assert.equal(fixture.entry_ids.length, 25);
  const byId = new Map(fixture.entry_records.map(record => [String(record.entry_id), record]));
  assert.equal(byId.size, fixture.entry_records.length);
  assertMembership([...byId.keys()], fixture.entry_ids);
  const form = fixture.forms.find(form => form.key === 'alpha');
  assert.ok(form && Number(form.form_id)>0);
  const alpha = fixture.entry_records.filter(record => record.form_id === form.form_id).map(record => record.entry_id);
  assert.ok(alpha.length > 0 && alpha.length < 20);
  return {all:ids(fixture.entry_ids), alpha:ids(alpha), byId};
}
export function assertRoute(actual, expected, status) {
  const a = new URL(actual), e = new URL(expected);
  assert.equal(status, 200, 'Unexpected HTTP status');
  assert.equal(a.origin, e.origin, 'Unexpected origin');
  assert.equal(a.pathname, e.pathname, 'Unexpected native page route');
  assert.equal(a.search, e.search, 'Unexpected query/redirect');
}
async function run() {
  const {chromium} = await import('playwright');
  const {baseUrl, artifactDir, login} = await import('./inbox-visual-design-v2-browser-lib.mjs');
  const read = name => JSON.parse(fs.readFileSync(path.join(artifactDir,name),'utf8'));
  const runtime = read('runtime.json'), fixture = read('fixture-manifest.json');
  const evidence = {schema_version:'1.0.0',stage:'NATIVE_FRONTEND_INBOX',scope:'DOCUMENTED_SHORTCODE_ONLY_NOT_ADMIN_ONBOARDING_OR_ATOMIC',repository:runtime.repository,workflow:runtime.workflow,package_intent:runtime.package_intent,packages:runtime.plugins,results:[],status:'FAIL'};
  let browser;
  const record = (id,status,details) => evidence.results.push({id,status,details});
  const check = async (id, fn) => {
    try { record(id,'PASS',await fn()); return true; }
    catch (error) { record(id,'FAIL',{error_type:error.name,reason:error.message.slice(0,500)}); return false; }
  };
  const dependent = ['FE-002','FE-003','FE-004'];
  try {
    assert.equal(runtime.repository.commit_sha,process.env.GPP_WU21_REPOSITORY_SHA);
    assert.equal(runtime.workflow.run_id,process.env.GITHUB_RUN_ID);
    assert.equal(runtime.workflow.run_attempt,process.env.GITHUB_RUN_ATTEMPT);
    assert.equal(runtime.package_intent,'exploration');
    assert.equal(runtime.plugins.gravity_flow.zip_sha256,process.env.WU21_FLOW_SHA256);
    assert.equal(runtime.plugins.gravity_forms.zip_sha256,process.env.WU21_GF_SHA256);
    const oracle=fixtureOracle(fixture);
    const url=new URL(fixture.frontend_inbox_url);
    assert.equal(url.origin,new URL(baseUrl).origin);
    assert.equal(url.search,'');
    const signIn=async (page,loginName,password) => {
      process.env.IVD2_ADMIN_USER=loginName; process.env.IVD2_ADMIN_PASSWORD=password;
      await login(page);
      assert.ok((await page.context().cookies(baseUrl)).some(cookie=>cookie.name.startsWith('wordpress_logged_in_')), 'Authenticated session not established');
    };
    const navigate=async page=>{
      const response=await page.goto(url.href,{waitUntil:'domcontentloaded'});
      assertRoute(page.url(),url.href,response?.status());
      assert.equal(await page.locator('#loginform, form input[name="_step_name"]').count(),0,'Unexpected login or setup wizard');
    };
    const readIds=page=>page.locator(rows).evaluateAll(items=>items.map(row=>row.getAttribute('row-id')));
    const waitCount=async(page,count)=>page.waitForFunction(({rows,count})=>document.querySelectorAll(rows).length===count,{rows,count},{timeout:20000});
    const nativeSurface=async page=>{
      await page.locator(grid+' .ag-root-wrapper').waitFor({state:'visible',timeout:30000});
      assert.equal(await page.locator(grid).count(),1);
      assert.equal(await page.locator('.gpp-inbox-card, [col-id="gpp_case_card"], [data-gpp-replacement-inbox], .gpp-custom-inbox-app').count(),0);
    };
    browser=await chromium.launch({headless:true});
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    let first, second;
    const ready=await check('FE-001',async()=>{
      await signIn(page,fixture.operator.login,'wu21-bootstrap-pass-2026');
      await navigate(page);
      await nativeSurface(page);
      await waitCount(page,20);
      first=await readIds(page);
      assert.equal(ids(first).length,20);
      assert.ok(first.every(id=>oracle.byId.has(id)), 'Foreign task in first page');
      return {page_id:fixture.frontend_inbox_page_id,visible_ids:first};
    });
    if(ready){
      await check('FE-002',async()=>{
        const next=page.locator(grid+' [ref="btNext"]'), previous=page.locator(grid+' [ref="btPrevious"]');
        assert.equal(await next.count(),1); assert.equal(await previous.count(),1);
        assert.equal(await next.evaluate(el=>el.classList.contains('ag-disabled')),false);
        await next.click(); await waitCount(page,5); second=await readIds(page);
        assertMembership([...first,...second],oracle.all);
        await previous.focus(); assert.equal(await previous.evaluate(el=>document.activeElement===el),true);
        await page.keyboard.press('Enter'); await waitCount(page,20);
        assert.deepEqual(await readIds(page),first,'Keyboard return changed first page');
        return {first_page_ids:first,second_page_ids:second,expected_ids:oracle.all,keyboard_return:true};
      });
      // Independent reload keeps Search and detail controls testable even if pager failed.
      await check('FE-003',async()=>{
        await navigate(page); await nativeSurface(page); await waitCount(page,20);
        const search=page.locator('[data-js="gflow-inbox-search"]'); assert.equal(await search.count(),1);
        await search.fill('WU21 Alpha Form'); await search.dispatchEvent('keyup'); await waitCount(page,oracle.alpha.length);
        const matched=await readIds(page); assertMembership(matched,oracle.alpha);
        await search.fill('WU21 DEFINITELY NO RESULT'); await search.dispatchEvent('keyup'); await waitCount(page,0);
        await search.fill(''); await search.dispatchEvent('keyup'); await waitCount(page,20);
        return {matched_ids:matched,expected_ids:oracle.alpha,no_result_rows:0,clear_rows:20};
      });
      await check('FE-004',async()=>{
        await navigate(page); await nativeSurface(page); await waitCount(page,20);
        const row=page.locator(rows).first(), id=await row.getAttribute('row-id'), item=oracle.byId.get(id);
        assert.ok(item);
        const link=row.locator('.gflow-inbox__entry-cell-link').first(); await link.waitFor({state:'visible',timeout:10000});
        const href=new URL(await link.getAttribute('href'),page.url());
        assert.equal(href.origin,url.origin); assert.equal(href.pathname,url.pathname);
        assert.equal(href.searchParams.get('page'),'gravityflow-inbox'); assert.equal(href.searchParams.get('view'),'entry');
        assert.equal(href.searchParams.get('id'),String(item.form_id)); assert.equal(href.searchParams.get('lid'),id);
        await link.focus(); assert.equal(await link.evaluate(el=>document.activeElement===el),true);
        await Promise.all([page.waitForURL(href.href,{timeout:30000}),page.keyboard.press('Enter')]);
        assert.equal(await page.locator('#loginform, form input[name="_step_name"]').count(),0);
        return {entry_id:id,form_id:item.form_id,keyboard_navigation:true,scope:'ROUTE_IDENTITY_ONLY_NOT_DETAIL_CONTENT_OR_ACTION_TRUTH'};
      });
    }else for(const id of dependent)record(id,'NOT_RUN',{reason:'FRONTEND_READINESS_FAILED'});
    // Fresh viewer context, independent of operator navigation/pager/search.
    await check('FE-005',async()=>{
      const viewer=await browser.newPage({viewport:{width:1440,height:1000}});
      try{
        await signIn(viewer,fixture.viewer.login,'wu21-synthetic-viewer-2026'); await navigate(viewer);
        await nativeSurface(viewer);
        // Require an explicit rendered empty state, not just an empty initial DOM.
        await viewer.locator(grid+' .ag-overlay-no-rows-center').waitFor({state:'visible',timeout:20000});
        const actual=await readIds(viewer); assertMembership(actual,[]);
        return {visible_ids:actual,empty_state:true,scope:'NON_ASSIGNEE_INBOX_MEMBERSHIP_ONLY_NOT_DIRECT_DETAIL_AUTHORIZATION'};
      }finally{await viewer.close();}
    });
    evidence.status=evidence.results.length===5&&evidence.results.every(row=>row.status==='PASS')?'PASS':'FAIL';
  }catch(error){evidence.error={type:error.name,reason:error.message.slice(0,500)};}
  finally{
    try{if(browser)await browser.close();}finally{fs.writeFileSync(path.join(artifactDir,'frontend-inbox-compatibility.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
  }
  console.log('WU21_FRONTEND_INBOX '+evidence.status);
  if(evidence.status!=='PASS')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await run();
