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
    // Known fixture from run 49771550906, not recreated. Test actual native Save
    // submitter, rather than a generic button within the form.
    stage='GPP_SETTINGS_NATIVE_SAVE_CONTRACT';
    const settingsPath='wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
    await open(settingsPath);
    assert.equal(new URL(page.url()).searchParams.get('subview'),'gravity-presentation-profiles');
    const exactContext=()=>page.locator('h4').filter({hasText:new RegExp('^'+title+'$')});
    const selector=page.locator('select[name$="operations_setup_action"]');
    assert.equal(await selector.count(),1);
    const option=selector.locator('option[value="form:28"]');
    assert.equal(await option.count(),1);assert.ok((await option.innerText()).includes(title));
    const nativeSave=page.locator('button#gform-settings-save[name="gform-settings-save"][type="submit"]');
    const nativeCount=await nativeSave.count();
    const observed=await selector.evaluate(e=>({formId:e.form?.id,method:e.form?.method,innerPrimary:[...e.form.querySelectorAll('input[type="submit"].button-primary,button[type="submit"].button-primary')].map(b=>({name:b.name,id:b.id})),saveMarkerHidden:[...e.form.elements].some(x=>x.type==='hidden'&&x.name==='gform-settings-save')}));
    console.log(JSON.stringify({kind:'GPP_NATIVE_SAVE_DISCRIMINATOR',nativeCount,...observed}));
    assert.equal(nativeCount,1);assert.equal(observed.method,'post');
    assert.ok(await nativeSave.isVisible());
    const saveFacts=await nativeSave.evaluate(b=>({name:b.name,value:b.value,formId:b.form?.id,insideForm:b.closest('form')===b.form,action:b.formAction||b.form?.action}));
    assert.equal(saveFacts.name,'gform-settings-save');assert.equal(saveFacts.value,'save');assert.equal(saveFacts.formId,observed.formId);
    console.log(JSON.stringify({kind:'GPP_NATIVE_SAVE_SUBMITTER',name:saveFacts.name,value:saveFacts.value,insideForm:saveFacts.insideForm,formMatch:true}));
    function postedField(req,key){
      const data=req.postData()||'',type=req.headers()['content-type']||'';
      if(!type.includes('multipart/form-data'))return new URLSearchParams(data).get(key);
      const boundary=type.match(/boundary=(?:"([^"]+)"|([^;\s]+))/);
      if(!boundary)return null;
      const parts=data.split('--'+(boundary[1]||boundary[2]));
      const values=[];
      for(const part of parts){
        const split=part.indexOf('\r\n\r\n');if(split<0)continue;
        const header=part.slice(0,split),name=header.match(/(?:^|;)\s*name="([^"]+)"/m);
        if(name?.[1]===key)values.push(part.slice(split+4).replace(/\r\n$/,''));
      }
      return values.length===1?values[0]:null;
    }
    async function saveAction(select,stageName){
      stage=stageName;
      const field=await select.evaluate(e=>({name:e.name,formId:e.form?.id,action:e.form?.action}));
      assert.equal(field.formId,observed.formId);assert.equal(new URL(field.action).origin,base.origin);
      const others=await page.locator('select[name$="_setup_action"],select[name$="binding_management_action"]').evaluateAll((nodes,name)=>nodes.filter(x=>x.name!==name).every(x=>x.value===''),field.name);
      assert.ok(others);
      await select.selectOption('form:28');
      const posts=[],listener=req=>{if(req.method()!=='POST'||!req.isNavigationRequest()||new URL(req.url()).origin!==base.origin)return;posts.push({action:postedField(req,field.name)==='form:28',nativeSave:postedField(req,'gform-settings-save')==='save',noncePresent:!!postedField(req,'gform_settings_save_nonce')})};
      page.on('request',listener);
      try{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),nativeSave.click()]);}finally{page.off('request',listener);}
      console.log(JSON.stringify({kind:'GPP_NATIVE_SAVE_POST',stage,posts}));
      assert.deepEqual(posts,[{action:true,nativeSave:true,noncePresent:true}]);
    }
    console.log(JSON.stringify({kind:'GPP23_NATIVE_PRINT_CONTEXT_BEFORE',count:await exactContext().count()}));
    if(await exactContext().count()===0){
      await saveAction(selector,'GPP_NATIVE_PRINT_SETUP');
      await open(settingsPath);
    }
    stage='GPP_PRINT_CONTEXT_READBACK';
    console.log(JSON.stringify({kind:'GPP23_NATIVE_PRINT_CONTEXT_AFTER',count:await exactContext().count()}));
    assert.equal(await exactContext().count(),1);
    const {bindingRow,findRowMappingAction}=await import('./gpp18-connected-admin-browser.mjs');
    await bindingRow(page,title,'student.national_id');
    console.log('GPP23_NATIVE_PRINT_CONTEXT_PASS form=28');
    // Reuse product-owned existing per-row controls. Stop rather than invent a
    // POST if the actual native row action lacks the required save marker.
    const slots=[['student.photo','Student Photo'],['student.first_name','Student First Name'],['student.last_name','Student Last Name'],['student.national_id','Synthetic National ID'],['education.grade_group','Grade / Group'],['school.name','School']];
    for(const [slot,label]of slots){
      stage='GPP_NATIVE_ROW_'+slot.replaceAll('.','_').toUpperCase();
      const row=await bindingRow(page,title,slot);
      const sel=row.locator('select[name^="gpp_binding_row["]');
      assert.equal(await sel.count(),1);
      const current=await sel.evaluate(s=>s.selectedOptions[0]?.textContent||'');
      if(!current.includes(label)){
        const action=await findRowMappingAction(page,title,slot,[label]);assert.ok(action);
        const apply=row.locator('button[name="gpp_binding_row_action"]');
        assert.equal(await apply.count(),1);assert.equal(await apply.getAttribute('value'),action.token);
        await sel.selectOption(action.value);
        const posts=[],listener=req=>{if(req.method()!=='POST'||!req.isNavigationRequest()||new URL(req.url()).origin!==base.origin)return;posts.push({rowAction:postedField(req,'gpp_binding_row_action')===action.token,nativeSave:!!postedField(req,'gform-settings-save'),noncePresent:!!postedField(req,'gform_settings_save_nonce')})};
        page.on('request',listener);
        try{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),apply.click()]);}finally{page.off('request',listener);}
        console.log(JSON.stringify({kind:'GPP_NATIVE_ROW_POST',slot,posts}));
        await open(settingsPath);
      }
      const rb=await bindingRow(page,title,slot);
      const labelAfter=await rb.locator('select[name^="gpp_binding_row["]').evaluate(s=>s.selectedOptions[0]?.textContent||'');
      assert.ok(labelAfter.includes(label));
      console.log('GPP23_SYNTHETIC_MAPPING_PASS slot='+slot);
    }
    stage='GPP_NATIVE_INBOX_SETUP';
    const inbox=page.locator('select[name$="inbox_setup_action"]');assert.equal(await inbox.count(),1);
    await saveAction(inbox,stage);
    const inboxFeedback=page.locator('[data-gpp-inbox-setup-result="completed"]');
    console.log(JSON.stringify({kind:'GPP23_INBOX_SETUP_FEEDBACK',completed:await inboxFeedback.count()===1,exactForm:await inboxFeedback.count()===1&&(await inboxFeedback.innerText()).includes(title)}));
    stage='GPP_NATIVE_ENTRY_DETAIL_SETUP';
    await open(settingsPath);
    const detail=page.locator('select[name$="entry_detail_setup_action"]');assert.equal(await detail.count(),1);
    await saveAction(detail,stage);
    const detailFeedback=page.locator('[data-gpp-entry-detail-setup-result="completed"]');
    console.log(JSON.stringify({kind:'GPP23_DETAIL_SETUP_FEEDBACK',completed:await detailFeedback.count()===1,exactForm:await detailFeedback.count()===1&&(await detailFeedback.innerText()).includes(title)}));
    stage='GPP_BASELINE_REVIEW_ADMISSION';
    await open('wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=28&lid=2236');
    assert.equal(new URL(page.url()).searchParams.get('lid'),'2236');
    const dossier=page.locator('.gpp-entry-dossier[data-gpp-entry-detail="ready"][data-gpp-review-mode="read-only"]');
    console.log(JSON.stringify({kind:'GPP_BASELINE_REVIEW_OBSERVATION',dossier:await dossier.count(),nativeActions:await page.locator('.gravityflow-action-buttons button[type="submit"]').evaluateAll(nodes=>nodes.map(x=>x.value).filter(x=>['approved','rejected','revert'].includes(x)))}));
    assert.equal(await dossier.count(),1);
    console.log('GPP23_NATIVE_BASELINE_ADMISSION_PASS form=28 entry=2236');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
