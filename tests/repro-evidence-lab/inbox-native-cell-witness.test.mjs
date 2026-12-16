import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {observeNativeCellParity} from './inbox-native-cell-witness.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const columns={student_name:'1',national_id:'3',school_grade:'6'};
const ids=Array.from({length:25},(_,i)=>i+1);
const cells=Object.fromEntries(ids.map(id=>[id,{student_name:`نام دانش‌آموز ${id}`,national_id:String(id).padStart(10,'0'),school_grade:'مدرسه — پایه'}]));
const browser=await chromium.launch({headless:true,...(process.env.GPP_TEST_CHROMIUM ? {executablePath:process.env.GPP_TEST_CHROMIUM} : {})});
const cases=[['complete 20/5 traversal',null],['page 2 duplicates page 1 identity','duplicate'],['page 2 wrong value','wrong'],['page 2 ambiguous cell','ambiguous'],['page 2 false pager total','total'],['page 2 invalid row identity','invalid']];
let count=0;
try {
 for(const [name,mode] of cases){
  const page=await browser.newPage({viewport:{width:1920,height:1200}});
  try {
   await page.setContent(`<style>.ag-row{display:flex}.ag-cell{width:200px;height:24px}</style><div data-js="gflow-inbox"><div class="ag-root-wrapper"><div class="ag-center-cols-container"></div><span ref="lbCurrent">1</span><span ref="lbTotal">2</span><button ref="btNext">Next</button></div></div>`);
   await page.evaluate(({columns,ids,cells,mode})=>{
    const container=document.querySelector('.ag-center-cols-container');
    const next=document.querySelector('[ref="btNext"]');
    function draw(page){
     container.replaceChildren();
     for(const id of ids.slice((page-1)*20,page*20)){
      const row=document.createElement('div');row.className='ag-row';row.setAttribute('row-id',page===2&&id===21&&mode==='duplicate'?'1':page===2&&id===21&&mode==='invalid'?'021':String(id));
      for(const [semantic,field] of Object.entries(columns)){
       const cell=document.createElement('div');cell.className='ag-cell';cell.setAttribute('col-id',field);cell.textContent=page===2&&id===21&&semantic==='national_id'&&mode==='wrong'?'21':cells[id][semantic];row.append(cell);
       if(page===2&&id===21&&semantic==='national_id'&&mode==='ambiguous')row.append(cell.cloneNode(true));
      }
      container.append(row);
     }
     document.querySelector('[ref="lbCurrent"]').textContent=String(page);
     document.querySelector('[ref="lbTotal"]').textContent=page===2&&mode==='total'?'3':'2';
     next.classList.toggle('ag-disabled',page===2);
    }
    window.nativeSyntheticClicks=0;
    next.addEventListener('click',()=>{window.nativeSyntheticClicks++;draw(2);});
    draw(1);
   },{columns,ids,cells,mode});
   if(!mode){assert.deepEqual(await observeNativeCellParity(page,columns,ids,cells),{pages:2,entries:25,cells:75});}
   else {
    const expected={duplicate:/DUPLICATE_OR_INVALID_ID/,wrong:/INBOX2_NATIVE_RENDERED_CELL_PARITY/,ambiguous:/NATIVE_CELL_WITNESS_AMBIGUOUS/,total:/PAGE_TOTAL/,invalid:/NATIVE_CELL_WITNESS_ROW_ID/}[mode];
    await assert.rejects(observeNativeCellParity(page,columns,ids,cells),expected);
   }
   assert.equal(await page.evaluate(()=>window.nativeSyntheticClicks),1);
   console.log('PASS',name);count++;
  }finally{await page.close();}
 }
 console.log('PASS exact observer entry point:',count,'/',cases.length);
}finally{await browser.close();}
