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
    // Reuse form 28, step 18, entry 2236. The test-only GPP ZIP and verified
    // rollback ZIP are downloaded and checked before any host mutation.
    const entryId=2236,stepId=18,fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
    const zipDir=process.env.GPP_TEST_PACKAGE_DIR;
    assert.ok(zipDir);
    const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    const gitBlob=bytes=>crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    const candidate=path.join(zipDir,'gravity-presentation-profiles-0.7.2.zip'),rollback=path.join(zipDir,'gravity-presentation-profiles-0.7.1.zip');
    assert.equal(sha(candidate),'0caa81fdb6136e48c2194fdd19705b9f655c4ed53bfdd1be4a7ac88c232aed06');
    assert.equal(sha(rollback),'db3a4365f43a696a3ca129703ce8872d8475212a4e691f532275cbb534aa34d3');
    const oldBlob='28669598fb3775a368fbf8cdfa0cb3e9a9271fe6',newBlob='c8b8a93e5cbb360b5d7e0abc42d82b60253c62f4';
    const slug='gravity-presentation-profiles/gravity-presentation-profiles.php';
    const reviewPath='wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=28&lid=2236';
    async function product(){
      await open('wp-admin/plugins.php');
      const row=page.locator('tr[data-plugin="'+slug+'"]');
      await row.waitFor({state:'visible'});assert.equal(await row.count(),1);
      const v=(await row.locator('.plugin-version-author-uri').innerText()).match(/\b\d+\.\d+\.\d+\b/)?.[0];
      return {version:v,active:await row.evaluate(e=>e.classList.contains('active')),gfncrActive:await page.locator('tr[data-plugin="gf-native-crop-rotate/gf-native-crop-rotate.php"].active').count()===1};
    }
    async function assetMatches(expected){
      const response=await context.request.get(url('wp-content/plugins/gravity-presentation-profiles/assets/js/srwf-gravity-flow-entry-detail.js'),{maxRedirects:0});
      return response.ok()&&gitBlob(await response.body())===expected;
    }
    async function replace(zip,from,to){
      stage='GPP_NATIVE_UPLOAD_'+to.replaceAll('.','_');
      await open('wp-admin/plugin-install.php?tab=upload');
      const input=page.locator('input[type="file"]#pluginzip');assert.equal(await input.count(),1);
      const form=input.locator('xpath=ancestor::form[1]');
      const action=new URL(await form.evaluate(f=>f.action));assert.equal(action.origin,base.origin);assert.equal(action.searchParams.get('action'),'upload-plugin');
      await input.setInputFiles(zip);
      const submit=form.locator('#install-plugin-submit');assert.equal(await submit.count(),1);
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:60000}),submit.click()]);sameOrigin();
      const table=page.locator('.update-from-upload-comparison');
      await table.waitFor({state:'visible',timeout:30000});
      assert.equal(await table.count(),1);
      const names=await table.innerText();assert.ok(names.includes('Gravity Presentation Profiles')&&names.includes(from)&&names.includes(to));
      const link=page.locator('a.update-from-upload-overwrite');
      assert.equal(await link.count(),1);
      const href=new URL(await link.getAttribute('href'),page.url());assert.equal(href.origin,base.origin);
      assert.equal(href.searchParams.get('action'),'upload-plugin');
      assert.ok(['update-plugin','downgrade-plugin'].includes(href.searchParams.get('overwrite'))&&href.searchParams.has('_wpnonce'));
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:60000}),link.click()]);sameOrigin();
      const state=await product();
      console.log(JSON.stringify({kind:'GPP_NATIVE_REPLACEMENT_READBACK',expected:to,...state}));
      assert.equal(state.version,to);assert.ok(state.active&&state.gfncrActive);
    }
    // Only the outstanding Reject on a previously verified synthetic entry.
    // Restore is a separate always() workflow step, even if this process fails.
    stage='REJECT_BASELINE_PRECONDITION';
    const before=await product();assert.equal(before.version,'0.7.1');assert.ok(before.active&&before.gfncrActive&&await assetMatches(oldBlob));
    stage='REJECT_FIXTURE_PRECONDITION';
    const steps=await rest('GET','/gf/v2/forms/28/workflow/steps');
    assert.ok(Array.isArray(steps)&&steps.every(x=>['workflow_start','approval','workflow_complete'].includes(x.type)));
    const approvals=steps.filter(x=>x.type==='approval');assert.equal(approvals.length,1);
    const step=approvals[0];assert.equal(num(step.id),18);assert.equal(step.name,stepName);assert.equal(step.is_active,true);
    assert.deepEqual(step.assignees.map(x=>x.key),['user_id|'+ownerId]);
    assert.ok(Object.entries(step.settings||{}).filter(([k])=>/notification.*enabled/i.test(k)).every(([,v])=>disabled(v)));
    const records=await rest('GET','/gf/v2/forms/28/entries?paging[page_size]=100');
    const markers=Array.from({length:26},(_,i)=>'GPP23-SYN-'+String(i+1).padStart(3,'0'));
    assert.equal(Number(records.total_count),26);assert.equal(records.entries.length,26);
    assert.ok(records.entries.every(x=>Number(x.form_id)===28&&markers.includes(x['3'])));
    assert.equal(new Set(records.entries.map(x=>x['3'])).size,26);
    const chosen=records.entries.find(x=>x['3']==='GPP23-SYN-026');assert.ok(chosen);
    const id=num(chosen.id);
    const state=await rest('GET','/gf/v2/entries/'+id+'/workflow/status');
    assert.equal(state.final_status,'pending');assert.equal(num(state.current_step?.id),18);
    stage='REJECT_CANDIDATE_INSTALL';await replace(candidate,'0.7.1','0.7.2');assert.ok(await assetMatches(newBlob));
    stage='REJECT_NATIVE_SURFACE';
    await page.bringToFront();
    await open('wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=28&lid='+id);
    const dossier=page.locator('.gpp-entry-dossier[data-gpp-entry-detail="ready"][data-gpp-review-mode="read-only"]');
    assert.equal(await dossier.count(),1);
    await page.waitForFunction(()=>!document.hidden&&document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]')?.dataset.gppReviewActionBusyBound==='1',null,{timeout:15000});
    const button=page.locator('.gravityflow-action-buttons button[type="submit"][value="rejected"]').filter({visible:true});assert.equal(await button.count(),1);
    const events=[],posts=[],dialogs=[];
    const onMessage=m=>{const t=m.text();if(t.startsWith('GPP23_REJECT_WITNESS '))try{events.push(JSON.parse(t.slice('GPP23_REJECT_WITNESS '.length)))}catch{}};
    const onRequest=q=>{if(q.method()==='POST'&&q.isNavigationRequest()&&new URL(q.url()).origin===base.origin)posts.push(true)};
    const onDialog=async d=>{dialogs.push(d.type());if(dialogs.length===1&&d.type()==='confirm')await d.accept();else await d.dismiss();};
    page.on('console',onMessage);page.on('request',onRequest);page.on('dialog',onDialog);
    try{
      await page.evaluate(()=>{const d=document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]'),r=d.closest('form').querySelector('.gravityflow-action-buttons');let entered=false;new MutationObserver(()=>{if(entered||r.dataset.gppReviewActionBusy!=='1')return;entered=true;const f=r.querySelector('.gpp-review-action-busy-feedback');console.log('GPP23_REJECT_WITNESS '+JSON.stringify({busy:r.getAttribute('aria-busy')==='true',visible:!f.hidden,controls:[...r.querySelectorAll('button[type="submit"]')].every(b=>b.getAttribute('aria-disabled')==='true'&&!b.disabled)}));}).observe(r,{attributes:true,attributeFilter:['data-gpp-review-action-busy']});});
      stage='REJECT_KEYBOARD_ACTIVATION';await button.focus();assert.ok(await button.evaluate(b=>document.activeElement===b));
      // Consume both promises immediately, including a failed keyboard action.
      const [navigation,key]=await Promise.allSettled([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.keyboard.press('Enter')]);
      stage='REJECT_HOST_STATE_READBACK';
      const final=await rest('GET','/gf/v2/entries/'+id+'/workflow/status');
      console.log(JSON.stringify({kind:'GPP23_REJECT_OBSERVATION',id,finalStatus:final.final_status,step:final.current_step?.id??null,posts:posts.length,dialogs,events,navigation:navigation.status,key:key.status}));
      assert.equal(final.final_status,'rejected');assert.ok(!final.current_step);
      assert.equal(navigation.status,'fulfilled');assert.equal(key.status,'fulfilled');
      assert.equal(posts.length,1);assert.deepEqual(events,[{busy:true,visible:true,controls:true}]);
      console.log('GPP23_AUTHENTIC_KEYBOARD_REJECT_PASS');
    }finally{page.off('console',onMessage);page.off('request',onRequest);page.off('dialog',onDialog);}
  } catch { throw Error('GPP23_REJECT_FAILED stage='+stage); }
  finally { await browser.close(); }
}
main().catch(e=>{console.error(/^GPP23_REJECT_FAILED stage=[A-Z_]+$/.test(e.message)?e.message:'GPP23_REJECT_FAILED setup');process.exitCode=1;});
