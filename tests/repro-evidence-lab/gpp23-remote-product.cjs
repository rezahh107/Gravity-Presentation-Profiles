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
    // Remaining affected proof only. Reuse 2236/2237 and pages 951/952.
    const expectedMarkers=Array.from({length:26},(_,i)=>'GPP23-SYN-'+String(i+1).padStart(3,'0'));
    const sortIds=a=>[...a].sort((a,b)=>a-b);
    const list=async()=>{
      const r=await rest('GET','/gf/v2/forms/28/entries?paging[page_size]=100');
      assert.ok(Array.isArray(r.entries)&&r.entries.length<=26);
      assert.equal(Number(r.total_count),r.entries.length);
      assert.ok(r.entries.every(x=>Number(x.form_id)===28&&expectedMarkers.includes(x['3'])));
      assert.equal(new Set(r.entries.map(x=>x['3'])).size,r.entries.length);return r.entries;
    };
    stage='SCOPED_FIXTURE_PRECONDITION';
    const steps=await rest('GET','/gf/v2/forms/28/workflow/steps');
    assert.ok(Array.isArray(steps)&&steps.every(x=>['workflow_start','approval','workflow_complete'].includes(x.type)));
    const approval=steps.filter(x=>x.type==='approval');assert.equal(approval.length,1);
    assert.equal(num(approval[0].id),18);assert.equal(approval[0].name,stepName);assert.equal(approval[0].is_active,true);
    assert.deepEqual(approval[0].assignees.map(x=>x.key),['user_id|'+ownerId]);
    assert.ok(Object.entries(approval[0].settings||{}).filter(([k])=>/notification.*enabled/i.test(k)).every(([,v])=>disabled(v)));
    const approved=await rest('GET','/gf/v2/entries/2236/workflow/status');assert.equal(approved.final_status,'approved');
    const pages=[];
    for(const [pid,slug,content]of [[951,'gpp23-pr202-native-28','[gravityflow page="inbox" form="28"]'],[952,'gpp23-pr202-inbox2-28','[gpp_inbox_2 form="28" native_page="951"]']]){
      const p=await rest('GET','/wp/v2/pages/'+pid+'?context=edit');
      assert.equal(num(p.id),pid);assert.equal(p.slug,slug);assert.equal(p.content.raw,content);assert.equal(p.status,'publish');assert.equal(new URL(p.link).origin,base.origin);pages.push({id:pid,link:p.link});
    }
    const [native,custom]=pages;
    const baseline=await product();assert.equal(baseline.version,'0.7.1');assert.ok(baseline.active&&baseline.gfncrActive&&await assetMatches(oldBlob));
    stage='REUSE_AND_EXTEND_PAGING_FIXTURE';
    let rows=await list();
    assert.equal(num(rows.find(x=>x['3']===expectedMarkers[0])?.id),2236);
    assert.equal(num(rows.find(x=>x['3']===expectedMarkers[1])?.id),2237);
    for(const marker of expectedMarkers.slice(2)){
      if(rows.some(x=>x['3']===marker))continue;
      const p=await rest('POST','/gf/v2/forms/28/submissions',{input_1:'GPP23 Synthetic',input_3:marker,input_4:'Paging '+marker.slice(-3),input_5:'Synthetic grade',input_6:'Synthetic school'});
      assert.equal(p.is_valid,true);
    }
    rows=await list();assert.equal(rows.length,26);
    const pending=rows.filter(x=>x['3']!==expectedMarkers[0]);
    assert.equal(pending.length,25);
    for(const r of pending){
      const st=await rest('GET','/gf/v2/entries/'+num(r.id)+'/workflow/status');
      assert.equal(st.final_status,'pending');assert.equal(num(st.current_step?.id),18);
    }
    const fifo=[...pending].sort((a,b)=>String(a.date_created).localeCompare(String(b.date_created))||num(a.id)-num(b.id)).map(x=>num(x.id));
    const expectedById=new Map(pending.map(x=>[num(x.id),x['3']]));
    assert.equal(new Set(fifo).size,25);console.log('GPP23_PAGING_NATIVE_FIXTURE_PASS pending=25 approved=1');
    await page.setViewportSize({width:1600,height:2000});
    const {pagerState}=await import('./inbox-visual-design-v2-browser-lib.mjs');
    const {ensureNativePagerPage}=await import('./inbox-native-pager-state.mjs');
    const norm=s=>s.replace(/\s+/g,' ').trim();
    async function nativeWitness(p,expectedIds){
      const r=await p.goto(native.link,{waitUntil:'domcontentloaded',timeout:30000});
      assert.ok(r?.ok()&&new URL(p.url()).origin===base.origin);
      const grid=p.locator('[data-js="gflow-inbox"]');
      await grid.waitFor({state:'visible',timeout:20000});assert.equal(await grid.count(),1);
      await p.waitForFunction(()=>{const e=document.querySelector('[data-js="gflow-inbox"]');return Array.isArray(window.gflow_config?.grids?.[e?.dataset?.gridId||'inbox_default']?.grid_options?.rowData);},null,{timeout:20000});
      const embedded=await grid.evaluate(e=>{const o=window.gflow_config.grids[e.dataset.gridId||'inbox_default'].grid_options;return {ids:o.rowData.map(r=>Number(r.id)),cols:o.columnDefs.map(c=>String(c.field??''))};});
      assert.deepEqual(sortIds(embedded.ids),sortIds(expectedIds));assert.equal(new Set(embedded.ids).size,expectedIds.length);
      if(!expectedIds.length){
        // Native host must explicitly expose an initialized empty data set,
        // never infer zero from absent DOM, failed navigation or exception.
        await grid.locator('.ag-root-wrapper').waitFor({state:'visible',timeout:20000});
        assert.equal(await grid.locator('.ag-center-cols-container .ag-row').count(),0);
        console.log('GPP23_NATIVE_SECOND_ACTOR_EXPLICIT_EMPTY_PASS');
        return new Map();
      }
      for(const field of ['1','3','6'])assert.equal(embedded.cols.filter(x=>x===field).length,1);
      const all=new Map();
      for(let pn=1;pn<=2;pn++){
        await ensureNativePagerPage(p,pagerState,pn);
        await p.waitForFunction(({n,pn})=>document.querySelector('[data-js="gflow-inbox"] [ref="lbCurrent"]')?.textContent?.trim()===String(pn)&&document.querySelectorAll('[data-js="gflow-inbox"] .ag-center-cols-container .ag-row').length===n,{n:pn===1?20:5,pn},{timeout:20000});
        const data=await grid.locator('.ag-center-cols-container .ag-row').evaluateAll(rs=>rs.map(r=>({
          id:Number(r.getAttribute('row-id')),
          cells:[...r.querySelectorAll('.ag-cell[col-id]')].map(c=>[c.getAttribute('col-id'),c.textContent.replace(/\s+/g,' ').trim()]),
          links:[...r.querySelectorAll('a.gflow-inbox__entry-cell-link[href]')].map(a=>{const u=new URL(a.href,location.href);return {same:u.origin===location.origin,path:u.pathname,form:u.searchParams.get('id'),entry:u.searchParams.get('lid'),view:u.searchParams.get('view')};})
        })));
        for(const row of data){
          assert.ok(expectedById.has(row.id)&&!all.has(row.id));
          const cells=Object.fromEntries(row.cells);assert.equal(Object.keys(cells).length,row.cells.length);
          assert.equal(cells['3'],expectedById.get(row.id));assert.ok(cells['1']&&cells['6']);
          assert.ok(row.links.length>0&&row.links.every(l=>l.same&&l.form==='28'&&l.entry===String(row.id)&&l.view==='entry'&&l.path===new URL(native.link).pathname));
          all.set(row.id,{name:cells['1'],nid:cells['3'],school:cells['6']});
        }
      }
      assert.deepEqual(sortIds([...all.keys()]),sortIds(expectedIds));return all;
    }
    async function candidateView(p,expectedIds,oracle){
      const r=await p.goto(custom.link,{waitUntil:'domcontentloaded',timeout:30000});
      assert.ok(r?.ok()&&new URL(p.url()).origin===base.origin);assert.match(r.headers()['cache-control']||'',/\bno-store\b/i);
      const root=p.locator('[data-ciq2-root][data-ciq2-form="28"]');await root.waitFor({state:'visible',timeout:20000});assert.equal(await root.count(),1);
      await p.waitForFunction(()=>{const r=document.querySelector('[data-ciq2-root][data-ciq2-form="28"]');return r?.dataset.ciq2State==='current'&&!!r.dataset.ciq2VerifiedAt;},null,{timeout:20000});
      assert.equal(await root.getAttribute('data-ciq2-page'),'952');assert.equal(await root.getAttribute('data-ciq2-native-page'),'951');
      const data=await root.locator('[data-ciq2-entry]').evaluateAll(rs=>rs.map(c=>({id:Number(c.dataset.ciq2Entry),name:c.querySelector('[data-ciq2-name]').textContent.replace(/\s+/g,' ').trim(),nid:c.querySelector('[data-ciq2-national-id]').textContent.replace(/\s+/g,' ').trim(),school:c.querySelector('[data-ciq2-school-grade]').textContent.replace(/\s+/g,' ').trim(),href:c.querySelector('[data-ciq2-detail]').href})));
      assert.deepEqual(data.map(x=>x.id),expectedIds);
      for(const {id,name,nid,school,href}of data){
        assert.deepEqual({name,nid,school},oracle.get(id));
        const l=new URL(href);assert.equal(l.origin,base.origin);assert.equal(l.pathname,new URL(native.link).pathname);assert.equal(l.searchParams.get('id'),'28');assert.equal(l.searchParams.get('lid'),String(id));
      }
      const visible=()=>root.locator('[data-ciq2-entry]:not([hidden])').evaluateAll(rs=>rs.map(c=>Number(c.dataset.ciq2Entry)));
      if(expectedIds.length){
        assert.deepEqual(await visible(),expectedIds.slice(0,20));
        await root.locator('[data-ciq2-next]').click();assert.deepEqual(await visible(),expectedIds.slice(20));
        await root.locator('[data-ciq2-prev]').click();assert.deepEqual(await visible(),expectedIds.slice(0,20));
        const search=root.locator('[data-ciq2-search]');await search.fill(expectedById.get(expectedIds.at(-1)));
        await p.waitForFunction(id=>{const a=[...document.querySelectorAll('[data-ciq2-root] [data-ciq2-entry]:not([hidden])')];return a.length===1&&Number(a[0].dataset.ciq2Entry)===id;},expectedIds.at(-1));
        await search.fill('');await p.waitForFunction(()=>document.querySelectorAll('[data-ciq2-root] [data-ciq2-entry]:not([hidden])').length===20);
        console.log('GPP23_INBOX2_FIFO_PAGING_FINAL_CELLS_PASS entries=25 cells=75');
      }else{
        assert.equal(await root.locator('[data-ciq2-empty]').isVisible(),true);assert.equal(await root.locator('[data-ciq2-no-results]').isVisible(),false);
      }
      // Prove actual authoritative refresh, not a server error masked as zero.
      const refresh=root.locator('[data-ciq2-refresh]'),reply=p.waitForResponse(r=>{
        const q=r.request(),u=new URL(r.url());if(u.origin!==base.origin||q.method()!=='POST'||!u.pathname.endsWith('/admin-ajax.php'))return false;
        return new URLSearchParams(q.postData()||'').get('action')==='gpp_inbox2_read';
      },{timeout:20000});
      await refresh.click();const response=await reply;assert.equal(response.status(),200);
      const payload=await response.json();assert.equal(payload.success,true);assert.equal(payload.data.count,expectedIds.length);
      await p.waitForFunction(()=>document.querySelector('[data-ciq2-root]')?.dataset.ciq2State==='current');
      assert.deepEqual(await root.locator('[data-ciq2-entry]').evaluateAll(rs=>rs.map(c=>Number(c.dataset.ciq2Entry))),expectedIds);
      return root;
    }
    const results={paging:false,viewer:false,rejection:false,rollback:false};
    stage='BASELINE_PAGING_ORACLE';const oracle=await nativeWitness(page,fifo);
    console.log('GPP23_INDEPENDENT_NATIVE_DOM_WITNESS_PASS entries=25');
    let viewerId=null,viewerContext=null,installAttempted=false;
    const viewerLogin='gpp23-pr202-viewer-20261216',viewerEmail='gpp23-pr202-viewer@example.invalid',viewerPassword=crypto.randomBytes(24).toString('base64url');
    try{
      // Synthetic, least privilege, exact identity only; no existing user modified.
      stage='SECOND_ACTOR_PROVISION';
      try{
        const prior=await rest('GET','/wp/v2/users?context=edit&slug='+viewerLogin+'&_fields=id,username,email,roles');
        assert.ok(Array.isArray(prior)&&prior.length===0);
        const v=await rest('POST','/wp/v2/users',{username:viewerLogin,email:viewerEmail,password:viewerPassword,roles:['subscriber'],name:'GPP23 synthetic viewer'});
        viewerId=num(v.id);
        const rb=await rest('GET','/wp/v2/users/'+viewerId+'?context=edit');
        assert.equal(rb.username,viewerLogin);assert.equal(rb.email,viewerEmail);assert.deepEqual(rb.roles,['subscriber']);assert.notEqual(viewerId,ownerId);
        viewerContext=await browser.newContext({serviceWorkers:'block'});await viewerContext.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
        const vp=await viewerContext.newPage();await vp.goto(url('wp-login.php'),{waitUntil:'domcontentloaded'});
        const lf=vp.locator('#loginform');assert.equal(new URL(await lf.evaluate(f=>f.action)).origin,base.origin);
        await lf.locator('#user_login').fill(viewerLogin);await lf.locator('#user_pass').fill(viewerPassword);
        await Promise.all([vp.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),lf.locator('#wp-submit').click()]);
        const n=await viewerContext.request.get(url('wp-admin/admin-ajax.php?action=rest-nonce'),{maxRedirects:0});
        assert.ok(n.ok());const vn=(await n.text()).trim();assert.match(vn,/^[a-z0-9]{10}$/i);
        const u=new URL(base);u.searchParams.set('rest_route','/wp/v2/users/me');u.searchParams.set('_fields','id');
        const me=await viewerContext.request.get(u.href,{headers:{'X-WP-Nonce':vn},maxRedirects:0});assert.ok(me.ok());assert.equal(num((await me.json()).id),viewerId);
        console.log('GPP23_DISTINCT_SECOND_ACTOR_SESSION_PASS');
      }catch{console.log('GPP23_SECOND_ACTOR_SETUP_INCOMPLETE stage='+stage);}
      installAttempted=true;await replace(candidate,'0.7.1','0.7.2');
      stage='CANDIDATE_RUNTIME_IDENTITY';assert.ok(await assetMatches(newBlob));
      await open('wp-admin/plugin-editor.php?plugin='+encodeURIComponent(slug)+'&file='+encodeURIComponent('gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php'));
      const editor=page.locator('textarea#newcontent');assert.equal(await editor.count(),1);
      assert.deepEqual(await page.locator('input[name="file"]').evaluateAll(x=>x.map(n=>n.value)),['gravity-presentation-profiles/src/SRWF/GravityFlow/Inbox2Shortcode.php']);
      assert.equal(gitBlob(Buffer.from(await editor.inputValue(),'utf8')),'17a394da20bb41d16dcfbc243337a14d28b393f4');
      try{stage='CANDIDATE_MULTIROW_PAGING';const root=await candidateView(page,fifo,oracle);
        // Existing negative boundary: a bad nonce clears old cards, rather than
        // presenting an apparently valid empty result. No server state mutation.
        await root.evaluate(r=>{r.dataset.ciq2Nonce='invalid';});await root.locator('[data-ciq2-refresh]').click();
        await page.waitForFunction(()=>document.querySelector('[data-ciq2-root]')?.dataset.ciq2State==='stale',null,{timeout:20000});
        assert.equal(await root.locator('[data-ciq2-entry]').count(),0);
        console.log('GPP23_INVALID_NONCE_FAIL_CLOSED_PASS');results.paging=true;
      }catch{console.log('GPP23_PAGING_INCOMPLETE stage='+stage);}
      try{stage='SECOND_ACTOR_NATIVE_LIST';assert.ok(viewerContext&&viewerId);
        const vp=viewerContext.pages()[0];assert.ok(vp);
        const noTasks=await nativeWitness(vp,[]);
        stage='SECOND_ACTOR_GPP_LIST';await candidateView(vp,[],noTasks);
        console.log('GPP23_SECOND_ACTOR_EXACT_NATIVE_LIST_AUTHORIZATION_PARITY_PASS');results.viewer=true;
      }catch{console.log('GPP23_SECOND_ACTOR_INCOMPLETE stage='+stage);}
      try{
        // Actual alternative action on a separate synthetic pending entry.
        const rejectId=fifo.at(-1);stage='NATIVE_REJECTION_SURFACE';
        await open('wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=28&lid='+rejectId);
        const dossier=page.locator('.gpp-entry-dossier[data-gpp-entry-detail="ready"][data-gpp-review-mode="read-only"]');
        assert.equal(await dossier.count(),1);
        await page.waitForFunction(()=>document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]')?.dataset.gppReviewActionBusyBound==='1');
        const button=page.locator('.gravityflow-action-buttons button[type="submit"][value="rejected"]').filter({visible:true});assert.equal(await button.count(),1);
        const events=[],listener=m=>{const t=m.text();if(t.startsWith('GPP23_REJECT_WITNESS '))try{events.push(JSON.parse(t.slice('GPP23_REJECT_WITNESS '.length)))}catch{}};
        page.on('console',listener);
        await page.evaluate(()=>{const d=document.querySelector('.gpp-entry-dossier[data-gpp-review-mode="read-only"]'),r=d.closest('form').querySelector('.gravityflow-action-buttons');let entered=false;new MutationObserver(()=>{if(entered||r.dataset.gppReviewActionBusy!=='1')return;entered=true;const f=r.querySelector('.gpp-review-action-busy-feedback');console.log('GPP23_REJECT_WITNESS '+JSON.stringify({busy:r.getAttribute('aria-busy')==='true',visible:!f.hidden,controls:[...r.querySelectorAll('button[type="submit"]')].every(b=>b.getAttribute('aria-disabled')==='true'&&!b.disabled)}));}).observe(r,{attributes:true,attributeFilter:['data-gpp-review-action-busy']});});
        const posts=[],onRequest=q=>{if(q.method()==='POST'&&q.isNavigationRequest()&&new URL(q.url()).origin===base.origin)posts.push(true)};
        const onDialog=async d=>{if(d.type()==='confirm')await d.accept();else await d.dismiss();};
        page.on('request',onRequest);page.on('dialog',onDialog);
        stage='NATIVE_KEYBOARD_REJECTION';await button.focus();assert.ok(await button.evaluate(b=>document.activeElement===b));
        try{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:45000}),page.keyboard.press('Enter')]);}
        finally{page.off('request',onRequest);page.off('dialog',onDialog);page.off('console',listener);}
        stage='NATIVE_REJECTION_READBACK';const st=await rest('GET','/gf/v2/entries/'+rejectId+'/workflow/status');
        assert.equal(st.final_status,'rejected');assert.equal(posts.length,1);assert.deepEqual(events,[{busy:true,visible:true,controls:true}]);
        console.log('GPP23_NATIVE_KEYBOARD_REJECTION_PASS entry='+rejectId);results.rejection=true;
      }catch{console.log('GPP23_REJECTION_INCOMPLETE stage='+stage);}
    }finally{
      try{if(viewerContext)await viewerContext.close();
        if(viewerId){stage='SECOND_ACTOR_CLEANUP';const v=await rest('GET','/wp/v2/users/'+viewerId+'?context=edit');assert.equal(v.username,viewerLogin);assert.equal(v.email,viewerEmail);assert.deepEqual(v.roles,['subscriber']);const deleted=await rest('DELETE','/wp/v2/users/'+viewerId+'?force=true&reassign='+ownerId);assert.equal(deleted.deleted,true);console.log('GPP23_SYNTHETIC_VIEWER_REMOVED');}
      }finally{
        if(installAttempted){stage='RESTORE_BASELINE';const p=await product();if(p.version==='0.7.2')await replace(rollback,'0.7.2','0.7.1');else assert.equal(p.version,'0.7.1');const restored=await product();assert.equal(restored.version,'0.7.1');assert.ok(restored.active&&restored.gfncrActive&&await assetMatches(oldBlob));results.rollback=true;console.log('GPP23_BASELINE_RESTORED_PASS');}
      }
    }
    console.log(JSON.stringify({kind:'GPP23_REMAINING_QUALIFICATION',...results}));
    if(!Object.values(results).every(Boolean))throw Error('REMAINING_QUALIFICATION_INCOMPLETE');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
