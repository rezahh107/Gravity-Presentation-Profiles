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
    const results={flow:false,print:false,mapping:false};
    const safeFailure=()=>console.log('GPP23_SCOPED_STAGE_INCOMPLETE stage='+stage);
    // The documented Flow steps GET is a distinct, narrower native route from the
    // generic feeds GET which failed. Only create a feed after independent empty-state readback.
    let nativeWriteAttempted=false;
    try{
      stage='FLOW_SPECIFIC_STEPS_BEFORE';
      let steps=await rest('GET','/gf/v2/forms/'+formId+'/workflow/steps');
      assert.ok(Array.isArray(steps));assert.ok(steps.every(x=>['workflow_start','approval','workflow_complete'].includes(x.type)));
      const existing=steps.filter(x=>x.type==='approval');
      assert.ok(existing.length<=1);
      if(!existing.length){
        stage='NATIVE_FORM_SCOPED_FEED_CREATE';
        const meta={step_name:stepName,step_type:'approval',description:'Synthetic review only',type:'select',assignees:['user_id|'+ownerId],assignee_policy:'all',display_fields_mode:'all_fields',confirmation_prompt:'0',scheduled:'0',feed_condition_conditional_logic:'0',assignee_notification_enabled:'0',approval_notification_enabled:'0',rejection_notification_enabled:'0',revert_notification_enabled:'0'};
        nativeWriteAttempted=true;
        const feed=await rest('POST','/gf/v2/forms/'+formId+'/feeds',{addon_slug:'gravityflow',meta});
        assert.equal(num(feed.form_id),formId);console.log('GPP23_NATIVE_APPROVAL_FEED_CREATED id='+num(feed.id));
        stage='FLOW_SPECIFIC_STEPS_AFTER';
        steps=await rest('GET','/gf/v2/forms/'+formId+'/workflow/steps');
      }
      const approvals=steps.filter(x=>x.type==='approval');assert.equal(approvals.length,1);
      const step=approvals[0];assert.equal(step.name,stepName);assert.equal(step.is_active,true);
      assert.deepEqual(step.assignees.map(x=>x.key),['user_id|'+ownerId]);
      assert.ok(Object.entries(step.settings||{}).filter(([k])=>/notification.*enabled/i.test(k)).every(([,v])=>disabled(v)));
      results.flow=true;console.log('GPP23_NATIVE_APPROVAL_CONFIGURATION_PASS form=28 step='+num(step.id));
    }catch{safeFailure();}
    // Native Workflow UI is independent of the failing general-purpose Feed REST endpoint.
    if(!results.flow&&!nativeWriteAttempted)try{
      stage='NATIVE_WORKFLOW_LIST';
      const flowPath='wp-admin/admin.php?page=gf_edit_forms&view=settings&subview=gravityflow&id='+formId;
      await open(flowPath);
      assert.equal(new URL(page.url()).searchParams.get('id'),String(formId));
      assert.equal(new URL(page.url()).searchParams.get('subview'),'gravityflow');
      const observed=await page.evaluate(({formId,stepName})=>{
        const links=[...document.querySelectorAll('a[href]')].map(a=>{try{const u=new URL(a.href);return{same:u.origin===location.origin,subview:u.searchParams.get('subview'),id:u.searchParams.get('id'),fid:u.searchParams.get('fid'),isTarget:a.textContent.trim()===stepName}}catch{return{}}});
        return {newStepLinks:links.filter(x=>x.same&&x.subview==='gravityflow'&&x.id===String(formId)&&x.fid==='0').length,existingStep:links.filter(x=>x.same&&x.subview==='gravityflow'&&x.id===String(formId)&&x.isTarget).length,tableCount:document.querySelectorAll('table').length};
      },{formId,stepName});
      console.log(JSON.stringify({kind:'NATIVE_FLOW_LIST_OBSERVATION',...observed}));
      if(observed.existingStep===0){
        assert.ok(observed.newStepLinks>=1);
        stage='NATIVE_WORKFLOW_STEP_EDITOR';
        await open(flowPath+'&fid=0');
        const stepType=page.locator('select[name$="step_type"]');
        const stepNameField=page.locator('input[name$="step_name"]');
        assert.equal(await stepType.count(),1);assert.equal(await stepNameField.count(),1);
        assert.equal(await stepType.locator('option[value="approval"]').count(),1);
        await stepNameField.fill(stepName);
        await stepType.selectOption('approval');
        await page.waitForLoadState('domcontentloaded');
        const selectors=await page.evaluate(actor=>{
          const selects=[...document.querySelectorAll('select')].filter(s=>!s.disabled);
          return {approvalSelected:selects.some(s=>s.name.endsWith('step_type')&&s.value==='approval'),
            directAssigneeSelects:selects.filter(s=>/assignees/i.test(s.name)&&[...s.options].some(o=>o.value==='user_id|'+actor)).map(s=>({name:s.name,multiple:s.multiple,visible:!!s.getClientRects().length})),
            relevantControls:[...document.querySelectorAll('input,select,button')].filter(x=>/assignee|notification.*enabled|step_type|step_name/i.test(x.name||x.id||'')).map(x=>({name:x.name||'',id:x.id||'',type:x.type||x.tagName,visible:!!x.getClientRects().length})).slice(0,40)};
        },ownerId);
        console.log(JSON.stringify({kind:'NATIVE_FLOW_EDITOR_OBSERVATION',...selectors}));
        // Only submit if the direct native selection mechanism and notification controls are unambiguous.
        assert.ok(selectors.approvalSelected);
        const candidates=selectors.directAssigneeSelects.filter(s=>s.visible);
        assert.equal(candidates.length,1);
        const assignees=page.locator('select[name='+JSON.stringify(candidates[0].name)+']');
        await assignees.selectOption(candidates[0].multiple?['user_id|'+ownerId]:'user_id|'+ownerId);
        const selected=await assignees.evaluate(s=>[...s.selectedOptions].map(o=>o.value));assert.deepEqual(selected,['user_id|'+ownerId]);
        const editor=stepNameField.locator('xpath=ancestor::form[1]');
        assert.equal(await editor.count(),1);
        const notificationFlags=editor.locator('input[type="checkbox"][name*="notification"][name*="enabled"]');
        for(const box of await notificationFlags.all())if(await box.isChecked())await box.uncheck();
        assert.equal(await editor.locator('input[type="checkbox"][name*="notification"][name*="enabled"]:checked').count(),0);
        const submit=editor.locator('input[type="submit"].button-primary,button[type="submit"].button-primary').filter({visible:true});
        assert.equal(await submit.count(),1);
        stage='NATIVE_WORKFLOW_STEP_SAVE';
        await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),submit.click()]);
        console.log('GPP23_NATIVE_APPROVAL_SAVE_RESPONSE_OBSERVED');
      }else assert.equal(observed.existingStep,1);
      stage='NATIVE_WORKFLOW_STEP_READBACK';
      const steps=await rest('GET','/gf/v2/forms/'+formId+'/workflow/steps');
      assert.ok(Array.isArray(steps));
      const approvals=steps.filter(x=>x.type==='approval');
      assert.equal(approvals.length,1);const approval=approvals[0];
      assert.equal(approval.name,stepName);assert.equal(approval.is_active,true);
      assert.deepEqual(approval.assignees.map(x=>x.key),['user_id|'+ownerId]);
      assert.ok(steps.every(x=>['workflow_start','approval','workflow_complete'].includes(x.type)));
      assert.ok(Object.entries(approval.settings||{}).filter(([k])=>/notification.*enabled/i.test(k)).every(([,v])=>disabled(v)));
      results.flow=true;console.log('GPP23_NATIVE_APPROVAL_CONFIGURATION_PASS form=28 step='+num(approval.id));
    }catch{safeFailure();}
    if(results.flow)try{
      stage='NATIVE_OWNED_ENTRY_DISCOVERY';
      const getEntries=async()=>{const r=await rest('GET','/gf/v2/forms/'+formId+'/entries');assert.ok(Array.isArray(r.entries));assert.ok(r.entries.every(x=>num(x.form_id)===formId&&x['3']==='GPP23-SYN-001'));return r.entries};
      let list=await getEntries();assert.ok(list.length<=1);
      if(!list.length){stage='NATIVE_SYNTHETIC_SUBMISSION';const r=await rest('POST','/gf/v2/forms/'+formId+'/submissions',{input_1:'GPP23 Synthetic',input_3:'GPP23-SYN-001',input_4:'Approval',input_5:'Synthetic grade',input_6:'Synthetic school'});assert.equal(r.is_valid,true);console.log('GPP23_NATIVE_SUBMISSION_VALID');stage='NATIVE_OWNED_ENTRY_READBACK';list=await getEntries()}
      assert.equal(list.length,1);const id=num(list[0].id);
      const item=await rest('GET','/gf/v2/entries/'+id);assert.equal(num(item.form_id),formId);assert.equal(item['3'],'GPP23-SYN-001');
      console.log('GPP23_NATIVE_ENTRY_PERSISTED_PASS form=28 entry='+id);
      stage='NATIVE_OWNED_ENTRY_WORKFLOW_STATE';
      const state=await rest('GET','/gf/v2/entries/'+id+'/workflow/status');
      console.log(JSON.stringify({kind:'NATIVE_PENDING_WORKFLOW_OBSERVATION',formId,entryId:id,
        status:String(state.status??state.workflow_status??state.workflow_final_status??'').match(/^[a-z_-]{1,32}$/i)?.[0]??'UNRECOGNIZED',
        step:Number(state.current_step?.id??state.step?.id??state.step_id??state.current_step_id??0),
        topLevelKeys:Object.keys(state).filter(k=>/^[a-z_]{1,40}$/i.test(k)).slice(0,20)}));
    }catch{safeFailure();}
    // Independently prepare the synthetic form using the native, admitted GPP settings and row controls.
    // These are form-scoped actions; do not reset global profile or other form settings.
    try{
      const {bindingRow,findRowMappingAction,submitRowMappingAction}=await import('./gpp18-connected-admin-browser.mjs');
      const settingsPath='wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
      stage='GPP_NATIVE_SETTINGS';
      await open(settingsPath);
      assert.equal(new URL(page.url()).searchParams.get('subview'),'gravity-presentation-profiles');
      const observeBinding=async()=>await page.evaluate(t=>{
        const headings=[...document.querySelectorAll('h4')].filter(x=>x.textContent.trim()===t);
        const bindingTables=headings.map(h=>h.nextElementSibling?.nextElementSibling).filter(x=>x?.matches('table[data-gpp-binding-management]'));
        const r=document.querySelector('[data-gpp-operations-readiness="configuration"]');
        const sel=document.querySelector('select[name$="operations_setup_action"],select[id$="operations_setup_action"]');
        const field=sel?.closest('.gform-settings-field')||sel?.parentElement;
        return {targetHeadings:headings.length,targetBindingTables:bindingTables.length,targetSlots:bindingTables.flatMap(x=>[...x.querySelectorAll('tr[data-gpp-semantic-slot]')].map(y=>y.dataset.gppSemanticSlot)),
          readinessPresent:!!r,readinessCodes:r?[...r.querySelectorAll('code')].map(x=>x.textContent.trim()).filter(x=>/^[a-z0-9_ :.-]{1,80}$/i.test(x)).slice(0,12):[],
          printSetupSelected:sel?.value==='form:28',printSetupError:!!field?.querySelector('[aria-invalid="true"],.gform-settings-field__error,.validation_message,.gfield_error'),
          errorCount:document.querySelectorAll('.gform-settings-field__error,.validation_message,[aria-invalid="true"]').length};
      },title);
      const initialBinding=await observeBinding();
      console.log(JSON.stringify({kind:'GPP23_SCOPED_BINDING_BEFORE',...initialBinding}));
      const headings=page.locator('h4',{hasText:title});

      if(initialBinding.targetBindingTables===0){
        stage='GPP_PRINT_SETUP_SYNTHETIC_FORM';
        const selector=page.locator('select[name$="operations_setup_action"],select[id$="operations_setup_action"]');
        assert.equal(await selector.count(),1);
        const option=selector.locator('option[value="form:28"]');
        assert.equal(await option.count(),1);assert.ok((await option.innerText()).includes(title));
        const settingsForm=selector.locator('xpath=ancestor::form[1]');
        assert.equal(await settingsForm.count(),1);
        const other=await settingsForm.locator('select[name$="_setup_action"]').evaluateAll(nodes=>nodes.every(x=>x.value===''));
        assert.ok(other);
        await selector.selectOption('form:28');
        const submit=settingsForm.locator('input[type="submit"].button-primary,button[type="submit"].button-primary').filter({visible:true});
        assert.equal(await submit.count(),1);
        await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),submit.click()]);
      }
      stage='GPP_PRINT_SETUP_READBACK';
      console.log(JSON.stringify({kind:'GPP23_SCOPED_BINDING_AFTER_POST',...(await observeBinding())}));
      await open(settingsPath);
      console.log(JSON.stringify({kind:'GPP23_SCOPED_BINDING_FRESH_READBACK',...(await observeBinding())}));
      await bindingRow(page,title,'student.national_id');
      results.print=true;console.log('GPP23_PRINT_BINDING_CONTEXT_VISIBLE form=28');
      const slots=[['student.photo','Student Photo'],['student.first_name','Student First Name'],['student.last_name','Student Last Name'],['student.national_id','Synthetic National ID'],['education.grade_group','Grade / Group'],['school.name','School']];
      for(const [slot,label]of slots){
        stage='GPP_MAPPING_'+slot.replaceAll('.','_').toUpperCase();
        const row=await bindingRow(page,title,slot);
        const select=row.locator('select[name^="gpp_binding_row["]').first();
        assert.equal(await select.count(),1);
        const currentLabel=await select.evaluate(s=>s.selectedOptions[0]?.textContent||'');
        if(!currentLabel.includes(label)){
          const action=await findRowMappingAction(page,title,slot,[label]);assert.ok(action);
          await submitRowMappingAction(page,title,slot,action);
        }
        const readback=await bindingRow(page,title,slot);
        const selectedLabel=await readback.locator('select[name^="gpp_binding_row["]').first().evaluate(s=>s.selectedOptions[0]?.textContent||'');
        assert.ok(selectedLabel.includes(label));
        console.log('GPP23_SYNTHETIC_MAPPING_PASS slot='+slot);
      }
      results.mapping=true;
    }catch{safeFailure();}
    console.log(JSON.stringify({kind:'GPP23_NATIVE_SETUP_RESULT',formId,...results,productCandidateNotInstalled:true}));
    if(!Object.values(results).every(Boolean))throw Error('SCOPED_SETUP_INCOMPLETE');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
