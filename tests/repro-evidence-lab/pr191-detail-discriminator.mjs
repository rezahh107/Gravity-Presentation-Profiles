// Test-only, observation of the exact native route. No vendor or product edits.
import assert from 'node:assert/strict';

export const detailSelector = '.gravityflow_workflow_detail';
export const diagnosticCss = '.gravityflow_workflow_detail #poststuff::after, .gravityflow_workflow_detail #poststuff #post-body.columns-2::after { clear:both;content:"";display:table; }';
export function browserGeometry() {
  const root=document.querySelector('.gravityflow_workflow_detail');
  const measure=el=>{
    if(!el)return null;
    const r=el.getBoundingClientRect(),c=getComputedStyle(el),a=getComputedStyle(el,'::after');
    return {width:r.width,height:r.height,display:c.display,visibility:c.visibility,float:c.cssFloat,after_clear:a.clear,after_display:a.display};
  };
  const actions=root?[...root.querySelectorAll('.gravityflow-action-buttons button')].map(el=>({
    action:['approved','rejected','revert'].includes(el.value)?el.value:'other',
    disabled:el.disabled||el.getAttribute('aria-disabled')==='true',geometry:measure(el)
  })):[];
  const ancestors=[];
  for(let el=root;el;el=el.parentElement){const c=getComputedStyle(el);ancestors.push({display:c.display,visibility:c.visibility});}
  return {root_count:document.querySelectorAll('.gravityflow_workflow_detail').length,root:measure(root),
    form:measure(root?.querySelector('form')),form_has_data_formid:!!root?.querySelector('form[data-formid]'),
    poststuff:measure(root?.querySelector('#poststuff')),postbody:measure(root?.querySelector('#post-body')),
    content:measure(root?.querySelector('#post-body-content')),sidebar:measure(root?.querySelector('#postbox-container-1')),
    columns2:!!root?.querySelector('#post-body.columns-2'),actions,ancestors,
    denied:!!root?.textContent?.includes("You don't have permission to view this entry."),
    setup:!!document.querySelector('form input[name="_step_name"],#loginform')};
}
const visibleBox=r=>!!r&&r.width>0&&r.height>0&&r.display!=='none'&&r.visibility==='visible';
export function collapsedFloatSignature(g){
  return g.root_count===1 && !g.denied && !g.setup && g.columns2===true &&
    g.root?.height===0 && g.root.width>0 && g.poststuff?.height===0 && !!g.postbody &&
    g.ancestors.every(a=>a.display!=='none'&&a.visibility==='visible') &&
    [g.postbody,g.content,g.sidebar].some(r=>visibleBox(r)&&['left','right'].includes(r.float)) &&
    g.poststuff.after_clear!=='both' && g.postbody.after_clear!=='both';
}
export function classifyComparison(active,inactive,intervention){
  if(!active||!inactive)return 'INSUFFICIENT_OBSERVATION';
  if(!collapsedFloatSignature(active)||!collapsedFloatSignature(inactive))return 'RIVAL_OR_DIFFERENT_GEOMETRY';
  if(!intervention?.with_rule||!intervention?.removed_rule)return 'HOST_COLLAPSE_OBSERVED_INTERVENTION_NOT_PROVEN';
  if(visibleBox(intervention.with_rule.root)&&visibleBox(intervention.with_rule.poststuff)&&collapsedFloatSignature(intervention.removed_rule))return 'HOST_FLOAT_COLLAPSE_AND_REVERSIBLE_CSS_CAUSE_OBSERVED';
  return 'HOST_COLLAPSE_OBSERVED_CSS_CAUSE_NOT_PROVEN';
}
export function assertNativeRoute(actual,expected){
  const a=new URL(actual),e=new URL(expected);
  assert.equal(a.origin,e.origin);assert.equal(a.pathname,e.pathname);
  for(const key of ['page','view','id','lid'])assert.equal(a.searchParams.get(key),e.searchParams.get(key),`native ${key}`);
  assert.equal(a.searchParams.get('page'),'gravityflow-inbox');assert.equal(a.searchParams.get('view'),'entry');
}
export async function inspectPage(page,expected){
  assertNativeRoute(page.url(),expected);
  const observed=await page.evaluate(browserGeometry);
  const actions=[];
  for(const action of ['approved','rejected','revert']){
    const button=page.locator(detailSelector+' .gravityflow-action-buttons button[value="'+action+'"]');
    if(await button.count()!==1)continue;
    const visible=await button.isVisible(),enabled=await button.isEnabled();let actionable=false;
    if(visible&&enabled){try{await button.click({trial:true,timeout:2000});actionable=true;}catch{}}
    actions.push({action,visible,enabled,actionable});
  }
  return {...observed,actionability:actions,route:{page:'gravityflow-inbox',view:'entry',form_id:new URL(expected).searchParams.get('id'),entry_id:new URL(expected).searchParams.get('lid')}};
}
export async function testReversibleRule(page,expected,before){
  if(!collapsedFloatSignature(before))return null;
  const style=await page.addStyleTag({content:diagnosticCss});
  let with_rule;
  try{with_rule=await inspectPage(page,expected);}finally{await style.evaluate(el=>el.remove());}
  const removed_rule=await inspectPage(page,expected);
  return {with_rule,removed_rule,scope:'TEMPORARY_TEST_CSS_REMOVED_NO_PRODUCT_OR_VENDOR_CHANGE'};
}
