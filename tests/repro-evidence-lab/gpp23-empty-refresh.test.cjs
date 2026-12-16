'use strict';
// Browser-only discriminator: real GPP JS, synthetic empty HTML and response.
// Does not authenticate to WordPress or prove a real user's native permission.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const source=fs.readFileSync('assets/js/gpp-inbox2.js','utf8');
const markup='<section data-ciq2-root data-ciq2-state="current" data-ciq2-verified-at="10:00" data-ciq2-page="952" data-ciq2-form="28" data-ciq2-native-page="951" data-ciq2-ajax="https://fixture.invalid/read" data-ciq2-nonce="synthetic"><h2>Inbox</h2><form><button type="submit" data-ciq2-refresh>Refresh</button></form><input data-ciq2-search><p data-ciq2-status></p><p data-ciq2-announcement></p><ul data-ciq2-list></ul><p data-ciq2-empty>Empty</p><p data-ciq2-no-results hidden>No results</p><div data-ciq2-pager hidden><button data-ciq2-prev>Prev</button><span data-ciq2-page></span><button data-ciq2-next>Next</button></div></section>';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const hidden of [false,true]){
   const page=await browser.newPage();let requests=0,body=null;
   try{
    await page.route('https://fixture.invalid/**',async route=>{
     if(route.request().url().endsWith('/read')){
      requests++;body=new URLSearchParams(route.request().postData()||'');
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:{count:0,html:markup}})});
     }else await route.fulfill({status:200,contentType:'text/html',body:markup});
    });
    await page.goto('https://fixture.invalid/');
    // Mount a genuine initial server snapshot. Explicitly control only the
    // visibility predicate for a deterministic isolated negative control.
    await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>false}));
    await page.addScriptTag({content:source});
    assert.equal(await page.locator('[data-ciq2-empty]').isVisible(),true);
    assert.equal(await page.locator('[data-ciq2-entry]').count(),0);
    await page.evaluate(value=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>value}),hidden);
    if(hidden){
     await page.locator('[data-ciq2-refresh]').click({timeout:5000});
     await page.waitForTimeout(300);
     assert.equal(requests,0);
    }else{
     const [response,click]=await Promise.allSettled([page.waitForResponse(r=>r.url()==='https://fixture.invalid/read',{timeout:5000}),page.locator('[data-ciq2-refresh]').click({timeout:5000})]);
     assert.equal(response.status,'fulfilled');assert.equal(click.status,'fulfilled');
     assert.equal(response.value.status(),200);
     await page.waitForFunction(()=>document.querySelector('[data-ciq2-root]').dataset.ciq2State==='current');
     assert.equal(requests,1);assert.equal(body.get('action'),'gpp_inbox2_read');assert.equal(body.get('form_id'),'28');
     assert.equal(await page.locator('[data-ciq2-entry]').count(),0);
     assert.equal(await page.locator('[data-ciq2-empty]').isVisible(),true);
    }
    console.log(JSON.stringify({kind:'GPP23_EMPTY_REFRESH_DISCRIMINATOR',hidden,requests,browser:browser.version(),result:'PASS'}));
   }finally{await page.close();}
  }
  // Controlled failed observation must preserve cleanup and the original error.
  let cleaned=false;
  await assert.rejects(async()=>{try{const results=await Promise.allSettled([Promise.reject(new Error('observation failure')),Promise.resolve()]);if(results[0].status==='rejected')throw results[0].reason;}finally{cleaned=true;}},/observation failure/);
  assert.equal(cleaned,true);console.log('GPP23_SETTLED_FAILURE_CLEANUP_PASS');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
