'use strict';
// Scoped native synthetic fixture, no product installation. Login/navigation adapted from GFNCR successful run 49753457603,
// exact source b3bc4f42089e3d7afcea9fadbd99c21fad09b533. No product install or fixture writes.
const { chromium } = require('playwright');
async function main() {
  const raw = process.env.GPP_TEST_HOST_URL;
  const user = process.env.GPP_TEST_HOST_USERNAME;
  const password = process.env.GPP_TEST_HOST_PASSWORD;
  if (!raw || !user || !password) throw Error('MISSING_DEMO_CONFIGURATION');
  let base;
  try { base = new URL(raw); } catch { throw Error('INVALID_DEMO_BASE_URL'); }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || base.port ||
      !/^[a-z0-9.-]+$/i.test(base.hostname) || !/[a-z]/i.test(base.hostname) || !base.hostname.includes('.') ||
      base.hostname.endsWith('.localhost') || base.hostname.endsWith('.local')) throw Error('INVALID_DEMO_BASE_URL');
  base.pathname = base.pathname.replace(/\/+$/, '') + '/';
  // Accept the ordinary site root, wp-admin/ or wp-login.php URL without changing the origin.
  for (const suffix of ['wp-admin/', 'wp-login.php/']) {
    if (base.pathname.endsWith('/' + suffix)) {
      base.pathname = base.pathname.slice(0, -suffix.length);
      console.log('DEMO_BASE_NORMALIZED_FROM_ADMIN_OR_LOGIN');
      break;
    }
  }
  const url = path => new URL(path, base).href;
  const browser = await chromium.launch({headless:true});
  let stage = 'NETWORK_OR_LOGIN_PAGE';
  try {
    const context = await browser.newContext({serviceWorkers:'block'});
    // Credentials must never be sent to a different origin, including redirected login forms.
    await context.route('**/*', route => {
      try { return new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort(); }
      catch { return route.abort(); }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const sameOrigin = () => { if (new URL(page.url()).origin !== base.origin) throw Error('WRONG_ORIGIN'); };
    async function open(path) {
      let response;
      try {
        response = await page.goto(url(path), {waitUntil:'commit',timeout:25000});
      } catch (error) {
        const match = String(error.message).match(/net::(ERR_[A-Z_]+)/);
        const permitted = new Set(['ERR_NAME_NOT_RESOLVED','ERR_CONNECTION_TIMED_OUT','ERR_CONNECTION_REFUSED','ERR_CONNECTION_RESET','ERR_CERT_AUTHORITY_INVALID','ERR_CERT_COMMON_NAME_INVALID','ERR_ABORTED','ERR_TIMED_OUT','ERR_BLOCKED_BY_CLIENT','ERR_TOO_MANY_REDIRECTS','ERR_HTTP_RESPONSE_CODE_FAILURE']);
        console.log('DEMO_BROWSER_NAVIGATION stage=' + stage + ' error=' + (match && permitted.has(match[1]) ? match[1] : error.name === 'TimeoutError' ? 'TIMEOUT' : 'OTHER'));
        throw Error('NAVIGATION_FAILED');
      }
      sameOrigin();
      console.log('DEMO_BROWSER_HTTP stage=' + stage + ' status=' + (response ? response.status() : 0));
      if (!response || !response.ok()) throw Error('HTTP_NOT_OK');
      await page.waitForLoadState('domcontentloaded',{timeout:15000});
    }
    await open('wp-login.php');
    stage = 'NATIVE_LOGIN_FORM';
    const form = page.locator('#loginform');
    await form.waitFor({state:'visible'});
    const action = await form.evaluate(el => el.action);
    if (new URL(action).origin !== base.origin) throw Error('WRONG_LOGIN_ORIGIN');
    await form.locator('#user_login').fill(user);
    await form.locator('#user_pass').fill(password);
    stage = 'AUTHENTICATED_ADMIN';
    await form.locator('#wp-submit').click();
    await page.waitForURL(u => u.origin === base.origin && u.pathname.includes('/wp-admin'), {timeout:25000});
    await page.locator('#wpadminbar').waitFor({state:'visible'});
    // Only the synthetic fixture named below may be written. No plugin install,
    // settings changes, licensing requests, existing form mutations or credential logs.
    const assert=require('node:assert/strict');
    const title='GPP23 PR202 synthetic c8c3f3b6';
    const description='GPP23 PR202 isolated approval and Inbox2 qualification only';
    const stepName='GPP23 synthetic Review';
    stage='REST_AUTH';
    const nr=await context.request.get(url('wp-admin/admin-ajax.php?action=rest-nonce'),{maxRedirects:0});
    assert.ok(nr.ok());const nonce=(await nr.text()).trim();assert.match(nonce,/^[a-z0-9]{10}$/i);
    async function rest(method,route,data){
      const u=new URL(base);const q=route.split('?');u.searchParams.set('rest_route',q[0]);if(q[1])for(const[k,v]of new URLSearchParams(q[1]))u.searchParams.set(k,v);
      const r=await context.request.fetch(u.href,{method,headers:{'X-WP-Nonce':nonce},...(data===undefined?{}:{data}),maxRedirects:0,timeout:30000});
      console.log('NATIVE_REST_STATUS stage='+stage+' method='+method+' status='+r.status());
      if(!r.ok())throw Error('NATIVE_REST_DENIED_OR_FAILED');
      return await r.json();
    }
    const num=x=>{const n=Number(x);assert.ok(Number.isSafeInteger(n)&&n>0);return n};
    const disabled=x=>x===undefined||x===false||x===0||x==='0'||x===null||x==='';
    const noNotifications=f=>Object.values(f.notifications||{}).every(n=>disabled(n.isActive));
    const owner=await rest('GET','/wp/v2/users/me?_fields=id');
    const ownerId=num(owner.id);
    stage='FIXTURE_FORM_DISCOVERY';
    const collection=await rest('GET','/gf/v2/forms');
    const existing=Object.values(collection).filter(v=>v?.title===title);
    assert.ok(existing.length<=1);
    let formId;
    if(existing.length===0){
      stage='FIXTURE_FORM_CREATE';
      const fields=[['Student First Name','text'],['Student Photo','fileupload'],['Synthetic National ID','text'],['Student Last Name','text'],['Grade / Group','text'],['School','text']].map(([label,type],i)=>({id:i+1,label,type,isRequired:type!=='fileupload'}));
      const created=await rest('POST','/gf/v2/forms',{title,description,labelPlacement:'top_label',fields,notifications:[],button:{type:'text',text:'Submit'}});
      formId=num(created.id);
      console.log('GPP23_OWNED_SYNTHETIC_FORM_CREATED id='+formId);
    }else{
      formId=num(existing[0].id);
      console.log('GPP23_OWNED_SYNTHETIC_FORM_FOUND id='+formId);
    }
    stage='FIXTURE_FORM_READBACK';
    const syntheticForm=await rest('GET','/gf/v2/forms/'+formId);
    assert.equal(num(syntheticForm.id),formId);assert.equal(syntheticForm.title,title);assert.equal(syntheticForm.description,description);
    assert.deepEqual(syntheticForm.fields.map(f=>[num(f.id),f.type,f.label]),[[1,'text','Student First Name'],[2,'fileupload','Student Photo'],[3,'text','Synthetic National ID'],[4,'text','Student Last Name'],[5,'text','Grade / Group'],[6,'text','School']]);
    assert.ok(noNotifications(syntheticForm),'unexpected active form notification');
    console.log('GPP23_SYNTHETIC_FORM_READBACK_PASS id='+formId+' fields=6 activeNotifications=false');
    stage='FIXTURE_EXISTING_FEEDS';
    const feeds=await rest('GET','/gf/v2/forms/'+formId+'/feeds');
    assert.ok(Array.isArray(feeds),'unknown feed list shape');
    assert.ok(feeds.length<=1 && feeds.every(f=>f.addon_slug==='gravityflow'&&f.meta?.step_name===stepName),'unexpected feed');
    let stepId;
    if(!feeds.length){
      stage='FIXTURE_APPROVAL_FEED_CREATE';
      const meta={step_name:stepName,step_type:'approval',description:'Synthetic review only',type:'select',assignees:['user_id|'+ownerId],assignee_policy:'all',display_fields_mode:'all_fields',confirmation_prompt:'0',scheduled:'0',feed_condition_conditional_logic:'0',assignee_notification_enabled:'0',approval_notification_enabled:'0',rejection_notification_enabled:'0',revert_notification_enabled:'0'};
      const feed=await rest('POST','/gf/v2/forms/'+formId+'/feeds',{addon_slug:'gravityflow',meta});
      assert.equal(num(feed.form_id),formId);stepId=num(feed.id);
      console.log('GPP23_SYNTHETIC_APPROVAL_FEED_CREATED id='+stepId);
    }else stepId=num(feeds[0].id);
    stage='FIXTURE_WORKFLOW_READBACK';
    const steps=await rest('GET','/gf/v2/forms/'+formId+'/workflow/steps');
    assert.ok(Array.isArray(steps));
    const approvals=steps.filter(x=>x.type==='approval');
    assert.equal(approvals.length,1);const approval=approvals[0];
    assert.equal(num(approval.id),stepId);assert.equal(approval.name,stepName);assert.equal(approval.is_active,true);
    assert.deepEqual(approval.assignees.map(x=>x.key),['user_id|'+ownerId]);
    assert.ok(steps.every(x=>['workflow_start','approval','workflow_complete'].includes(x.type)));
    assert.ok(Object.entries(approval.settings||{}).filter(([k])=>/notification.*enabled/i.test(k)).every(([,v])=>disabled(v)),'unexpected workflow notifications');
    console.log('GPP23_NATIVE_APPROVAL_CONFIGURATION_PASS form='+formId+' step='+stepId+' assigneeMatch=true notificationsDisabled=true');
    stage='FIXTURE_ENTRIES_DISCOVERY';
    async function entries(){const r=await rest('GET','/gf/v2/forms/'+formId+'/entries');assert.ok(Array.isArray(r.entries));assert.ok(r.entries.every(x=>num(x.form_id)===formId&&x['3']==='GPP23-SYN-001'));return r.entries;}
    let current=await entries();
    assert.ok(current.length<=1);
    if(!current.length){
      stage='NATIVE_FORM_SUBMISSION';
      const posted=await rest('POST','/gf/v2/forms/'+formId+'/submissions',{input_1:'GPP23 Synthetic',input_3:'GPP23-SYN-001',input_4:'Approval',input_5:'Synthetic grade',input_6:'Synthetic school'});
      assert.equal(posted.is_valid,true);
      console.log('GPP23_NATIVE_SUBMISSION_VALID');
      stage='FIXTURE_ENTRY_READBACK';
      current=await entries();
    }
    assert.equal(current.length,1);const entryId=num(current[0].id);
    const entry=await rest('GET','/gf/v2/entries/'+entryId);
    assert.equal(num(entry.id),entryId);assert.equal(num(entry.form_id),formId);assert.equal(entry['3'],'GPP23-SYN-001');
    console.log('GPP23_NATIVE_ENTRY_PERSISTED_PASS form='+formId+' entry='+entryId);
    stage='FIXTURE_PENDING_WORKFLOW';
    const status=await rest('GET','/gf/v2/entries/'+entryId+'/workflow/status');
    // Log only scalar status and step identity, never entry/form/user content.
    const state=String(status.status??status.workflow_status??status.workflow_final_status??'');
    const step=Number(status.current_step?.id??status.step?.id??status.step_id??status.current_step_id??0);
    console.log(JSON.stringify({kind:'NATIVE_PENDING_WORKFLOW_OBSERVATION',formId,entryId,stepId,observedStep:step,status:state.match(/^[a-z_-]{1,32}$/i)?state:'UNRECOGNIZED'}));
    assert.equal(step,stepId);assert.equal(state,'pending');
    console.log('GPP23_NATIVE_FIXTURE_PASS form='+formId+' step='+stepId+' entry='+entryId+' productCandidateNotInstalled=true');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
