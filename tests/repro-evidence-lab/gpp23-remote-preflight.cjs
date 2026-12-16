'use strict';
// Read-only host discovery. Login/navigation adapted from GFNCR successful run 49753457603,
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
    stage = 'GRAVITY_FORMS_ACTIVE';
    await open('wp-admin/plugins.php');
    // Distinguish plugin absence/inactive state from a changed admin page or row selector.
    await page.locator('body').waitFor({state:'attached'});
    const obs=await page.evaluate(()=>{
      const rows=[...document.querySelectorAll('tr[data-plugin]')];
      const describe=(slug,stem,title)=>{
        const exact=rows.filter(r=>r.dataset.plugin===slug);
        const candidates=rows.filter(r=>r.dataset.plugin===slug ||
          r.dataset.slug===stem ||
          (r.querySelector('.plugin-title strong')?.textContent||'').trim().toLowerCase()===title);
        const v=candidates.length===1 ? (candidates[0].querySelector('.plugin-version-author-uri')?.textContent||'').match(/\b\d+\.\d+(?:\.\d+){0,3}\b/) : null;
        return {exact:exact.length,matched:candidates.length,active:candidates.filter(r=>r.classList.contains('active')).length,version:v?v[0]:null};
      };
      return {pluginsPage:location.pathname.endsWith('/plugins.php'),
        pluginTable:!!document.querySelector('table.plugins'),rowCount:rows.length,
        adminbar:!!document.querySelector('#wpadminbar'),errorPage:!!document.querySelector('#error-page'),
        gf:describe('gravityforms/gravityforms.php','gravityforms','gravity forms'),
        flow:describe('gravityflow/gravityflow.php','gravityflow','gravity flow'),
        gpp:describe('gravity-presentation-profiles/gravity-presentation-profiles.php','gravity-presentation-profiles','gravity presentation profiles'),
        gfncr:describe('gf-native-crop-rotate/gf-native-crop-rotate.php','gf-native-crop-rotate','gf native crop rotate')};
    });
    console.log(JSON.stringify({kind:'PLUGIN_SCREEN_DISCRIMINATOR',...obs,provenance:'NOT_PROVEN_BY_VERSION'}));
    if(!obs.pluginsPage || !obs.pluginTable) throw Error('PLUGIN_LIST_UNAVAILABLE');
    if(obs.gf.matched!==1 || obs.gf.active!==1 || !obs.gf.version) throw Error('GF_NOT_ACTIVE_OR_UNIDENTIFIED');
    stage='GRAVITY_FLOW_ACTIVE';
    if(obs.flow.matched!==1 || obs.flow.active!==1 || !obs.flow.version) throw Error('FLOW_NOT_ACTIVE_OR_UNIDENTIFIED');
    console.log(JSON.stringify({kind:'HOST_PLUGIN_OBSERVATION',gravityforms:obs.gf.version,gravityflow:obs.flow.version,gppPresent:obs.gpp.matched===1,gppActive:obs.gpp.active===1,gfncrActive:obs.gfncr.active===1,provenance:'NOT_PROVEN_BY_VERSION'}));
    stage = 'NATIVE_REST_ACCESS';
    const nonceResponse = await context.request.get(url('wp-admin/admin-ajax.php?action=rest-nonce'),{maxRedirects:0});
    if (!nonceResponse.ok()) throw Error('REST_NONCE_UNAVAILABLE');
    const nonce = (await nonceResponse.text()).trim();
    if (!/^[a-z0-9]{10}$/i.test(nonce)) throw Error('REST_NONCE_INVALID');
    const restUrl = (route,params={}) => {
      const u = new URL(base);
      u.searchParams.set('rest_route',route);
      for (const [k,v] of Object.entries(params)) u.searchParams.set(k,v);
      return u.href;
    };
    const getRest = u=>context.request.get(u,{headers:{'X-WP-Nonce':nonce},maxRedirects:0});
    const self = await getRest(restUrl('/wp/v2/users/me',{context:'edit',_fields:'capabilities'}));
    console.log('REMOTE_SELF_CAPABILITIES_HTTP status='+self.status());
    if (!self.ok()) throw Error('CAPABILITY_READBACK_UNAVAILABLE');
    const caps = (await self.json()).capabilities;
    if (!caps || typeof caps !== 'object') throw Error('CAPABILITY_READBACK_INVALID');
    const selected = ['install_plugins','activate_plugins','create_users','edit_users','delete_users','edit_pages','publish_pages','gravityforms_create_form','gravityforms_edit_forms','gravityforms_view_entries','gravityforms_edit_entries'];
    console.log(JSON.stringify({kind:'CAPABILITY_OBSERVATION',capabilities:Object.fromEntries(selected.map(k=>[k,caps[k]===true]))}));
    const index = await getRest(restUrl('/'));
    if (!index.ok()) throw Error('REST_INDEX_UNAVAILABLE');
    const routes = Object.keys((await index.json()).routes||{});
    console.log(JSON.stringify({kind:'REST_ROUTE_OBSERVATION',
      gfForms:routes.includes('/gf/v2/forms'),
      gfEntries:routes.includes('/gf/v2/entries'),
      flowRouteCount:routes.filter(x=>/^\/gravityflow(?:\/|$)/.test(x)).length,
      routePresenceIsNotWritePermission:true}));
    // Observe real native REST authorization, without retaining any form contents.
    stage='NATIVE_FORM_READ_AUTHORIZATION';
    const forms=await getRest(restUrl('/gf/v2/forms',{_fields:'id',page_size:'1'}));
    console.log(JSON.stringify({kind:'NATIVE_GF_FORMS_HTTP',status:forms.status(),readAllowed:forms.ok()}));
    await forms.dispose();
    // Distinguish the existing GPP baseline from a merely matching version label.
    // Compare served public Approval JS with the v0.7.1 Git blob, without emitting host URL or bytes.
    stage='GPP_BASELINE_PUBLIC_ASSET';
    const asset=await context.request.get(url('wp-content/plugins/gravity-presentation-profiles/assets/js/srwf-gravity-flow-entry-detail.js'),{maxRedirects:0});
    const crypto=require('node:crypto');
    const gitBlob=bytes=>crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    const matches=asset.ok() && gitBlob(await asset.body())==='28669598fb3775a368fbf8cdfa0cb3e9a9271fe6';
    console.log(JSON.stringify({kind:'GPP_BASELINE_APPROVAL_ASSET',status:asset.status(),matchesV071:matches}));
    await asset.dispose();
    // Only the two relevant GPP files, via the native editor GET path, never edit or submit.
    // The editor may be disabled on this host; that is a capability limit, not a product failure.
    stage='GPP_BASELINE_EDITOR_READ';
    const files=[['assets/js/srwf-gravity-flow-entry-detail.js','28669598fb3775a368fbf8cdfa0cb3e9a9271fe6'],['src/SRWF/GravityFlow/Inbox2Shortcode.php','879950f2b443b7f31fef7e496057e0bdc26671fe']];
    for (const [file,expected] of files) {
      const plugin='gravity-presentation-profiles/gravity-presentation-profiles.php';
      const target='wp-admin/plugin-editor.php?plugin='+encodeURIComponent(plugin)+'&file='+encodeURIComponent('gravity-presentation-profiles/'+file);
      const response=await page.goto(url(target),{waitUntil:'domcontentloaded',timeout:25000});
      sameOrigin();
      const contents=page.locator('textarea#newcontent');
      const available=!!response?.ok() && await contents.count()===1;
      // Refuse to hash a different file selected by the editor's fallback.
      const current=await page.locator('input[name="file"]').evaluateAll(nodes=>nodes.map(n=>n.value));
      const identity= current.length===1 && current[0]==='gravity-presentation-profiles/'+file;
      let match=null;
      if(available && identity) match=gitBlob(Buffer.from(await contents.inputValue(),'utf8'))===expected;
      console.log(JSON.stringify({kind:'GPP_BASELINE_EDITOR_FILE',file,status:response?.status()??0,available,identity,matchesV071:match}));
    }
    console.log('GPP_REMOTE_PREFLIGHT_PASS scope=read_only versions_observed=true provenance_and_product_behavior=NOT_PROVEN');
  } catch { throw Error('REMOTE_HOST_PREFLIGHT_FAILED stage=' + stage); }
  finally { await browser.close(); }
}
main().catch(error => {
  const safe = /^(MISSING_DEMO_CONFIGURATION|INVALID_DEMO_BASE_URL|REMOTE_HOST_PREFLIGHT_FAILED stage=[A-Z_]+)$/.test(error.message) ? error.message : 'REMOTE_HOST_PREFLIGHT_FAILED setup';
  console.error(safe); process.exitCode = 1;
});
