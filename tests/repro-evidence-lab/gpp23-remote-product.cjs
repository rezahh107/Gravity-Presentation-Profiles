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
    stage='EXISTING_FIXTURE_PENDING';
    const before=await rest('GET','/gf/v2/entries/'+entryId+'/workflow/status');
    assert.equal(before.final_status,'pending');assert.equal(num(before.current_step?.id),stepId);
    stage='BASELINE_GPP_IDENTITY';
    const baseProduct=await product();assert.equal(baseProduct.version,'0.7.1');assert.ok(baseProduct.active&&baseProduct.gfncrActive);
    assert.ok(await assetMatches(oldBlob));
    stage='BASELINE_REVIEW_ADMISSION';
    await open(reviewPath);
    assert.equal(await page.locator('.gpp-entry-dossier[data-gpp-entry-detail="ready"][data-gpp-review-mode="read-only"]').count(),1);
    // Create only exact synthetic pages for form 28, using native WP REST.
    async function ownedPage(slug,title,content){
      stage='SCOPED_PAGE_DISCOVERY';
      let found=await rest('GET','/wp/v2/pages?context=edit&slug='+slug+'&per_page=5');
      assert.ok(Array.isArray(found)&&found.length<=1);
      if(!found.length){stage='SCOPED_PAGE_CREATE';const p=await rest('POST','/wp/v2/pages',{slug,title,content,status:'publish'});found=[await rest('GET','/wp/v2/pages/'+num(p.id)+'?context=edit')];}
      const p=found[0];assert.equal(p.slug,slug);assert.equal(p.title.raw,title);assert.equal(p.content.raw,content);assert.equal(p.status,'publish');assert.equal(new URL(p.link).origin,base.origin);
      return {id:num(p.id),link:p.link};
    }
    const native=await ownedPage('gpp23-pr202-native-28','GPP23 PR202 synthetic native 28','[gravityflow page="inbox" form="28"]');
    const custom=await ownedPage('gpp23-pr202-inbox2-28','GPP23 PR202 synthetic Inbox2 28','[gpp_inbox_2 form="28" native_page="'+native.id+'"]');
    console.log(JSON.stringify({kind:'GPP23_OWNED_PAGES',native:native.id,inbox2:custom.id}));
    const normalize=s=>s.replace(/\s+/g,' ').trim();
    async function nativeRow(){
      const r=await page.goto(native.link,{waitUntil:'domcontentloaded',timeout:30000});sameOrigin();assert.ok(r?.ok());
      const row=page.locator('[data-js="gflow-inbox"] .ag-center-cols-container .ag-row[row-id="2236"]');
      await row.waitFor({state:'visible',timeout:30000});assert.equal(await row.count(),1);
      const cells=await row.evaluate(r=>Object.fromEntries([...r.querySelectorAll('.ag-cell[col-id]')].map(c=>[c.getAttribute('col-id'),c.textContent.replace(/\s+/g,' ').trim()])));
      assert.ok(cells['1']&&cells['3']&&cells['6']);assert.equal(cells['3'],'GPP23-SYN-001');
      const link=row.locator('.gflow-inbox__entry-cell-link');assert.equal(await link.count(),1);
      const u=new URL(await link.getAttribute('href'),page.url());assert.equal(u.origin,base.origin);
      assert.equal(u.searchParams.get('id'),'28');assert.equal(u.searchParams.get('lid'),'2236');
      return {name:cells['1'],nid:cells['3'],school:cells['6'],ids:[2236]};
    }
    let baselineNative=null;
    try{stage='BASELINE_NATIVE_LIST';baselineNative=await nativeRow();console.log('GPP23_NATIVE_INBOX_BASELINE_PASS entry=2236');}
    catch{console.log('GPP23_NATIVE_INBOX_BASELINE_INCOMPLETE stage='+stage);}
    const results={inbox:false,approval:false,rollback:false};
    let installAttempted=false;
    try{
      installAttempted=true;
      await replace(candidate,'0.7.1','0.7.2');
      stage='CANDIDATE_RUNTIME_IDENTITY';
      assert.ok(await assetMatches(newBlob));
      // Read the exact installed PHP through the native editor; do not edit.
      await open('wp-admin/plugin-editor.php?plugin='+encodeURIComponent(slug)+'&file='+encodeURIComponent('gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php'));
      const editor=page.locator('textarea#newcontent');assert.equal(await editor.count(),1);
      const identity=await page.locator('input[name="file"]').evaluateAll(x=>x.map(n=>n.value));
      assert.deepEqual(identity,['gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php']);
      assert.equal(gitBlob(Buffer.from(await editor.inputValue(),'utf8')),'17a394da20bb41d16dcfbc243337a14d28b393f4');
      console.log('GPP23_EXACT_CANDIDATE_RUNTIME_BYTES_PASS');
      try{
        stage='CANDIDATE_NATIVE_INBOX_WITNESS';
        const expected=await nativeRow();
        if(baselineNative)assert.deepEqual(expected,baselineNative);
        stage='CANDIDATE_INBOX2_CONSUMER';
        const r=await page.goto(custom.link,{waitUntil:'domcontentloaded',timeout:30000});sameOrigin();assert.ok(r?.ok());
        const root=page.locator('[data-ciq2-root][data-ciq2-form="28"]');await root.waitFor({state:'visible',timeout:30000});
        await page.waitForFunction(()=>document.querySelector('[data-ciq2-root][data-ciq2-form="28"]')?.dataset.ciq2State==='current',null,{timeout:30000});
        const cards=root.locator('[data-ciq2-entry]');assert.equal(await cards.count(),1);
        assert.equal(await cards.first().getAttribute('data-ciq2-entry'),'2236');
        const text=async s=>normalize(await cards.first().locator(s).innerText());
        assert.deepEqual({name:await text('[data-ciq2-name]'),nid:await text('[data-ciq2-national-id]'),school:await text('[data-ciq2-school-grade]')},{name:expected.name,nid:expected.nid,school:expected.school});
        const link=new URL(await cards.first().locator('[data-ciq2-detail]').getAttribute('href'),page.url());
        assert.equal(link.origin,base.origin);assert.equal(link.searchParams.get('id'),'28');assert.equal(link.searchParams.get('lid'),'2236');
        console.log('GPP23_INBOX2_EXACT_NATIVE_CELL_PARITY_PASS entry=2236 cells=3');
        const anon=await browser.newContext({serviceWorkers:'block'});await anon.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
        try{const p=await anon.newPage();await p.goto(custom.link,{waitUntil:'domcontentloaded',timeout:30000});assert.equal(await p.locator('[data-ciq2-entry]').count(),0);assert.equal(await p.getByText('GPP23-SYN-001',{exact:true}).count(),0);console.log('GPP23_INBOX2_ANONYMOUS_DENIAL_PASS');}finally{await anon.close();}
        results.inbox=true;
      }catch{console.log('GPP23_INBOX2_INCOMPLETE stage='+stage);}
      try{
        stage='CANDIDATE_APPROVAL_SURFACE';
        await open(reviewPath);
        const dossier=page.locator('.gpp-entry-dossier[data-gpp-entry-detail="ready"][data-gpp-review-mode="read-only"]');
        assert.equal(await dossier.count(),1);
        await page.waitForFunction(()=>document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]')?.dataset.gppReviewActionBusyBound==='1',null,{timeout:15000});
        const idle=()=>page.evaluate(()=>{const d=document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]'),r=d?.closest('form')?.querySelector('.gravityflow-action-buttons');return {busy:r?.dataset.gppReviewActionBusy??null,aria:r?.getAttribute('aria-busy')??null,hidden:r?.querySelector('.gpp-review-action-busy-feedback')?.hidden===true}});
        assert.deepEqual(await idle(),{busy:null,aria:null,hidden:true});
        await page.evaluate(()=>new FormData(document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]').closest('form')));
        assert.deepEqual(await idle(),{busy:null,aria:null,hidden:true});
        console.log('GPP23_APPROVAL_SERIALIZATION_DOES_NOT_MARK_BUSY_PASS');
        const events=[],listener=m=>{const t=m.text();if(t.startsWith('GPP23_BUSY_WITNESS '))try{events.push(JSON.parse(t.slice('GPP23_BUSY_WITNESS '.length)))}catch{}};
        page.on('console',listener);
        await page.evaluate(()=>{
          const form=document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]').closest('form'),region=form.querySelector('.gravityflow-action-buttons');
          let entered=false;
          new MutationObserver(()=>{
            if(entered||region.dataset.gppReviewActionBusy!=='1')return;entered=true;
            const feedback=region.querySelector('.gpp-review-action-busy-feedback'),buttons=[...region.querySelectorAll('button[type="submit"]')];
            let duplicateClicks=0;const b=buttons.find(x=>x.value==='approved');b.addEventListener('click',()=>duplicateClicks++);
            b.click();b.click();
            console.log('GPP23_BUSY_WITNESS '+JSON.stringify({aria:region.getAttribute('aria-busy'),feedbackVisible:!feedback.hidden,role:feedback.getAttribute('role'),live:feedback.getAttribute('aria-live'),buttons:buttons.length,allAriaDisabled:buttons.every(x=>x.getAttribute('aria-disabled')==='true'&&!x.disabled),duplicateClicks}));
          }).observe(region,{attributes:true,attributeFilter:['data-gpp-review-action-busy']});
        });
        const posts=[],onRequest=req=>{if(req.method()==='POST'&&req.isNavigationRequest()&&new URL(req.url()).origin===base.origin)posts.push(true)};
        const onDialog=async d=>{if(d.type()==='confirm')await d.accept();else await d.dismiss();};
        page.on('request',onRequest);page.on('dialog',onDialog);
        stage='CANDIDATE_NATIVE_APPROVAL_SUBMIT';
        const button=page.locator('.gravityflow-action-buttons button[type="submit"][value="approved"]').filter({visible:true});
        assert.equal(await button.count(),1);
        try{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),button.click()]);}
        finally{page.off('request',onRequest);page.off('dialog',onDialog);page.off('console',listener);}
        stage='CANDIDATE_APPROVAL_STATE_READBACK';
        const final=await rest('GET','/gf/v2/entries/'+entryId+'/workflow/status');
        console.log(JSON.stringify({kind:'GPP23_APPROVAL_REAL_OBSERVATION',posts:posts.length,busyEvents:events,finalStatus:String(final.final_status??'').match(/^[a-z_-]{1,32}$/i)?.[0]??'UNRECOGNIZED'}));
        assert.equal(final.final_status,'approved');assert.equal(posts.length,1);assert.equal(events.length,1);
        assert.ok(events[0].aria==='true'&&events[0].feedbackVisible&&events[0].role==='status'&&events[0].live==='polite'&&events[0].allAriaDisabled&&events[0].duplicateClicks===0);
        results.approval=true;console.log('GPP23_NATIVE_APPROVAL_ACTUAL_POST_AND_STATE_PASS entry=2236');
      }catch{console.log('GPP23_APPROVAL_INCOMPLETE stage='+stage);}
    }finally{
      if(installAttempted){
        stage='RESTORE_BASELINE';
        const p=await product();
        if(p.version==='0.7.2')await replace(rollback,'0.7.2','0.7.1');
        else assert.equal(p.version,'0.7.1');
        const restored=await product();assert.equal(restored.version,'0.7.1');assert.ok(restored.active&&restored.gfncrActive&&await assetMatches(oldBlob));
        results.rollback=true;console.log('GPP23_BASELINE_RESTORED_PASS');
      }
    }
    console.log(JSON.stringify({kind:'GPP23_SCOPED_PRODUCT_QUALIFICATION',...results}));
    if(!Object.values(results).every(Boolean))throw Error('PRODUCT_QUALIFICATION_INCOMPLETE');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
