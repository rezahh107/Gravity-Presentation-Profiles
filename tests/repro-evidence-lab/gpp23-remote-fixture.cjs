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
    const assert=require('node:assert/strict');
    const formId=28, title='GPP23 PR202 synthetic c8c3f3b6', desc='GPP23 PR202 isolated approval and Inbox2 qualification only', stepName='GPP23 synthetic Review';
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
    const owner=await rest('GET','/wp/v2/users/me?_fields=id');
    const ownerId=num(owner.id);
    stage='EXISTING_FIXTURE_SCOPE';
    const synthetic=await rest('GET','/gf/v2/forms/'+formId);
    assert.equal(num(synthetic.id),formId);assert.equal(synthetic.title,title);assert.equal(synthetic.description,desc);
    assert.ok(Object.values(synthetic.notifications||{}).every(n=>disabled(n.isActive)));
    const fields=[[1,'Student First Name'],[2,'Student Photo'],[3,'Synthetic National ID'],[4,'Student Last Name'],[5,'Grade / Group'],[6,'School']];
    assert.deepEqual(synthetic.fields.map(x=>[num(x.id),x.label]),fields);
    console.log('GPP23_EXISTING_SYNTHETIC_FORM_SCOPE_PASS id=28');
    // The form, approval step, and submitted entry were independently observed in run 49771550906.
    // Do not create or resubmit them. Observe actual native workflow state and the GPP setup POST.
    stage='EXISTING_OWNED_ENTRY_SCOPE';
    const entryId=2236,stepId=18;
    const entry=await rest('GET','/gf/v2/entries/'+entryId);
    assert.equal(num(entry.form_id),formId);assert.equal(entry['3'],'GPP23-SYN-001');
    const flow=await rest('GET','/gf/v2/entries/'+entryId+'/workflow/status');
    assert.equal(num(flow.current_step?.id),stepId);
    console.log(JSON.stringify({kind:'NATIVE_PENDING_WORKFLOW_READBACK',formId,entryId,stepId,finalStatus:String(flow.final_status??'').match(/^[a-z_-]{1,32}$/i)?.[0]??'UNRECOGNIZED'}));
    stage='NATIVE_REVIEW_SURFACE';
    await open('wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=28&lid=2236');
    assert.equal(new URL(page.url()).searchParams.get('lid'),'2236');
    const native=await page.evaluate(()=>({nativeRegion:document.querySelectorAll('.gravityflow-action-buttons').length,nativeButtons:[...document.querySelectorAll('.gravityflow-action-buttons button[type="submit"]')].map(x=>x.value).filter(x=>['approved','rejected','revert'].includes(x)),gppDossier:document.querySelectorAll('.gpp-entry-dossier[data-gpp-entry-detail="ready"]').length}));
    console.log(JSON.stringify({kind:'NATIVE_REVIEW_SURFACE_OBSERVATION',...native}));
    stage='GPP_SETUP_SOURCE_IDENTITY';
    const crypto=require('node:crypto');
    const gitBlob=bytes=>crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    for(const [file,expected]of [['src/GravityForms/AddOn.php','1ea5b0d29919bea99b1d3d8e1387c0091f4dae10'],['src/GravityForms/OperationsSetupService.php','b3ca384d398ec33cf01856f9106e771429ab30e0']]){
      await open('wp-admin/plugin-editor.php?plugin='+encodeURIComponent('gravity-presentation-profiles/gravity-presentation-profiles.php')+'&file='+encodeURIComponent('gravity-presentation-profiles/'+file));
      const contents=page.locator('textarea#newcontent');const current=await page.locator('input[name="file"]').evaluateAll(nodes=>nodes.map(n=>n.value));
      const identity=current.length===1&&current[0]==='gravity-presentation-profiles/'+file;
      console.log(JSON.stringify({kind:'GPP_SETUP_SOURCE_OBSERVATION',file,identity,matchesV071:identity&&await contents.count()===1?gitBlob(Buffer.from(await contents.inputValue(),'utf8'))===expected:null}));
    }
    const settingsPath='wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
    stage='GPP_SETTINGS_REQUEST_DISCRIMINATOR';
    await open(settingsPath);
    const observe=async()=>await page.evaluate(title=>{
      const headings=[...document.querySelectorAll('h4')].filter(x=>x.textContent.trim()===title);
      return {exactHeadingCount:headings.length,bindingTableCount:headings.filter(x=>x.nextElementSibling?.nextElementSibling?.matches('table[data-gpp-binding-management]')).length,
        totalBindingTables:document.querySelectorAll('table[data-gpp-binding-management]').length,
        readinessPresent:!!document.querySelector('[data-gpp-operations-readiness="configuration"]')};
    },title);
    let observed=await observe();
    console.log(JSON.stringify({kind:'GPP_SETUP_CONTEXT_BEFORE',...observed}));
    const selector=page.locator('select[name$="operations_setup_action"],select[id$="operations_setup_action"]');
    if(observed.bindingTableCount===0){
      assert.equal(await selector.count(),1);
      const option=selector.locator('option[value="form:28"]');
      assert.equal(await option.count(),1);assert.ok((await option.innerText()).includes(title));
      const settingsForm=selector.locator('xpath=ancestor::form[1]');
      assert.equal(await settingsForm.count(),1);
      const otherActions=await settingsForm.locator('select[name$="_setup_action"],select[name$="binding_management_action"]').evaluateAll(nodes=>nodes.every(x=>x.value===''));
      assert.ok(otherActions);
      const submit=settingsForm.locator('input[type="submit"].button-primary,button[type="submit"].button-primary').filter({visible:true});
      assert.equal(await submit.count(),1);
      const field=await selector.evaluate(e=>({name:e.name,formMethod:e.form?.method,formAction:e.form?.action}));
      assert.ok(field.name.endsWith('operations_setup_action'));assert.equal(field.formMethod,'post');assert.equal(new URL(field.formAction).origin,base.origin);
      const submitFacts=await submit.evaluate(e=>({name:e.name||'',type:e.type}));
      console.log(JSON.stringify({kind:'GPP_NATIVE_SETUP_CONTROL',fieldName:field.name,formMethod:field.formMethod,submitName:submitFacts.name,submitType:submitFacts.type}));
      await selector.selectOption('form:28');
      const posts=[],responses=[];
      const requestListener=req=>{
        if(req.method()!=='POST'||new URL(req.url()).origin!==base.origin)return;
        const data=req.postData()||'';const params=new URLSearchParams(data);
        posts.push({navigation:req.isNavigationRequest(),pathIsAdmin:new URL(req.url()).pathname.includes('/wp-admin/'),
          selectedAction:params.get(field.name)==='form:28'||data.includes('name="'+field.name+'"\r\n\r\nform:28'),
          saveMarker:params.has(submitFacts.name)&&!!submitFacts.name});
      };
      const responseListener=res=>{if(res.request().method()==='POST'&&new URL(res.url()).origin===base.origin)responses.push({status:res.status(),navigation:res.request().isNavigationRequest()});};
      page.on('request',requestListener);page.on('response',responseListener);
      try{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),submit.click()]);}
      finally{page.off('request',requestListener);page.off('response',responseListener);}
      console.log(JSON.stringify({kind:'GPP_SETUP_ACTUAL_REQUEST',posts,responses}));
      console.log(JSON.stringify({kind:'GPP_SETUP_CONTEXT_POST',...(await observe())}));
      await open(settingsPath);observed=await observe();
      console.log(JSON.stringify({kind:'GPP_SETUP_CONTEXT_FRESH',...observed}));
      if(observed.bindingTableCount!==1){console.log('GPP23_SETUP_NO_ACTIVE_CONTEXT_AFTER_NATIVE_POST');throw Error('NO_ACTIVE_CONTEXT');}
    }
    assert.equal(observed.bindingTableCount,1);
    console.log('GPP23_NATIVE_PRINT_CONTEXT_PASS form=28');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
