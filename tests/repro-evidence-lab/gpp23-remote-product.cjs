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
    // Approval is already proven and must not be repeated (run 49774792829).
    // Preserve its approved entry; add one separate pending record only if absent.
    stage='PRESERVED_APPROVAL_STATE';
    const approved=await rest('GET','/gf/v2/entries/2236/workflow/status');
    assert.equal(approved.final_status,'approved');
    stage='INBOX_OWNED_ENTRY_DISCOVERY';
    const list=async()=>{const r=await rest('GET','/gf/v2/forms/28/entries');assert.ok(Array.isArray(r.entries));assert.ok(r.entries.every(x=>Number(x.form_id)===28&&['GPP23-SYN-001','GPP23-SYN-002'].includes(x['3'])));return r.entries.filter(x=>x['3']==='GPP23-SYN-002');};
    let pending=await list();assert.ok(pending.length<=1);
    if(!pending.length){
      stage='INBOX_NATIVE_SYNTHETIC_SUBMISSION';
      const p=await rest('POST','/gf/v2/forms/28/submissions',{input_1:'GPP23 Synthetic',input_3:'GPP23-SYN-002',input_4:'Inbox',input_5:'Synthetic grade',input_6:'Synthetic school'});assert.equal(p.is_valid,true);
      stage='INBOX_OWNED_ENTRY_READBACK';pending=await list();
    }
    assert.equal(pending.length,1);const id=num(pending[0].id);
    const status=await rest('GET','/gf/v2/entries/'+id+'/workflow/status');
    assert.equal(status.final_status,'pending');assert.equal(num(status.current_step?.id),18);
    console.log('GPP23_INBOX_PENDING_FIXTURE_PASS entry='+id);
    const pages=[];
    for(const [pid,slug,content]of [[951,'gpp23-pr202-native-28','[gravityflow page="inbox" form="28"]'],[952,'gpp23-pr202-inbox2-28','[gpp_inbox_2 form="28" native_page="951"]']]){
      stage='EXISTING_SCOPED_PAGE_READBACK';
      const p=await rest('GET','/wp/v2/pages/'+pid+'?context=edit');
      assert.equal(num(p.id),pid);assert.equal(p.slug,slug);assert.equal(p.content.raw,content);assert.equal(p.status,'publish');assert.equal(new URL(p.link).origin,base.origin);pages.push({id:pid,link:p.link});
    }
    const [native,custom]=pages;
    const baseline=await product();assert.equal(baseline.version,'0.7.1');assert.ok(baseline.active&&baseline.gfncrActive&&await assetMatches(oldBlob));
    async function nativeRow(){
      stage='NATIVE_PAGE_NAVIGATION';
      const r=await page.goto(native.link,{waitUntil:'domcontentloaded',timeout:30000});sameOrigin();
      console.log(JSON.stringify({kind:'NATIVE_PAGE_OBSERVATION',status:r?.status()??0,grid:await page.locator('[data-js="gflow-inbox"]').count(),legacy:await page.locator('table.gravityflow-inbox').count(),login:await page.locator('#loginform').count()}));
      assert.ok(r?.ok());
      stage='NATIVE_EXACT_TASK_ROW';
      const row=page.locator('[data-js="gflow-inbox"] .ag-center-cols-container .ag-row[row-id="'+id+'"]');
      await row.waitFor({state:'visible',timeout:20000});assert.equal(await row.count(),1);
      const observation=await row.evaluate(r=>{
        const cells=[...r.querySelectorAll('.ag-cell[col-id]')].map(c=>({id:c.getAttribute('col-id'),text:c.textContent.replace(/\s+/g,' ').trim()}));
        const links=[...r.querySelectorAll('a[href]')].map(a=>{const u=new URL(a.href,location.href);return{same:u.origin===location.origin,form:u.searchParams.get('id'),entry:u.searchParams.get('lid'),view:u.searchParams.get('view'),nativeClass:a.classList.contains('gflow-inbox__entry-cell-link')}});
        return {cells,links};
      });
      console.log(JSON.stringify({kind:'NATIVE_SYNTHETIC_ROW_OBSERVATION',id,...observation}));
      const cells=Object.fromEntries(observation.cells.map(c=>[c.id,c.text]));
      stage='NATIVE_FINAL_CELL_IDENTITY';
      assert.equal(Object.keys(cells).length,observation.cells.length);
      // Actual column IDs are explicitly mapped by GPP to fields 1, 3 and 6.
      assert.ok(cells['1']&&cells['3']&&cells['6']);assert.equal(cells['3'],'GPP23-SYN-002');
      stage='NATIVE_DETAIL_TARGET';
      const links=observation.links.filter(x=>x.nativeClass&&x.same&&x.form==='28'&&x.entry===String(id)&&x.view==='entry');
      // Native Grid repeats the same authorized entry link in every cell.
      // Require a nonempty set and agreement of every native entry-link identity.
      assert.ok(links.length>=1);
      assert.equal(links.length,observation.links.filter(x=>x.nativeClass).length);
      console.log('GPP23_NATIVE_DETAIL_TARGET_PARITY_PASS links='+links.length);
      return {name:cells['1'],nid:cells['3'],school:cells['6']};
    }
    let expected;
    try{expected=await nativeRow();console.log('GPP23_BASELINE_NATIVE_ROW_PASS entry='+id);}
    catch{console.log('GPP23_BASELINE_NATIVE_ROW_INCOMPLETE stage='+stage);throw Error('NATIVE_ORACLE_NOT_READY');}
    const results={inbox:false,rollback:false};
    let installAttempted=false;
    try{
      installAttempted=true;await replace(candidate,'0.7.1','0.7.2');
      stage='CANDIDATE_RUNTIME_IDENTITY';
      assert.ok(await assetMatches(newBlob));
      await open('wp-admin/plugin-editor.php?plugin='+encodeURIComponent(slug)+'&file='+encodeURIComponent('gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php'));
      const editor=page.locator('textarea#newcontent');assert.equal(await editor.count(),1);
      assert.deepEqual(await page.locator('input[name="file"]').evaluateAll(x=>x.map(n=>n.value)),['gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php']);
      assert.equal(gitBlob(Buffer.from(await editor.inputValue(),'utf8')),'17a394da20bb41d16dcfbc243337a14d28b393f4');
      const finalNative=await nativeRow();assert.deepEqual(finalNative,expected);
      stage='CANDIDATE_INBOX2_CONSUMER';
      const r=await page.goto(custom.link,{waitUntil:'domcontentloaded',timeout:30000});sameOrigin();assert.ok(r?.ok());
      const root=page.locator('[data-ciq2-root][data-ciq2-form="28"]');await root.waitFor({state:'visible',timeout:20000});
      await page.waitForFunction(()=>document.querySelector('[data-ciq2-root][data-ciq2-form="28"]')?.dataset.ciq2State==='current',null,{timeout:20000});
      const cards=root.locator('[data-ciq2-entry]');assert.equal(await cards.count(),1);assert.equal(await cards.first().getAttribute('data-ciq2-entry'),String(id));
      const text=async s=>(await cards.first().locator(s).innerText()).replace(/\s+/g,' ').trim();
      const actual={name:await text('[data-ciq2-name]'),nid:await text('[data-ciq2-national-id]'),school:await text('[data-ciq2-school-grade]')};
      console.log(JSON.stringify({kind:'INBOX2_SYNTHETIC_CELL_WITNESS',id,actual,expected}));
      assert.deepEqual(actual,expected);
      const link=new URL(await cards.first().locator('[data-ciq2-detail]').getAttribute('href'),page.url());assert.equal(link.origin,base.origin);assert.equal(link.searchParams.get('id'),'28');assert.equal(link.searchParams.get('lid'),String(id));
      assert.equal(await root.locator('[data-ciq2-entry="2236"]').count(),0);
      console.log('GPP23_INBOX2_NATIVE_CELL_AND_MEMBERSHIP_PASS entry='+id+' approvedExcluded=true');
      stage='CANDIDATE_ANONYMOUS_DENIAL';
      const anon=await browser.newContext({serviceWorkers:'block'});await anon.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
      try{const p=await anon.newPage();await p.goto(custom.link,{waitUntil:'domcontentloaded',timeout:30000});assert.equal(await p.locator('[data-ciq2-entry]').count(),0);assert.equal(await p.getByText('GPP23-SYN-002',{exact:true}).count(),0);console.log('GPP23_INBOX2_ANONYMOUS_DENIAL_PASS');}finally{await anon.close();}
      results.inbox=true;
    }finally{
      if(installAttempted){stage='RESTORE_BASELINE';const p=await product();if(p.version==='0.7.2')await replace(rollback,'0.7.2','0.7.1');else assert.equal(p.version,'0.7.1');const restored=await product();assert.equal(restored.version,'0.7.1');assert.ok(restored.active&&restored.gfncrActive&&await assetMatches(oldBlob));results.rollback=true;console.log('GPP23_BASELINE_RESTORED_PASS');}
    }
    console.log(JSON.stringify({kind:'GPP23_INBOX2_QUALIFICATION',...results}));
    if(!Object.values(results).every(Boolean))throw Error('INBOX2_QUALIFICATION_INCOMPLETE');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
