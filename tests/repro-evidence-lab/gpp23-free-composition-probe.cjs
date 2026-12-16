const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
(async()=>{const f=JSON.parse(fs.readFileSync(process.env.GPP_COMPOSITION_RESULT,'utf8'));const b=await chromium.launch({headless:true});try{
 const p=await b.newPage({viewport:{width:1440,height:1000}});
 const r=await p.goto('http://127.0.0.1:8080/?page_id='+f.id,{waitUntil:'networkidle',timeout:45000});
 assert.ok(r.ok());
 const container=p.locator('.elementor-element[data-id="'+f.container+'"]');
 const widget=container.locator('.elementor-element[data-id="'+f.widget+'"]');
 assert.equal(await container.count(),1);assert.equal(await widget.count(),1);
 assert.equal(await widget.locator('#gpp-free-composition-marker').count(),1);
 assert.equal(await p.locator('#gpp-free-composition-marker').count(),1);
 const boxes=await widget.evaluate(w=>({widget:w.getBoundingClientRect().width,marker:w.querySelector('#gpp-free-composition-marker').getBoundingClientRect().width,template:document.body.className.includes('elementor-template-full-width')}));
 assert.ok(boxes.widget>0&&boxes.marker>0);assert.ok(Math.abs(boxes.widget-boxes.marker)<2);
 console.log(JSON.stringify({kind:'GPP23_ELEMENTOR_FREE_COMPOSITION_PASS',fixture:f,boxes,browser:b.version(),scope:'native Elementor composition with synthetic shortcode only; not WU21 visual qualification'}));
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
