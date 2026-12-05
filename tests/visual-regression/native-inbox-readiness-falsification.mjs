import assert from 'node:assert/strict';
import { classifyReadiness } from '../repro-evidence-lab/native-inbox-readiness.mjs';
const base='http://127.0.0.1:8080', expected=[1,2,3];
const good={url:base+'/wp-admin/admin.php?page=gravityflow-inbox',http_status:200,authenticated_admin:true,login_form:false,wizard_step:null,native_target_count:1,native_wrapper_count:1,ag_root_wrapper_count:1,grid_visible:true,row_ids:['1','2']};
const checks=[
 ['ready',{},'PASS','AUTHENTICATED_NATIVE_INBOX_REACHED'],
 ['wizard',{wizard_step:'license_key',native_target_count:0,native_wrapper_count:0,ag_root_wrapper_count:0,row_ids:[]},'FAIL','HOST_SETUP_REQUIRED'],
 ['login',{url:base+'/wp-login.php',login_form:true},'FAIL','AUTHENTICATION_REQUIRED'],
 ['http',{http_status:500},'FAIL','HTTP_OR_NAVIGATION_FAILURE'],
 ['external',{url:'https://example.invalid/wp-admin/admin.php?page=gravityflow-inbox'},'FAIL','UNEXPECTED_ROUTE'],
 ['wrong-page',{url:base+'/wp-admin/admin.php?page=gravityflow-status'},'FAIL','UNEXPECTED_ROUTE'],
 ['no-auth',{authenticated_admin:false},'FAIL','AUTHENTICATION_NOT_PROVEN'],
 ['unknown-setup',{wizard_step:'future-step'},'FAIL','UNRECOGNIZED_HOST_SETUP_FORM'],
 ['missing-grid',{ag_root_wrapper_count:0,grid_visible:false},'FAIL','NATIVE_SURFACE_UNAVAILABLE'],
 ['missing-tasks',{row_ids:[]},'FAIL','NATIVE_TASKS_UNAVAILABLE_OR_INVALID'],
 ['duplicates',{row_ids:['1','1']},'FAIL','NATIVE_TASKS_UNAVAILABLE_OR_INVALID'],
 ['unexpected-row',{row_ids:['1','99']},'FAIL','NATIVE_TASK_IDENTITY_MISMATCH'],
];
for(const [name,override,status,reason] of checks) {assert.deepEqual(classifyReadiness({...good,...override},expected,base),{status,reason},name);console.log('PASS '+name);}
assert.equal(classifyReadiness(good,[1,1],base).reason,'INVALID_FIXTURE_IDENTITY');
console.log('PASS duplicate fixture IDs rejected');
console.log('SOURCE-LEVEL CLASSIFIER ONLY; no WordPress or browser runtime claimed.');
