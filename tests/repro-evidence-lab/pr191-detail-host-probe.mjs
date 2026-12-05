// Exact installed candidate versus same native host with only GPP deactivated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {inspectPage,testReversibleRule,classifyComparison,assertNativeRoute} from './pr191-detail-discriminator.mjs';
const slug='gravity-presentation-profiles/gravity-presentation-profiles.php';
const readState='require_once ABSPATH."wp-admin/includes/plugin.php"; echo wp_json_encode(["active"=>is_plugin_active("gravity-presentation-profiles/gravity-presentation-profiles.php"),"plugins"=>array_values(get_option("active_plugins")),"flow"=>GRAVITY_FLOW_VERSION,"gf"=>GFForms::$version]);';
export async function compareDetail({page,context,wp,probeUrl,validatedHttp,detail,env}) {
  const witness={schema_version:'1.0.0',original_assertion:'FAIL',scope:'REAL_DISPOSABLE_WORDPRESS_DETAIL__NO_PRODUCT_OR_VENDOR_FIX',active:null,inactive:null,intervention:null,restored:false};
  const save=()=>{
    const file=path.join(env.WU21_ARTIFACT_DIR,'gpp-inbox2-detail-discriminator.json');
    const bytes=JSON.stringify(witness,null,2)+'\n';
    fs.writeFileSync(file,bytes);
    assert.equal(fs.readFileSync(file,'utf8'),bytes);
  };
  const nativeUrl=page.url();
  assertNativeRoute(nativeUrl,detail);
  assert.equal(new URL(nativeUrl).origin,env.WU21_BASE_URL);
  assert.equal(env.WU21_BASE_URL,'http://127.0.0.1:8080');
  assert.equal(env.WU21_WP_PATH,'/tmp/wu21-wordpress');
  assert.equal(env.WU21_PACKAGE_INTENT,'exploration');
  const snapshot=JSON.parse(wp(readState));
  assert.equal(snapshot.active,true);
  const originalHttp=await context.request.get(probeUrl.href,{maxRedirects:0});
  assert.equal(originalHttp.status(),200);
  assert.deepEqual(await originalHttp.json(),validatedHttp);
  let nativePage,changed=false;
  try{
    witness.active=await inspectPage(page,detail);
    assert.equal(witness.active.root_count,1);
    assert.equal(witness.active.denied,false);assert.equal(witness.active.setup,false);
    witness.intervention=await testReversibleRule(page,detail,witness.active);
    save();
    // Fresh native HTTP document; no change to vendor files, license, workflow or data.
    changed=true;
    wp('require_once ABSPATH."wp-admin/includes/plugin.php"; deactivate_plugins("gravity-presentation-profiles/gravity-presentation-profiles.php");');
    const inactive=JSON.parse(wp(readState));
    assert.equal(inactive.active,false);assert.equal(inactive.flow,snapshot.flow);assert.equal(inactive.gf,snapshot.gf);
    assert.deepEqual(inactive.plugins,snapshot.plugins.filter(name=>name!==slug));
    const absent=await context.request.get(probeUrl.href,{maxRedirects:0});
    assert.equal(absent.status(),500);assert.deepEqual(await absent.json(),{error:'GPP_NOT_LOADED'});
    witness.native_only_http_identity='GPP_NOT_LOADED';
    nativePage=await context.newPage();
    const response=await nativePage.goto(nativeUrl,{waitUntil:'networkidle',timeout:30000});
    assert.equal(response.status(),200);
    witness.inactive=await inspectPage(nativePage,detail);
    witness.inactive_intervention=await testReversibleRule(nativePage,detail,witness.inactive);
    witness.classification=classifyComparison(witness.active,witness.inactive,witness.intervention);
    save();
  } finally {
    try { if(nativePage)await nativePage.close(); }
    finally {
      try {
        if(changed)wp('require_once ABSPATH."wp-admin/includes/plugin.php"; if(!is_plugin_active("gravity-presentation-profiles/gravity-presentation-profiles.php")){$r=activate_plugin("gravity-presentation-profiles/gravity-presentation-profiles.php");if(is_wp_error($r))throw new RuntimeException("GPP_RESTORE_FAILED");}');
        assert.deepEqual(JSON.parse(wp(readState)),snapshot);
        const again=await context.request.get(probeUrl.href,{maxRedirects:0});
        assert.equal(again.status(),200);assert.deepEqual(await again.json(),validatedHttp);
        witness.restored=true;
      } finally {save();}
    }
  }
  return witness.classification;
}
